import mongoose, { Document, Schema } from 'mongoose';

export interface IPaymentVerification extends Document {
  organizationId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId | null;
  orderId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId | null;
  upiIdUsed: string;
  expectedAmount: number;
  submittedAmount: number;
  utrNumber: string;
  screenshotUrl: string;
  submittedBy: mongoose.Types.ObjectId | null;
  submittedAt: Date;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
  reviewedBy: mongoose.Types.ObjectId | null;
  reviewedAt: Date | null;
  reviewNote: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentVerificationSchema = new Schema<IPaymentVerification>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    upiIdUsed: { type: String, required: true },
    expectedAmount: { type: Number, required: true },
    submittedAmount: { type: Number, required: true },
    utrNumber: { type: String, required: true, trim: true },
    screenshotUrl: { type: String, default: '' },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['SUBMITTED', 'VERIFIED', 'REJECTED'], default: 'SUBMITTED' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
  },
  { timestamps: true, collection: 'paymentVerifications' }
);

paymentVerificationSchema.index({ orderId: 1 });
paymentVerificationSchema.index({ shopId: 1, status: 1 });
paymentVerificationSchema.index({ utrNumber: 1 });

export const PaymentVerification = mongoose.model<IPaymentVerification>('PaymentVerification', paymentVerificationSchema);
