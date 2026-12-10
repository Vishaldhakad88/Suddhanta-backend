import mongoose, { Document, Schema } from 'mongoose';

export interface IPurchaseItem extends Document {
  organizationId: mongoose.Types.ObjectId;
  purchaseId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  batchNumber: string;
  expiryDate: Date | null;
  quantity: number;
  rate: number;
  taxRate: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseItemSchema = new Schema<IPurchaseItem>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    purchaseId: { type: Schema.Types.ObjectId, ref: 'Purchase', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    batchNumber: { type: String, default: 'GENERAL', uppercase: true, trim: true },
    expiryDate: { type: Date, default: null },
    quantity: { type: Number, required: true, min: 0.01 },
    rate: { type: Number, required: true, min: 0 },
    taxRate: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
  },
  { timestamps: true, collection: 'purchaseItems' }
);

purchaseItemSchema.index({ purchaseId: 1 });

export const PurchaseItem = mongoose.model<IPurchaseItem>('PurchaseItem', purchaseItemSchema);
