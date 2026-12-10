import mongoose, { Document, Schema } from 'mongoose';
import { TRANSFER_STATUS } from '../utils/constants';

export interface IStockTransfer extends Document {
  organizationId: mongoose.Types.ObjectId;
  challanNumber: string;
  fromPlantId: mongoose.Types.ObjectId;
  toShopId: mongoose.Types.ObjectId;
  status: (typeof TRANSFER_STATUS)[keyof typeof TRANSFER_STATUS];
  dispatchedBy: mongoose.Types.ObjectId | null;
  dispatchedAt: Date | null;
  receivedBy: mongoose.Types.ObjectId | null;
  receivedAt: Date | null;
  approvedBy: mongoose.Types.ObjectId | null;
  approvedAt: Date | null;
  notes: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const stockTransferSchema = new Schema<IStockTransfer>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    challanNumber: { type: String, required: true, uppercase: true, trim: true },
    fromPlantId: { type: Schema.Types.ObjectId, ref: 'Plant', required: true },
    toShopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    status: { type: String, enum: Object.values(TRANSFER_STATUS), default: TRANSFER_STATUS.DISPATCHED },
    dispatchedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    dispatchedAt: { type: Date, default: null },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    receivedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'stockTransfers' }
);

stockTransferSchema.index({ organizationId: 1, challanNumber: 1 }, { unique: true });
stockTransferSchema.index({ fromPlantId: 1, status: 1 });
stockTransferSchema.index({ toShopId: 1, status: 1 });

export const StockTransfer = mongoose.model<IStockTransfer>('StockTransfer', stockTransferSchema);
