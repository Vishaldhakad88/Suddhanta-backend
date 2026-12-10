import mongoose, { Document, Schema } from 'mongoose';

export interface IStockTransferItem extends Document {
  organizationId: mongoose.Types.ObjectId;
  stockTransferId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  batchNumber: string;
  expiryDate: Date | null;
  sentQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
  shortageQuantity: number;
  unitCost: number;
  createdAt: Date;
  updatedAt: Date;
}

const stockTransferItemSchema = new Schema<IStockTransferItem>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    stockTransferId: { type: Schema.Types.ObjectId, ref: 'StockTransfer', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    batchNumber: { type: String, required: true },
    expiryDate: { type: Date, default: null },
    sentQuantity: { type: Number, required: true, min: 0.01 },
    receivedQuantity: { type: Number, default: 0, min: 0 },
    damagedQuantity: { type: Number, default: 0, min: 0 },
    shortageQuantity: { type: Number, default: 0, min: 0 },
    unitCost: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: 'stockTransferItems' }
);

stockTransferItemSchema.index({ stockTransferId: 1 });

export const StockTransferItem = mongoose.model<IStockTransferItem>('StockTransferItem', stockTransferItemSchema);
