import mongoose, { Document, Schema } from 'mongoose';

export interface IOrderAssignment extends Document {
  organizationId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  assignedBy: mongoose.Types.ObjectId;
  assignedAt: Date;
  status: 'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'REJECTED' | 'REASSIGNED';
  respondedBy: mongoose.Types.ObjectId | null;
  respondedAt: Date | null;
  rejectionReason: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderAssignmentSchema = new Schema<IOrderAssignment>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['PENDING_ACCEPTANCE', 'ACCEPTED', 'REJECTED', 'REASSIGNED'],
      default: 'PENDING_ACCEPTANCE',
    },
    respondedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    respondedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: '' },
  },
  { timestamps: true, collection: 'orderAssignments' }
);

orderAssignmentSchema.index({ orderId: 1, createdAt: -1 });
orderAssignmentSchema.index({ shopId: 1, status: 1 });

export const OrderAssignment = mongoose.model<IOrderAssignment>('OrderAssignment', orderAssignmentSchema);
