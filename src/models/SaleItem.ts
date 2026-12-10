import mongoose, { Document, Schema } from 'mongoose';

export interface ISaleItem extends Document {
  organizationId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  saleId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  productName: string;
  unit: string;
  batchNumber: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  createdAt: Date;
  updatedAt: Date;
}

const saleItemSchema = new Schema<ISaleItem>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unit: { type: String, required: true },
    batchNumber: { type: String, default: 'GENERAL' },
    quantity: { type: Number, required: true, min: 0.01 },
    unitPrice: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
  },
  { timestamps: true, collection: 'saleItems' }
);

saleItemSchema.index({ saleId: 1 });
saleItemSchema.index({ shopId: 1, productId: 1 });

export const SaleItem = mongoose.model<ISaleItem>('SaleItem', saleItemSchema);
