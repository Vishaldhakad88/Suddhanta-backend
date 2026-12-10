import mongoose, { Document, Schema } from 'mongoose';
import { PRODUCT_UNITS, ProductUnit } from '../utils/constants';

export interface IShopPriceOverride {
  shopId: mongoose.Types.ObjectId;
  sellingPrice: number;
}

export interface IProduct extends Document {
  organizationId: mongoose.Types.ObjectId;
  name: string;
  sku: string;
  barcode: string;
  categoryId: mongoose.Types.ObjectId;
  description: string;
  images: string[];
  unit: ProductUnit;
  packSize: number;
  purchasePrice: number;
  defaultSellingPrice: number;
  shopPrices: IShopPriceOverride[];
  taxRate: number;
  minStock: number;
  expiryTracking: boolean;
  batchTracking: boolean;
  shelfLifeDays: number;
  sectionTag: 'FRESH_MILK' | 'GHEE_PANEER' | 'CURD_LASSI' | 'SWEETS' | 'OTHER';
  isFeatured: boolean;
  isActive: boolean;
  isDeleted: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const shopPriceSchema = new Schema<IShopPriceOverride>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    sellingPrice: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const productSchema = new Schema<IProduct>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, uppercase: true, trim: true },
    barcode: { type: String, default: '', trim: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    description: { type: String, default: '' },
    images: { type: [String], default: [] },
    unit: { type: String, enum: PRODUCT_UNITS, required: true },
    packSize: { type: Number, default: 1, min: 0.01 },
    purchasePrice: { type: Number, required: true, min: 0 },
    defaultSellingPrice: { type: Number, required: true, min: 0 },
    shopPrices: { type: [shopPriceSchema], default: [] },
    taxRate: { type: Number, default: 0, min: 0, max: 50 },
    minStock: { type: Number, default: 10, min: 0 },
    expiryTracking: { type: Boolean, default: true },
    batchTracking: { type: Boolean, default: true },
    shelfLifeDays: { type: Number, default: 3, min: 1 },
    sectionTag: {
      type: String,
      enum: ['FRESH_MILK', 'GHEE_PANEER', 'CURD_LASSI', 'SWEETS', 'OTHER'],
      default: 'OTHER',
    },
    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'products' }
);

productSchema.index({ organizationId: 1, sku: 1 }, { unique: true });
productSchema.index({ organizationId: 1, categoryId: 1, isActive: 1 });
productSchema.index({ organizationId: 1, barcode: 1 });

export const Product = mongoose.model<IProduct>('Product', productSchema);

export function resolveProductPriceForShop(product: Pick<IProduct, 'defaultSellingPrice' | 'shopPrices'>, shopId?: string | null): number {
  if (!shopId || !product.shopPrices?.length) return product.defaultSellingPrice;
  const override = product.shopPrices.find((sp) => String(sp.shopId) === String(shopId));
  return override ? override.sellingPrice : product.defaultSellingPrice;
}
