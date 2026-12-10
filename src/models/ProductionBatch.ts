import mongoose, { Document, Schema } from 'mongoose';

export interface IProductionBatch extends Document {
  organizationId: mongoose.Types.ObjectId;
  plantId: mongoose.Types.ObjectId;
  productionId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  batchNumber: string;
  manufacturedDate: Date;
  expiryDate: Date;
  initialQuantity: number;
  remainingQuantity: number;
  costPerUnit: number;
  status: 'ACTIVE' | 'DEPLETED' | 'EXPIRED';
  createdAt: Date;
  updatedAt: Date;
}

const productionBatchSchema = new Schema<IProductionBatch>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', required: true },
    productionId: { type: Schema.Types.ObjectId, ref: 'Production', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    batchNumber: { type: String, required: true, uppercase: true, trim: true },
    manufacturedDate: { type: Date, required: true },
    expiryDate: { type: Date, required: true },
    initialQuantity: { type: Number, required: true, min: 0 },
    remainingQuantity: { type: Number, required: true, min: 0 },
    costPerUnit: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['ACTIVE', 'DEPLETED', 'EXPIRED'], default: 'ACTIVE' },
  },
  { timestamps: true, collection: 'productionBatches' }
);

productionBatchSchema.index({ organizationId: 1, plantId: 1, productId: 1, expiryDate: 1 });

export const ProductionBatch = mongoose.model<IProductionBatch>('ProductionBatch', productionBatchSchema);
