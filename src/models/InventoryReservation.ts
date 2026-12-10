import mongoose, { Document, Schema } from 'mongoose';

export interface IInventoryReservation extends Document {
  organizationId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  inventoryId: mongoose.Types.ObjectId;
  batchNumber: string;
  quantity: number;
  status: 'RESERVED' | 'COMMITTED' | 'RELEASED';
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const inventoryReservationSchema = new Schema<IInventoryReservation>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    inventoryId: { type: Schema.Types.ObjectId, ref: 'Inventory', required: true },
    batchNumber: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0.01 },
    status: { type: String, enum: ['RESERVED', 'COMMITTED', 'RELEASED'], default: 'RESERVED' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'inventoryReservations' }
);

inventoryReservationSchema.index({ orderId: 1, status: 1 });
inventoryReservationSchema.index({ shopId: 1, productId: 1, status: 1 });

export const InventoryReservation = mongoose.model<IInventoryReservation>('InventoryReservation', inventoryReservationSchema);
