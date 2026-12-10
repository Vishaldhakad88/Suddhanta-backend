import mongoose, { Document, Schema } from 'mongoose';
import { ORDER_PAYMENT_STATUS, ORDER_STATUS } from '../utils/constants';

export interface IOrder extends Document {
  organizationId: mongoose.Types.ObjectId;
  orderNumber: string;
  idempotencyKey?: string;
  customerId: mongoose.Types.ObjectId;
  customerUserId: mongoose.Types.ObjectId | null;
  assignedShopId: mongoose.Types.ObjectId | null;
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  deliveryAddressSnapshot: {
    fullName: string;
    phone: string;
    line1: string;
    line2?: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
  } | null;
  subtotal: number;
  deliveryCharge: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: 'COD' | 'UPI';
  paymentStatus: (typeof ORDER_PAYMENT_STATUS)[keyof typeof ORDER_PAYMENT_STATUS];
  orderStatus: (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
  pickupOtp: string | null;
  deliveryOtp: string | null;
  deliveryBoyId: mongoose.Types.ObjectId | null;
  notes: string;
  cancellationReason: string;
  cancelledBy: mongoose.Types.ObjectId | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<IOrder>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    orderNumber: { type: String, required: true, uppercase: true, trim: true },
    idempotencyKey: { type: String, default: undefined },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedShopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    fulfillmentType: { type: String, enum: ['DELIVERY', 'PICKUP'], required: true },
    deliveryAddressSnapshot: { type: Schema.Types.Mixed, default: null },
    subtotal: { type: Number, required: true, min: 0 },
    deliveryCharge: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ['COD', 'UPI'], required: true },
    paymentStatus: {
      type: String,
      enum: Object.values(ORDER_PAYMENT_STATUS),
      default: ORDER_PAYMENT_STATUS.UNPAID,
    },
    orderStatus: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.PLACED,
    },
    pickupOtp: { type: String, default: null },
    deliveryOtp: { type: String, default: null },
    deliveryBoyId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, default: '' },
    cancellationReason: { type: String, default: '' },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'orders' }
);

orderSchema.index({ organizationId: 1, orderNumber: 1 }, { unique: true });
orderSchema.index({ organizationId: 1, orderStatus: 1, assignedShopId: 1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

export const Order = mongoose.model<IOrder>('Order', orderSchema);
