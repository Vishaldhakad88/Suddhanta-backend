import mongoose, { Document, Schema } from 'mongoose';

export interface IInputMaterial {
  productId?: mongoose.Types.ObjectId | null;
  materialName: string;
  quantity: number;
  unit: string;
  cost: number;
}

export interface IProduction extends Document {
  organizationId: mongoose.Types.ObjectId;
  plantId: mongoose.Types.ObjectId;
  batchNumber: string;
  productId: mongoose.Types.ObjectId;
  productionDate: Date;
  expiryDate: Date;
  inputMilkLitres: number;
  inputMaterials: IInputMaterial[];
  outputQuantity: number;
  wastageQuantity: number;
  productionCost: number;
  costPerUnit: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  notes: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const inputMaterialSchema = new Schema<IInputMaterial>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    materialName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, default: 'Litre' },
    cost: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const productionSchema = new Schema<IProduction>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', required: true },
    batchNumber: { type: String, required: true, uppercase: true, trim: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productionDate: { type: Date, default: Date.now },
    expiryDate: { type: Date, required: true },
    inputMilkLitres: { type: Number, default: 0, min: 0 },
    inputMaterials: { type: [inputMaterialSchema], default: [] },
    outputQuantity: { type: Number, required: true, min: 0.01 },
    wastageQuantity: { type: Number, default: 0, min: 0 },
    productionCost: { type: Number, default: 0, min: 0 },
    costPerUnit: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], default: 'COMPLETED' },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'production' }
);

productionSchema.index({ organizationId: 1, plantId: 1, batchNumber: 1 }, { unique: true });
productionSchema.index({ plantId: 1, productionDate: -1 });

export const Production = mongoose.model<IProduction>('Production', productionSchema);
