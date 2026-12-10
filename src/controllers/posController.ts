import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  BusinessSettings,
  Inventory,
  Invoice,
  Product,
  Sale,
  SaleItem,
  Shop,
  resolveProductPriceForShop,
} from '../models';
import { cancelOrReturnSale, createCounterSale } from '../services/posService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { ROLES } from '../utils/constants';
import { buildInvoicePdfBuffer } from '../utils/pdfGenerator';

export const createSaleSchema = z.object({
  shopId: z.string().optional(),
  idempotencyKey: z.string().optional(),
  customerId: z.string().nullable().optional(),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  paymentMethod: z.enum(['CASH', 'UPI', 'SPLIT', 'CREDIT']),
  cashPaidAmount: z.coerce.number().min(0).optional().default(0),
  onlinePaidAmount: z.coerce.number().min(0).optional().default(0),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        discountAmount: z.coerce.number().min(0).optional().default(0),
      })
    )
    .min(1),
});

export const cancelSaleSchema = z.object({
  reason: z.string().min(2),
  mode: z.enum(['CANCELLED', 'RETURNED']).optional().default('CANCELLED'),
});

function resolveShopId(req: Request): string {
  if (req.user!.role === ROLES.SUPER_ADMIN) {
    const sid = (req.body?.shopId || req.query?.shopId || req.params?.shopId) as string;
    if (!sid) throw new AppError('shopId is required', 400, 'SHOP_REQUIRED');
    return sid;
  }
  if (!req.scope!.shopId) throw new AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
  return req.scope!.shopId;
}

export async function getPosCatalog(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopId(req);
    const orgId = req.scope!.organizationId;

    const [products, inventory] = await Promise.all([
      Product.find({ organizationId: orgId, isActive: true, isDeleted: false })
        .populate('categoryId', 'name slug')
        .sort({ name: 1 })
        .lean(),
      Inventory.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            locationType: 'SHOP',
            shopId: new mongoose.Types.ObjectId(shopId),
          },
        },
        {
          $group: {
            _id: '$productId',
            onHand: { $sum: '$quantityOnHand' },
            reserved: { $sum: '$quantityReserved' },
          },
        },
      ]),
    ]);

    const stockMap = new Map<string, number>();
    for (const row of inventory) {
      stockMap.set(String(row._id), Math.max(0, Number((row.onHand - row.reserved).toFixed(3))));
    }

    const posProducts = products.map((p) => ({
      ...p,
      sellingPrice: resolveProductPriceForShop(p, shopId),
      availableStock: stockMap.get(String(p._id)) || 0,
    }));

    return sendSuccess(res, posProducts);
  } catch (err) {
    next(err);
  }
}

export async function createPosSale(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = resolveShopId(req);
    const result = await createCounterSale({
      organizationId: req.scope!.organizationId,
      shopId,
      userId: req.user!.id,
      userRole: req.user!.role,
      ...req.body,
    });
    return sendSuccess(res, result, 'Sale completed successfully', result.duplicatePrevented ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function listSales(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.shopId = req.scope!.shopId;
    } else if (req.query.shopId) {
      filter.shopId = req.query.shopId;
    }
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search), 'i');
      filter.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
    }

    const [sales, total] = await Promise.all([
      Sale.find(filter)
        .populate('shopId', 'name code')
        .populate('createdBy', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Sale.countDocuments(filter),
    ]);

    return sendSuccess(res, sales, 'Sales fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function getSaleDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.scope!.shopId) filter.shopId = req.scope!.shopId;

    const sale = await Sale.findOne(filter).populate('shopId', 'name code address phone').lean();
    if (!sale) return next(new AppError('Sale not found', 404, 'SALE_NOT_FOUND'));

    const [items, invoice] = await Promise.all([
      SaleItem.find({ saleId: sale._id }).lean(),
      Invoice.findOne({ saleId: sale._id }).lean(),
    ]);

    return sendSuccess(res, { sale, items, invoice });
  } catch (err) {
    next(err);
  }
}

export async function cancelPosSale(req: Request, res: Response, next: NextFunction) {
  try {
    const saleFilter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.scope!.shopId) saleFilter.shopId = req.scope!.shopId;

    const existing = await Sale.findOne(saleFilter).lean();
    if (!existing) return next(new AppError('Sale not found', 404, 'SALE_NOT_FOUND'));

    const reversed = await cancelOrReturnSale({
      organizationId: req.scope!.organizationId,
      shopId: String(existing.shopId),
      saleId: String(existing._id),
      userId: req.user!.id,
      userRole: req.user!.role,
      reason: req.body.reason,
      mode: req.body.mode,
    });

    return sendSuccess(res, reversed, `Sale ${req.body.mode.toLowerCase()} successfully`);
  } catch (err) {
    next(err);
  }
}

export async function getInvoiceJson(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.scope!.shopId) filter.shopId = req.scope!.shopId;

    const invoice = await Invoice.findOne(filter).populate('shopId', 'name code address phone').lean();
    if (!invoice) return next(new AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND'));
    return sendSuccess(res, invoice);
  } catch (err) {
    next(err);
  }
}

export async function downloadInvoicePdf(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.scope!.shopId) filter.shopId = req.scope!.shopId;

    const invoice = await Invoice.findOne(filter);
    if (!invoice) return next(new AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND'));

    const [shop, settings] = await Promise.all([
      Shop.findById(invoice.shopId).lean(),
      BusinessSettings.findOne({ organizationId: invoice.organizationId }).lean(),
    ]);

    const pdf = await buildInvoicePdfBuffer(
      invoice,
      shop?.name || 'Suddhanta Dairy Shop',
      shop?.address || '',
      shop?.phone || '',
      settings
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${invoice.invoiceNumber}.pdf`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}
