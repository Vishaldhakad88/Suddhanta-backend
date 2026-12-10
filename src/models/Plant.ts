import mongoose, { Document, Schema } from 'mongoose';

export interface IPlant extends Document {
  organizationId: mongoose.Types.ObjectId;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  capacityLitresPerDay: number;
  managerName: string;
  isActive: boolean;
  isDeleted: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const plantSchema = new Schema<IPlant>(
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
    capacityLitresPerDay: { type: Number, default: 5000, min: 0 },
    managerName: { type: String, default: '', trim: true },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'plants' }
);

plantSchema.index({ organizationId: 1, code: 1 }, { unique: true });

export const Plant = mongoose.model<IPlant>('Plant', plantSchema);
