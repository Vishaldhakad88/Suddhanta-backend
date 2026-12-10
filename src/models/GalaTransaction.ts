import mongoose, { Document, Schema } from 'mongoose';
import { GALA_TYPES } from '../utils/constants';

export type GalaTransactionType =
  | 'OPENING_BALANCE'
  | 'SALE_IN'
  | 'CUSTOMER_PAYMENT_IN'
  | 'ORDER_PAYMENT_IN'
  | 'EXPENSE_OUT'
  | 'PURCHASE_OUT'
  | 'SUPPLIER_OUT'
  | 'MANUAL_ADJUSTMENT_IN'
  | 'MANUAL_ADJUSTMENT_OUT'
  | 'HANDOVER'
  | 'CLOSING_SNAPSHOT'
  | 'REVERSAL';

export interface IGalaTransaction extends Document {
  organizationId: mongoose.Types.ObjectId;
  galaAccountId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  accountType: (typeof GALA_TYPES)[keyof typeof GALA_TYPES];
  idempotencyKey?: string;
  transactionType: GalaTransactionType;
  direction: 'IN' | 'OUT';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: mongoose.Types.ObjectId | null;
  reason: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const galaTransactionSchema = new Schema<IGalaTransaction>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    galaAccountId: { type: Schema.Types.ObjectId, ref: 'GalaAccount', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    accountType: { type: String, enum: Object.values(GALA_TYPES), required: true },
    idempotencyKey: { type: String, default: undefined },
    transactionType: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'SALE_IN',
        'CUSTOMER_PAYMENT_IN',
        'ORDER_PAYMENT_IN',
        'EXPENSE_OUT',
        'PURCHASE_OUT',
        'SUPPLIER_OUT',
        'MANUAL_ADJUSTMENT_IN',
        'MANUAL_ADJUSTMENT_OUT',
        'HANDOVER',
        'CLOSING_SNAPSHOT',
        'REVERSAL',
      ],
      required: true,
    },
    direction: { type: String, enum: ['IN', 'OUT'], required: true },
    amount: { type: Number, required: true, min: 0 },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    referenceType: { type: String, default: '' },
    referenceId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'galaTransactions' }
);

galaTransactionSchema.index({ galaAccountId: 1, createdAt: -1 });
galaTransactionSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
galaTransactionSchema.index({ shopId: 1, plantId: 1, createdAt: -1 });

export const GalaTransaction = mongoose.model<IGalaTransaction>('GalaTransaction', galaTransactionSchema);
