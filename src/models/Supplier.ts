import mongoose, { Document, Schema } from 'mongoose';

export interface ISupplier extends Document {
  organizationId: mongoose.Types.ObjectId;
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  name: string;
  phone: string;
  email: string;
  address: string;
  supplierType: 'FARMER' | 'RAW_MATERIAL' | 'PACKAGING' | 'GENERAL';
  defaultMilkRate: number;
  bankDetails: string;
  gstNumber: string;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const supplierSchema = new Schema<ISupplier>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', lowercase: true, trim: true },
    address: { type: String, default: '', trim: true },
    supplierType: {
      type: String,
      enum: ['FARMER', 'RAW_MATERIAL', 'PACKAGING', 'GENERAL'],
      default: 'GENERAL',
    },
    defaultMilkRate: { type: Number, default: 45, min: 0 },
    bankDetails: { type: String, default: '' },
    gstNumber: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'suppliers' }
);

supplierSchema.index({ organizationId: 1, plantId: 1, supplierType: 1 });

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);
