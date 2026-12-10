import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Customer, CustomerAddress, CustomerLedger, Payment, Shop } from '../models';
import { recordCustomerLedgerEntry } from '../services/customerLedgerService';
import { recordGalaTransaction } from '../services/galaService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { GALA_TYPES, ROLES } from '../utils/constants';
import { buildLedgerStatementPdfBuffer } from '../utils/pdfGenerator';
import { runInTransaction } from '../utils/transaction';

export const createCustomerSchema = z.object({
  name: z.string().min(2),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal('')).default(''),
  address: z.string().optional().default(''),
  shopId: z.string().optional(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  creditLimit: z.coerce.number().min(0).optional().default(5000),
  dueDate: z.string().nullable().optional().default(null),
});

export const collectPaymentSchema = z.object({
  shopId: z.string().optional(),
  idempotencyKey: z.string().optional(),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['CASH', 'UPI']),
  note: z.string().optional().default('Customer credit payment'),
});

export const addressSchema = z.object({
  label: z.string().default('Home'),
  fullName: z.string().min(2),
  phone: z.string().min(8),
  line1: z.string().min(3),
  line2: z.string().optional().default(''),
  landmark: z.string().optional().default(''),
  city: z.string().min(2),
  state: z.string().min(2),
  pincode: z.string().min(4),
  isDefault: z.boolean().optional().default(false),
});

function resolveShopIdForLedger(req: Request): string {
  if (req.user!.role === ROLES.SUPER_ADMIN) {
    const sid = (req.body?.shopId || req.query?.shopId || req.params?.shopId) as string;
    if (!sid) throw new AppError('shopId is required', 400, 'SHOP_REQUIRED');
    return sid;
  }
  if (!req.scope!.shopId) throw new AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
  return req.scope!.shopId;
}

export async function listCustomers(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.$or = [
        { createdByShopId: req.scope!.shopId },
        { 'shopAccounts.shopId': req.scope!.shopId },
      ];
    } else if (req.query.shopId) {
      filter.$or = [
        { createdByShopId: req.query.shopId },
        { 'shopAccounts.shopId': req.query.shopId },
      ];
    }

    if (req.query.search) {
      const rx = new RegExp(String(req.query.search), 'i');
      filter.$and = [{ $or: [{ name: rx }, { phone: rx }, { email: rx }] }];
    }

    const [customers, total] = await Promise.all([
      Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Customer.countDocuments(filter),
    ]);

    const shopId = req.scope!.shopId || (req.query.shopId as string) || null;
    const enriched = customers.map((c) => {
      const shopAcc = shopId
        ? c.shopAccounts?.find((a) => String(a.shopId) === String(shopId))
        : null;
      const totalOutstanding = shopAcc
        ? shopAcc.currentOutstanding
        : (c.shopAccounts || []).reduce((s, a) => s + a.currentOutstanding, 0);
      return {
        ...c,
        shopAccount: shopAcc || null,
        outstandingBalance: totalOutstanding,
      };
    });

    return sendSuccess(res, enriched, 'Customers fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createShopCustomer(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopIdForLedger(req);
    const { name, phone, email, address, openingBalance, creditLimit, dueDate } = req.body;

    const customer = await runInTransaction(async (session) => {
      const [created] = await Customer.create(
        [
          {
            organizationId: req.scope!.organizationId,
            createdByShopId: shopId,
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            address: address.trim(),
            shopAccounts: [
              {
                shopId: new mongoose.Types.ObjectId(shopId),
                openingBalance: openingBalance || 0,
                currentOutstanding: 0,
                creditLimit: creditLimit ?? 5000,
                dueDate: dueDate ? new Date(dueDate) : null,
                lastPaymentDate: null,
              },
            ],
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      if (openingBalance > 0) {
        await recordCustomerLedgerEntry(
          {
            organizationId: req.scope!.organizationId,
            shopId,
            customerId: String(created._id),
            entryType: 'OPENING',
            referenceType: 'OPENING_BALANCE',
            debitAmount: openingBalance,
            note: 'Opening Balance',
            createdBy: req.user!.id,
          },
          session
        );
      }

      return Customer.findById(created._id).session(session || null);
    });

    return sendSuccess(res, customer, 'Customer created', 201);
  } catch (err) {
    next(err);
  }
}

export async function getCustomerLedger(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopIdForLedger(req);
    const customer = await Customer.findOne({
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    }).lean();
    if (!customer) return next(new AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));

    const shopAccount = customer.shopAccounts?.find((a) => String(a.shopId) === String(shopId)) || {
      shopId,
      openingBalance: 0,
      currentOutstanding: 0,
      creditLimit: 5000,
      dueDate: null,
      lastPaymentDate: null,
    };

    const entries = await CustomerLedger.find({
      organizationId: req.scope!.organizationId,
      shopId,
      customerId: customer._id,
    })
      .sort({ createdAt: -1 })
      .lean();

    const totalPurchase = entries.reduce((s, e) => s + (e.entryType === 'SALE_CREDIT' || e.entryType === 'OPENING' ? e.debitAmount : 0), 0);
    const totalPaid = entries.reduce((s, e) => s + (e.entryType === 'PAYMENT' ? e.creditAmount : 0), 0);

    return sendSuccess(res, {
      customer,
      shopAccount,
      summary: {
        totalPurchase,
        totalPaid,
        outstanding: shopAccount.currentOutstanding,
      },
      entries,
    });
  } catch (err) {
    next(err);
  }
}

