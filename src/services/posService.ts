import mongoose from 'mongoose';
import {
  BusinessSettings,
  Customer,
  Invoice,
  Payment,
  Product,
  Sale,
  SaleItem,
  Shop,
  resolveProductPriceForShop,
} from '../models';
import { AppError } from '../utils/apiResponse';
import { GALA_TYPES } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';
import { recordAuditLog } from './auditService';
import { recordCustomerLedgerEntry } from './customerLedgerService';
import { recordGalaTransaction } from './galaService';
import { addStock, deductStockFEFO } from './inventoryService';

export interface PosSaleItemInput {
  productId: string;
  quantity: number;
  discountAmount?: number;
}

export interface CreatePosSaleInput {
  organizationId: string;
  shopId: string;
  userId: string;
  userRole: string;
  idempotencyKey?: string;
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string;
  items: PosSaleItemInput[];
  discountAmount?: number;
  paymentMethod: 'CASH' | 'UPI' | 'SPLIT' | 'CREDIT';
  cashPaidAmount?: number;
  onlinePaidAmount?: number;
}

async function generateInvoiceNumber(organizationId: string): Promise<string> {
  const settings = await BusinessSettings.findOne({ organizationId }).lean();
  const prefix = settings?.invoicePrefix || 'SD';
  const ts = Date.now().toString().slice(-6);
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}-INV-${ts}${rand}`;
}

export async function createCounterSale(input: CreatePosSaleInput) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('At least one product item is required', 400, 'EMPTY_CART');
  }

  return runInTransaction(async (session) => {
    if (input.idempotencyKey) {
      const existing = await Sale.findOne({
        shopId: input.shopId,
        idempotencyKey: input.idempotencyKey,
      }).session(session || null);
      if (existing) {
        const items = await SaleItem.find({ saleId: existing._id }).session(session || null);
        const invoice = await Invoice.findOne({ saleId: existing._id }).session(session || null);
        return { sale: existing, items, invoice, duplicatePrevented: true };
      }
    }

    const shop = await Shop.findOne({ _id: input.shopId, organizationId: input.organizationId, isDeleted: false }).session(
      session || null
    );
    if (!shop) {
      throw new AppError('Shop not found', 404, 'SHOP_NOT_FOUND');
    }

    const settings = await BusinessSettings.findOne({ organizationId: input.organizationId }).session(session || null);
    const taxEnabled = settings?.taxEnabled ?? true;

    let customerName = input.customerName || 'Walk-in Customer';
    let customerPhone = input.customerPhone || '';
    let customerDoc = null;

    if (input.customerId) {
      customerDoc = await Customer.findOne({
        _id: input.customerId,
        organizationId: input.organizationId,
      }).session(session || null);
      if (!customerDoc) {
        throw new AppError('Selected customer not found', 404, 'CUSTOMER_NOT_FOUND');
      }
      customerName = customerDoc.name;
      customerPhone = customerDoc.phone;
    }

    let subtotal = 0;
    let totalItemDiscount = 0;
    let totalTax = 0;
    const preparedItems: Array<{
      productId: mongoose.Types.ObjectId;
      productName: string;
      unit: string;
      batchNumber: string;
      quantity: number;
      unitPrice: number;
      discountAmount: number;
      taxRate: number;
      taxAmount: number;
      totalAmount: number;
    }> = [];

    const saleObjectId = new mongoose.Types.ObjectId();

    for (const line of input.items) {
      const product = await Product.findOne({
        _id: line.productId,
        organizationId: input.organizationId,
        isDeleted: false,
      }).session(session || null);

      if (!product) {
        throw new AppError(`Product not found: ${line.productId}`, 404, 'PRODUCT_NOT_FOUND');
      }

      const unitPrice = resolveProductPriceForShop(product, input.shopId);
      const lineGross = Number((unitPrice * line.quantity).toFixed(2));
      const lineDiscount = Math.min(lineGross, Number((line.discountAmount || 0).toFixed(2)));
      const taxable = lineGross - lineDiscount;
      const taxRate = taxEnabled ? product.taxRate || 0 : 0;
      const taxAmount = Number(((taxable * taxRate) / 100).toFixed(2));
      const lineTotal = Number((taxable + taxAmount).toFixed(2));

      subtotal += lineGross;
      totalItemDiscount += lineDiscount;
      totalTax += taxAmount;

      const allocations = await deductStockFEFO(
        {
          organizationId: input.organizationId,
          locationType: 'SHOP',
          shopId: input.shopId,
          productId: String(product._id),
          quantity: line.quantity,
          movementType: 'SALE',
          referenceType: 'SALE',
          referenceId: String(saleObjectId),
          reason: `POS Counter Sale`,
          createdBy: input.userId,
        },
        session
      );

      // Record one SaleItem per batch allocation for accurate batch traceability
      for (const alloc of allocations) {
        const ratio = alloc.quantity / line.quantity;
        preparedItems.push({
          productId: product._id as mongoose.Types.ObjectId,
          productName: product.name,
          unit: product.unit,
          batchNumber: alloc.batchNumber,
          quantity: alloc.quantity,
          unitPrice,
          discountAmount: Number((lineDiscount * ratio).toFixed(2)),
          taxRate,
          taxAmount: Number((taxAmount * ratio).toFixed(2)),
          totalAmount: Number((lineTotal * ratio).toFixed(2)),
        });
      }
    }

    const billDiscount = Math.min(subtotal - totalItemDiscount, Number((input.discountAmount || 0).toFixed(2)));
    const totalDiscount = Number((totalItemDiscount + billDiscount).toFixed(2));
    const totalAmount = Math.max(0, Number((subtotal - totalDiscount + totalTax).toFixed(2)));

    let cashPaid = 0;
    let onlinePaid = 0;
    let creditAmount = 0;

    if (input.paymentMethod === 'CASH') {
      cashPaid = totalAmount;
    } else if (input.paymentMethod === 'UPI') {
      onlinePaid = totalAmount;
    } else if (input.paymentMethod === 'CREDIT') {
      if (!customerDoc) {
        throw new AppError('Credit / Udhar sale requires selecting a registered customer', 400, 'CUSTOMER_REQUIRED_FOR_CREDIT');
      }
      creditAmount = totalAmount;
    } else if (input.paymentMethod === 'SPLIT') {
      cashPaid = Number((input.cashPaidAmount || 0).toFixed(2));
      onlinePaid = Number((input.onlinePaidAmount || 0).toFixed(2));
      const totalPaid = Number((cashPaid + onlinePaid).toFixed(2));
      if (totalPaid > totalAmount + 0.01) {
        throw new AppError('Paid amount cannot exceed invoice total', 400, 'INVALID_SPLIT_AMOUNT');
      }
      creditAmount = Number((totalAmount - totalPaid).toFixed(2));
      if (creditAmount > 0.01 && !customerDoc) {
        throw new AppError('Unpaid balance requires a customer account for Udhar', 400, 'CUSTOMER_REQUIRED_FOR_CREDIT');
      }
    }

    const paidAmount = Number((cashPaid + onlinePaid).toFixed(2));
    const invoiceNumber = await generateInvoiceNumber(input.organizationId);

    const [sale] = await Sale.create(
      [
        {
          _id: saleObjectId,
          organizationId: input.organizationId,
          shopId: input.shopId,
          invoiceNumber,
          idempotencyKey: input.idempotencyKey,
          customerId: customerDoc ? customerDoc._id : null,
          customerName,
          customerPhone,
          saleType: 'COUNTER',
          subtotal: Number(subtotal.toFixed(2)),
          discountAmount: totalDiscount,
          taxAmount: Number(totalTax.toFixed(2)),
          totalAmount,
          paidAmount,
          cashPaidAmount: cashPaid,
          onlinePaidAmount: onlinePaid,
          creditAmount,
          paymentMethod: input.paymentMethod,
          status: 'COMPLETED',
          createdBy: input.userId,
        },
      ],
      session ? { session } : undefined
    );

    const saleItemDocs = await SaleItem.insertMany(
      preparedItems.map((item) => ({
        ...item,
        organizationId: input.organizationId,
        shopId: input.shopId,
        saleId: sale._id,
      })),
      { session: session || undefined }
    );

    const [invoice] = await Invoice.create(
      [
        {
          organizationId: input.organizationId,
          shopId: input.shopId,
          invoiceNumber,
          saleId: sale._id,
          customerId: customerDoc ? customerDoc._id : null,
          customerSnapshot: {
            name: customerName,
            phone: customerPhone,
            address: customerDoc?.address || '',
          },
          itemsSnapshot: preparedItems.map((i) => ({
            productId: String(i.productId),
            productName: i.productName,
            unit: i.unit,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            taxRate: i.taxRate,
            taxAmount: i.taxAmount,
            totalAmount: i.totalAmount,
          })),
          subtotal: sale.subtotal,
          taxAmount: sale.taxAmount,
          discountAmount: sale.discountAmount,
          totalAmount: sale.totalAmount,
          paidAmount: sale.paidAmount,
          paymentMethod: sale.paymentMethod,
          issuedAt: new Date(),
        },
      ],
      session ? { session } : undefined
    );

    // Record Cash Gala if cashPaid > 0
    if (cashPaid > 0) {
      await Payment.create(
        [
          {
            organizationId: input.organizationId,
            locationType: 'SHOP',
            shopId: input.shopId,
            referenceType: 'SALE',
            referenceId: sale._id,
            idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:CASH` : undefined,
            customerId: customerDoc ? customerDoc._id : null,
            paymentMethod: 'CASH',
            direction: 'IN',
            amount: cashPaid,
            status: 'COMPLETED',
            galaType: GALA_TYPES.CASH_GALA,
            collectedBy: input.userId,
            notes: `POS Cash Sale ${invoiceNumber}`,
            createdBy: input.userId,
          },
        ],
        session ? { session } : undefined
      );

      await recordGalaTransaction(
        {
          organizationId: input.organizationId,
          locationType: 'SHOP',
          shopId: input.shopId,
          accountType: GALA_TYPES.CASH_GALA,
          idempotencyKey: input.idempotencyKey ? `GALA:${input.idempotencyKey}:CASH` : undefined,
          transactionType: 'SALE_IN',
          direction: 'IN',
          amount: cashPaid,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          reason: `POS Cash Sale ${invoiceNumber}`,
          createdBy: input.userId,
        },
        session
      );
    }

    // Record Online Gala if onlinePaid > 0
    if (onlinePaid > 0) {
      await Payment.create(
        [
          {
            organizationId: input.organizationId,
            locationType: 'SHOP',
            shopId: input.shopId,
            referenceType: 'SALE',
            referenceId: sale._id,
            idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:UPI` : undefined,
            customerId: customerDoc ? customerDoc._id : null,
            paymentMethod: 'UPI',
            direction: 'IN',
            amount: onlinePaid,
            status: 'COMPLETED',
            galaType: GALA_TYPES.ONLINE_GALA,
            collectedBy: input.userId,
            notes: `POS UPI Sale ${invoiceNumber}`,
            createdBy: input.userId,
          },
        ],
        session ? { session } : undefined
      );

      await recordGalaTransaction(
        {
          organizationId: input.organizationId,
          locationType: 'SHOP',
          shopId: input.shopId,
          accountType: GALA_TYPES.ONLINE_GALA,
          idempotencyKey: input.idempotencyKey ? `GALA:${input.idempotencyKey}:UPI` : undefined,
          transactionType: 'SALE_IN',
          direction: 'IN',
          amount: onlinePaid,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          reason: `POS UPI Sale ${invoiceNumber}`,
          createdBy: input.userId,
        },
        session
      );
    }

    // Record Customer Ledger debit if creditAmount > 0 (NO Gala increase!)
    if (creditAmount > 0 && customerDoc) {
      await recordCustomerLedgerEntry(
        {
          organizationId: input.organizationId,
          shopId: input.shopId,
          customerId: String(customerDoc._id),
          idempotencyKey: input.idempotencyKey ? `LEDGER:${input.idempotencyKey}` : undefined,
          entryType: 'SALE_CREDIT',
          referenceType: 'SALE',
          referenceId: String(sale._id),
          debitAmount: creditAmount,
          paymentMethod: input.paymentMethod,
          note: `Credit purchase Invoice ${invoiceNumber}`,
          createdBy: input.userId,
        },
        session
      );
    }

    await recordAuditLog(
      {
        organizationId: input.organizationId,
        actorUserId: input.userId,
        actorRole: input.userRole,
        shopId: input.shopId,
        action: 'CREATE_POS_SALE',
        entityType: 'Sale',
        entityId: String(sale._id),
        afterData: { invoiceNumber, totalAmount, paymentMethod: input.paymentMethod },
      },
      session
    );

    return { sale, items: saleItemDocs, invoice, duplicatePrevented: false };
  });
}

export async function cancelOrReturnSale(params: {
  organizationId: string;
  shopId: string;
  saleId: string;
  userId: string;
  userRole: string;
  reason: string;
  mode: 'CANCELLED' | 'RETURNED';
}) {
  return runInTransaction(async (session) => {
    const sale = await Sale.findOne({
      _id: params.saleId,
      organizationId: params.organizationId,
      shopId: params.shopId,
    }).session(session || null);

    if (!sale) {
      throw new AppError('Sale not found', 404, 'SALE_NOT_FOUND');
    }
    if (sale.status !== 'COMPLETED') {
      throw new AppError(`Sale is already ${sale.status}`, 400, 'ALREADY_REVERSED');
    }

    const saleItems = await SaleItem.find({ saleId: sale._id }).session(session || null);

    // Restore stock
    for (const item of saleItems) {
      await addStock(
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: params.shopId,
          productId: String(item.productId),
          batchNumber: item.batchNumber,
          quantity: item.quantity,
          movementType: 'SALE_RETURN',
          referenceType: 'SALE',
          referenceId: String(sale._id),
          reason: `${params.mode}: ${params.reason}`,
          createdBy: params.userId,
        },
        session
      );
    }

    // Reverse Cash Gala if paid in cash
    if (sale.cashPaidAmount > 0) {
      await recordGalaTransaction(
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: params.shopId,
          accountType: GALA_TYPES.CASH_GALA,
          idempotencyKey: `REVERSAL:${sale._id}:CASH`,
          transactionType: 'REVERSAL',
          direction: 'OUT',
          amount: sale.cashPaidAmount,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          reason: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
          createdBy: params.userId,
        },
        session
      );
    }

    // Reverse Online Gala if paid via UPI
    if (sale.onlinePaidAmount > 0) {
      await recordGalaTransaction(
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: params.shopId,
          accountType: GALA_TYPES.ONLINE_GALA,
          idempotencyKey: `REVERSAL:${sale._id}:UPI`,
          transactionType: 'REVERSAL',
          direction: 'OUT',
          amount: sale.onlinePaidAmount,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          reason: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
          createdBy: params.userId,
        },
        session
      );
    }

    // Reverse Customer Credit if creditAmount > 0
    if (sale.creditAmount > 0 && sale.customerId) {
      await recordCustomerLedgerEntry(
        {
          organizationId: params.organizationId,
          shopId: params.shopId,
          customerId: String(sale.customerId),
          idempotencyKey: `REVERSAL:LEDGER:${sale._id}`,
          entryType: 'RETURN_CREDIT',
          referenceType: 'SALE',
          referenceId: String(sale._id),
          creditAmount: sale.creditAmount,
          paymentMethod: sale.paymentMethod,
          note: `Reversal for ${sale.invoiceNumber}: ${params.reason}`,
          createdBy: params.userId,
        },
        session
      );
    }

    sale.status = params.mode;
    sale.cancelledReason = params.reason;
    sale.cancelledBy = new mongoose.Types.ObjectId(params.userId);
    sale.cancelledAt = new Date();
    await sale.save(session ? { session } : undefined);

    await Invoice.updateOne(
      { saleId: sale._id },
      { $set: { status: 'CANCELLED' } },
      session ? { session } : undefined
    );

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.userId,
        actorRole: params.userRole,
        shopId: params.shopId,
        action: `SALE_${params.mode}`,
        entityType: 'Sale',
        entityId: String(sale._id),
        afterData: { status: sale.status, reason: params.reason },
      },
      session
    );

    return sale;
  });
}
