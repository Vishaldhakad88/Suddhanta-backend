import mongoose, { Document, Schema } from 'mongoose';

export interface IPayment extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  referenceType: 'SALE' | 'ORDER' | 'CUSTOMER_LEDGER' | 'PURCHASE' | 'MILK_PROCUREMENT';
  referenceId: mongoose.Types.ObjectId;
  idempotencyKey?: string;
  customerId: mongoose.Types.ObjectId | null;
  supplierId: mongoose.Types.ObjectId | null;
  paymentMethod: 'CASH' | 'UPI' | 'BANK_TRANSFER';
  direction: 'IN' | 'OUT';
  amount: number;
  status: 'PENDING' | 'SUBMITTED' | 'VERIFIED' | 'COMPLETED' | 'REJECTED' | 'REFUNDED';
  galaType: 'CASH_GALA' | 'ONLINE_GALA';
  utrNumber: string;
  screenshotUrl: string;
  collectedBy: mongoose.Types.ObjectId | null;
  verifiedBy: mongoose.Types.ObjectId | null;
  verifiedAt: Date | null;
  notes: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    referenceType: {
      type: String,
      enum: ['SALE', 'ORDER', 'CUSTOMER_LEDGER', 'PURCHASE', 'MILK_PROCUREMENT'],
      required: true,
    },
    referenceId: { type: Schema.Types.ObjectId, required: true },
    idempotencyKey: { type: String, default: undefined },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    paymentMethod: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER'], required: true },
    direction: { type: String, enum: ['IN', 'OUT'], default: 'IN' },
    amount: { type: Number, required: true, min: 0.01 },
    status: {
      type: String,
      enum: ['PENDING', 'SUBMITTED', 'VERIFIED', 'COMPLETED', 'REJECTED', 'REFUNDED'],
      default: 'COMPLETED',
    },
    galaType: { type: String, enum: ['CASH_GALA', 'ONLINE_GALA'], required: true },
    utrNumber: { type: String, default: '' },
    screenshotUrl: { type: String, default: '' },
    collectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'payments' }
);

paymentSchema.index({ organizationId: 1, shopId: 1, plantId: 1, createdAt: -1 });
paymentSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
paymentSchema.index({ referenceType: 1, referenceId: 1 });

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema);