export async function collectCustomerPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopIdForLedger(req);
    const { amount, paymentMethod, note, idempotencyKey } = req.body;

    const result = await runInTransaction(async (session) => {
      if (idempotencyKey) {
        const existing = await CustomerLedger.findOne({ shopId, idempotencyKey }).session(session || null);
        if (existing) return { ledger: existing, duplicatePrevented: true };
      }

      const ledger = await recordCustomerLedgerEntry(
        {
          organizationId: req.scope!.organizationId,
          shopId,
          customerId: String(req.params.id),
          idempotencyKey,
          entryType: 'PAYMENT',
          referenceType: 'CUSTOMER_PAYMENT',
          creditAmount: amount,
          paymentMethod,
          note: note || `Payment received (${paymentMethod})`,
          createdBy: req.user!.id,
        },
        session
      );

      const galaType = paymentMethod === 'CASH' ? GALA_TYPES.CASH_GALA : GALA_TYPES.ONLINE_GALA;

      await Payment.create(
        [
          {
            organizationId: req.scope!.organizationId,
            locationType: 'SHOP',
            shopId,
            referenceType: 'CUSTOMER_LEDGER',
            referenceId: ledger._id,
            idempotencyKey: idempotencyKey ? `PAY:${idempotencyKey}` : undefined,
            customerId: req.params.id,
            paymentMethod,
            direction: 'IN',
            amount,
            status: 'COMPLETED',
            galaType,
            collectedBy: req.user!.id,
            notes: note || 'Customer ledger payment',
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      await recordGalaTransaction(
        {
          organizationId: req.scope!.organizationId,
          locationType: 'SHOP',
          shopId,
          accountType: galaType,
          idempotencyKey: idempotencyKey ? `GALA:${idempotencyKey}` : undefined,
          transactionType: 'CUSTOMER_PAYMENT_IN',
          direction: 'IN',
          amount,
          referenceType: 'CUSTOMER_LEDGER',
          referenceId: String(ledger._id),
          reason: `Customer payment collected (${paymentMethod})`,
          createdBy: req.user!.id,
        },
        session
      );

      return { ledger, duplicatePrevented: false };
    });

    return sendSuccess(res, result, 'Customer payment collected and Gala updated', 201);
  } catch (err) {
    next(err);
  }
}

export async function downloadLedgerPdf(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopIdForLedger(req);
    const [customer, shop, entries] = await Promise.all([
      Customer.findOne({ _id: req.params.id, organizationId: req.scope!.organizationId }).lean(),
      Shop.findById(shopId).lean(),
      CustomerLedger.find({ organizationId: req.scope!.organizationId, shopId, customerId: req.params.id }).sort({
        createdAt: 1,
      }),
    ]);

    if (!customer) return next(new AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));
    const acc = customer.shopAccounts?.find((a) => String(a.shopId) === String(shopId));

    const pdf = await buildLedgerStatementPdfBuffer({
      shopName: shop?.name || 'Suddhanta Dairy Shop',
      customerName: customer.name,
      customerPhone: customer.phone,
      outstanding: acc?.currentOutstanding || 0,
      entries,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=ledger-${customer.phone}.pdf`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}

// ==================== LOGGED-IN ONLINE CUSTOMER PROFILE & ADDRESSES ====================
export async function getMyAddresses(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user!.customerId) return next(new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
    const addresses = await CustomerAddress.find({ customerId: req.user!.customerId })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    return sendSuccess(res, addresses);
  } catch (err) {
    next(err);
  }
}

export async function createMyAddress(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user!.customerId) return next(new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
    if (req.body.isDefault) {
      await CustomerAddress.updateMany({ customerId: req.user!.customerId }, { $set: { isDefault: false } });
    }
    const addr = await CustomerAddress.create({
      ...req.body,
      organizationId: req.user!.organizationId,
      customerId: req.user!.customerId,
    });
    return sendSuccess(res, addr, 'Address added', 201);
  } catch (err) {
    next(err);
  }
}

export async function deleteMyAddress(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user!.customerId) return next(new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
    await CustomerAddress.deleteOne({ _id: req.params.id, customerId: req.user!.customerId });
    return sendSuccess(res, null, 'Address removed');
  } catch (err) {
    next(err);
  }
}

export async function getMyPayments(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user!.customerId) return next(new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
    const payments = await Payment.find({
      organizationId: req.user!.organizationId,
      customerId: req.user!.customerId,
    })
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, payments);
  } catch (err) {
    next(err);
  }
}
