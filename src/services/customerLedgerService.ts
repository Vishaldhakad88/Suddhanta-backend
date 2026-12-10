import mongoose, { ClientSession } from 'mongoose';
import { Customer, CustomerLedger } from '../models';
import { AppError } from '../utils/apiResponse';

export interface LedgerEntryInput {
  organizationId: string;
  shopId: string;
  customerId: string;
  idempotencyKey?: string;
  entryType: 'OPENING' | 'SALE_CREDIT' | 'PAYMENT' | 'RETURN_CREDIT' | 'ADJUSTMENT';
  referenceType: string;
  referenceId?: string | null;
  debitAmount?: number;
  creditAmount?: number;
  paymentMethod?: string;
  note?: string;
  createdBy?: string | null;
}

export async function recordCustomerLedgerEntry(
  input: LedgerEntryInput,
  session?: ClientSession | null
) {
  if (input.idempotencyKey) {
    const existing = await CustomerLedger.findOne({
      shopId: input.shopId,
      idempotencyKey: input.idempotencyKey,
    }).session(session || null);
    if (existing) return existing;
  }

  const customer = await Customer.findOne({
    _id: input.customerId,
    organizationId: input.organizationId,
  }).session(session || null);

  if (!customer) {
    throw new AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
  }

  let accountIndex = customer.shopAccounts.findIndex(
    (acc) => String(acc.shopId) === String(input.shopId)
  );

  if (accountIndex === -1) {
    customer.shopAccounts.push({
      shopId: new mongoose.Types.ObjectId(input.shopId),
      openingBalance: 0,
      currentOutstanding: 0,
      creditLimit: 5000,
      dueDate: null,
      lastPaymentDate: null,
    });
    accountIndex = customer.shopAccounts.length - 1;
  }

  const debit = input.debitAmount || 0;
  const credit = input.creditAmount || 0;
  const current = customer.shopAccounts[accountIndex].currentOutstanding;
  const balanceAfter = Number((current + debit - credit).toFixed(2));

  customer.shopAccounts[accountIndex].currentOutstanding = balanceAfter;
  if (input.entryType === 'PAYMENT') {
    customer.shopAccounts[accountIndex].lastPaymentDate = new Date();
  }

  await customer.save(session ? { session } : undefined);

  const [ledger] = await CustomerLedger.create(
    [
      {
        organizationId: input.organizationId,
        shopId: input.shopId,
        customerId: input.customerId,
        idempotencyKey: input.idempotencyKey,
        entryType: input.entryType,
        referenceType: input.referenceType,
        referenceId: input.referenceId || null,
        debitAmount: debit,
        creditAmount: credit,
        balanceAfter,
        paymentMethod: input.paymentMethod || '',
        note: input.note || '',
        createdBy: input.createdBy || null,
      },
    ],
    session ? { session } : undefined
  );

  return ledger;
}
