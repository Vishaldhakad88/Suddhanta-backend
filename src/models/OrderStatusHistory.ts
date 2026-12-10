import mongoose, { Document, Schema } from 'mongoose';

export interface IOrderStatusHistory extends Document {
  organizationId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  fromStatus: string;
  toStatus: string;
  changedBy: mongoose.Types.ObjectId | null;
  role: string;
  note: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderStatusHistorySchema = new Schema<IOrderStatusHistory>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    fromStatus: { type: String, default: '' },
    toStatus: { type: String, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    role: { type: String, default: 'SYSTEM' },
    note: { type: String, default: '' },
  },
  { timestamps: true, collection: 'orderStatusHistory' }
);

orderStatusHistorySchema.index({ orderId: 1, createdAt: 1 });

export const OrderStatusHistory = mongoose.model<IOrderStatusHistory>('OrderStatusHistory', orderStatusHistorySchema);
