import mongoose, { Document, Schema } from 'mongoose';

export interface ICustomerLedger extends Document {
  organizationId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  idempotencyKey?: string;
  entryType: 'OPENING' | 'SALE_CREDIT' | 'PAYMENT' | 'RETURN_CREDIT' | 'ADJUSTMENT';
  referenceType: string;
  referenceId: mongoose.Types.ObjectId | null;
  debitAmount: number;
  creditAmount: number;
  balanceAfter: number;
  paymentMethod: string;
  note: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const customerLedgerSchema = new Schema<ICustomerLedger>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    idempotencyKey: { type: String, default: undefined },
    entryType: {
      type: String,
      enum: ['OPENING', 'SALE_CREDIT', 'PAYMENT', 'RETURN_CREDIT', 'ADJUSTMENT'],
      required: true,
    },
    referenceType: { type: String, default: '' },
    referenceId: { type: Schema.Types.ObjectId, default: null },
    debitAmount: { type: Number, default: 0, min: 0 },
    creditAmount: { type: Number, default: 0, min: 0 },
    balanceAfter: { type: Number, required: true },
    paymentMethod: { type: String, default: '' },
    note: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'customerLedger' }
);

customerLedgerSchema.index({ organizationId: 1, shopId: 1, customerId: 1, createdAt: -1 });
customerLedgerSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const CustomerLedger = mongoose.model<ICustomerLedger>('CustomerLedger', customerLedgerSchema);
