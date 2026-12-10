import mongoose, { Document, Schema } from 'mongoose';
import { DELIVERY_STATUS } from '../utils/constants';

export interface IDeliveryAssignment extends Document {
  organizationId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  deliveryBoyId: mongoose.Types.ObjectId;
  assignedBy: mongoose.Types.ObjectId;
  status: (typeof DELIVERY_STATUS)[keyof typeof DELIVERY_STATUS];
  codAmountToCollect: number;
  codAmountCollected: number;
  codConfirmedByShop: boolean;
  codConfirmedBy: mongoose.Types.ObjectId | null;
  otpVerified: boolean;
  pickedUpAt: Date | null;
  deliveredAt: Date | null;
  failureReason: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const deliveryAssignmentSchema = new Schema<IDeliveryAssignment>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    deliveryBoyId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: Object.values(DELIVERY_STATUS), default: DELIVERY_STATUS.ASSIGNED },
    codAmountToCollect: { type: Number, default: 0, min: 0 },
    codAmountCollected: { type: Number, default: 0, min: 0 },
    codConfirmedByShop: { type: Boolean, default: false },
    codConfirmedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    otpVerified: { type: Boolean, default: false },
    pickedUpAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    failureReason: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true, collection: 'deliveryAssignments' }
);

deliveryAssignmentSchema.index({ orderId: 1 });
deliveryAssignmentSchema.index({ deliveryBoyId: 1, status: 1 });
deliveryAssignmentSchema.index({ shopId: 1, status: 1 });

export const DeliveryAssignment = mongoose.model<IDeliveryAssignment>('DeliveryAssignment', deliveryAssignmentSchema);
