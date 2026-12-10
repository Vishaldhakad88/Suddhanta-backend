import mongoose, { Document, Schema } from 'mongoose';

export interface ISale extends Document {
  organizationId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  idempotencyKey: string | null;
  customerId: mongoose.Types.ObjectId | null;
  customerName: string;
  customerPhone: string;
  saleType: 'COUNTER' | 'ONLINE';
  orderId: mongoose.Types.ObjectId | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  cashPaidAmount: number;
  onlinePaidAmount: number;
  creditAmount: number;
  paymentMethod: 'CASH' | 'UPI' | 'SPLIT' | 'CREDIT';
  status: 'COMPLETED' | 'CANCELLED' | 'RETURNED';
  cancelledReason: string;
  cancelledBy: mongoose.Types.ObjectId | null;
  cancelledAt: Date | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const saleSchema = new Schema<ISale>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    invoiceNumber: { type: String, required: true, uppercase: true, trim: true },
    idempotencyKey: { type: String, default: undefined },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
    customerName: { type: String, default: 'Walk-in Customer' },
    customerPhone: { type: String, default: '' },
    saleType: { type: String, enum: ['COUNTER', 'ONLINE'], default: 'COUNTER' },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    cashPaidAmount: { type: Number, default: 0, min: 0 },
    onlinePaidAmount: { type: Number, default: 0, min: 0 },
    creditAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, enum: ['CASH', 'UPI', 'SPLIT', 'CREDIT'], required: true },
    status: { type: String, enum: ['COMPLETED', 'CANCELLED', 'RETURNED'], default: 'COMPLETED' },
    cancelledReason: { type: String, default: '' },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'sales' }
);

saleSchema.index({ organizationId: 1, shopId: 1, invoiceNumber: 1 }, { unique: true });
saleSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
saleSchema.index({ shopId: 1, createdAt: -1 });

export const Sale = mongoose.model<ISale>('Sale', saleSchema);
