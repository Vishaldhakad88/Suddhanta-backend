import mongoose, { Document, Schema } from 'mongoose';

export interface IBusinessSettings extends Document {
  organizationId: mongoose.Types.ObjectId;
  companyName: string;
  tagline: string;
  logoUrl: string;
  address: string;
  phone: string;
  email: string;
  gstNumber: string;
  taxEnabled: boolean;
  defaultTaxRate: number;
  defaultDeliveryCharge: number;
  minOrderAmount: number;
  freeDeliveryThreshold: number;
  upiId: string;
  upiDisplayName: string;
  upiQrNote: string;
  invoicePrefix: string;
  invoiceFooter: string;
  businessOpenTime: string;
  businessCloseTime: string;
  lowStockThresholdDefault: number;
  expiryAlertDays: number;
  createdAt: Date;
  updatedAt: Date;
}

const businessSettingsSchema = new Schema<IBusinessSettings>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, unique: true },
    companyName: { type: String, default: 'SUDDHANTA DAIRY' },
    tagline: { type: String, default: 'Farm Fresh Purity, Every Morning' },
    logoUrl: { type: String, default: '/logo.jpg' },
    address: { type: String, default: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth, Dist - Mandsaur, M.P. - 458880' },
    phone: { type: String, default: '+91 7693945313, 8435324237' },
    email: { type: String, default: 'suddhanta9@gmail.com' },
    gstNumber: { type: String, default: '' },
    taxEnabled: { type: Boolean, default: true },
    defaultTaxRate: { type: Number, default: 0, min: 0, max: 50 },
    defaultDeliveryCharge: { type: Number, default: 20, min: 0 },
    minOrderAmount: { type: Number, default: 100, min: 0 },
    freeDeliveryThreshold: { type: Number, default: 500, min: 0 },
    upiId: { type: String, default: 'suddhantadairy@upi' },
    upiDisplayName: { type: String, default: 'Suddhanta Dairy' },
    upiQrNote: { type: String, default: 'Suddhanta Dairy Order Payment' },
    invoicePrefix: { type: String, default: 'SD' },
    invoiceFooter: { type: String, default: 'Thank you for choosing Suddhanta Dairy. Pure & Fresh Always!' },
    businessOpenTime: { type: String, default: '06:00' },
    businessCloseTime: { type: String, default: '22:00' },
    lowStockThresholdDefault: { type: Number, default: 10, min: 0 },
    expiryAlertDays: { type: Number, default: 3, min: 1 },
  },
  { timestamps: true, collection: 'businessSettings' }
);

export const BusinessSettings = mongoose.model<IBusinessSettings>('BusinessSettings', businessSettingsSchema);
