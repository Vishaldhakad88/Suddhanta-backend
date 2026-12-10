import mongoose, { Document, Schema } from 'mongoose';

export interface IShop extends Document {
  organizationId: mongoose.Types.ObjectId;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  linkedPlantId: mongoose.Types.ObjectId | null;
  upiId: string;
  deliveryChargeOverride: number | null;
  minOrderAmountOverride: number | null;
  isActive: boolean;
  isDeleted: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const shopSchema = new Schema<IShop>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, default: '', trim: true },
    pincode: { type: String, default: '', trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', lowercase: true, trim: true },
    linkedPlantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    upiId: { type: String, default: '', trim: true },
    deliveryChargeOverride: { type: Number, default: null, min: 0 },
    minOrderAmountOverride: { type: Number, default: null, min: 0 },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'shops' }
);

shopSchema.index({ organizationId: 1, code: 1 }, { unique: true });

export const Shop = mongoose.model<IShop>('Shop', shopSchema);
