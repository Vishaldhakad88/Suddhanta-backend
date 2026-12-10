import mongoose, { Document, Schema } from 'mongoose';

export interface IInventory extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  productId: mongoose.Types.ObjectId;
  batchNumber: string;
  manufacturedDate: Date | null;
  expiryDate: Date | null;
  quantityOnHand: number;
  quantityReserved: number;
  costPrice: number;
  createdAt: Date;
  updatedAt: Date;
}

const inventorySchema = new Schema<IInventory>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    batchNumber: { type: String, default: 'GENERAL', uppercase: true, trim: true },
    manufacturedDate: { type: Date, default: null },
    expiryDate: { type: Date, default: null },
    quantityOnHand: { type: Number, default: 0, min: 0 },
    quantityReserved: { type: Number, default: 0, min: 0 },
    costPrice: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: 'inventory' }
);

inventorySchema.index(
  { organizationId: 1, locationType: 1, plantId: 1, shopId: 1, productId: 1, batchNumber: 1 },
  { unique: true }
);
inventorySchema.index({ shopId: 1, productId: 1, expiryDate: 1 });
inventorySchema.index({ plantId: 1, productId: 1, expiryDate: 1 });

export const Inventory = mongoose.model<IInventory>('Inventory', inventorySchema);
