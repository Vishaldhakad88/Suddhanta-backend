import mongoose, { Document, Schema } from 'mongoose';

export type StockMovementType =
  | 'IN'
  | 'OUT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'ADJUSTMENT'
  | 'DAMAGE'
  | 'EXPIRED'
  | 'SALE'
  | 'SALE_RETURN'
  | 'ORDER_COMMIT'
  | 'RESERVE'
  | 'RELEASE'
  | 'PRODUCTION_IN'
  | 'PRODUCTION_OUT'
  | 'PURCHASE_IN'
  | 'PURCHASE_RETURN';

export interface IStockMovement extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  productId: mongoose.Types.ObjectId;
  batchNumber: string;
  movementType: StockMovementType;
  quantityChange: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: mongoose.Types.ObjectId | null;
  reason: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const stockMovementSchema = new Schema<IStockMovement>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    batchNumber: { type: String, default: 'GENERAL' },
    movementType: {
      type: String,
      enum: [
        'IN',
        'OUT',
        'TRANSFER_OUT',
        'TRANSFER_IN',
        'ADJUSTMENT',
        'DAMAGE',
        'EXPIRED',
        'SALE',
        'SALE_RETURN',
        'ORDER_COMMIT',
        'RESERVE',
        'RELEASE',
        'PRODUCTION_IN',
        'PRODUCTION_OUT',
        'PURCHASE_IN',
        'PURCHASE_RETURN',
      ],
      required: true,
    },
    quantityChange: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    referenceType: { type: String, default: '' },
    referenceId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'stockMovements' }
);

stockMovementSchema.index({ organizationId: 1, plantId: 1, shopId: 1, productId: 1, createdAt: -1 });

export const StockMovement = mongoose.model<IStockMovement>('StockMovement', stockMovementSchema);
