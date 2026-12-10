import mongoose, { Document, Schema } from 'mongoose';
import { GALA_TYPES } from '../utils/constants';

export interface IGalaAccount extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  accountType: (typeof GALA_TYPES)[keyof typeof GALA_TYPES];
  openingBalance: number;
  currentBalance: number;
  lastClosedAt: Date | null;
  lastClosedBalance: number;
  updatedBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const galaAccountSchema = new Schema<IGalaAccount>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    accountType: { type: String, enum: Object.values(GALA_TYPES), required: true },
    openingBalance: { type: Number, default: 0 },
    currentBalance: { type: Number, default: 0 },
    lastClosedAt: { type: Date, default: null },
    lastClosedBalance: { type: Number, default: 0 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'galaAccounts' }
);

galaAccountSchema.index(
  { organizationId: 1, locationType: 1, plantId: 1, shopId: 1, accountType: 1 },
  { unique: true }
);

export const GalaAccount = mongoose.model<IGalaAccount>('GalaAccount', galaAccountSchema);
