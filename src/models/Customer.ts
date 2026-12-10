import mongoose, { Document, Schema } from 'mongoose';

export interface ICustomerShopAccount {
  shopId: mongoose.Types.ObjectId;
  openingBalance: number;
  currentOutstanding: number;
  creditLimit: number;
  dueDate: Date | null;
  lastPaymentDate: Date | null;
}

export interface ICustomer extends Document {
  organizationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId | null;
  createdByShopId: mongoose.Types.ObjectId | null;
  name: string;
  phone: string;
  email: string;
  address: string;
  shopAccounts: ICustomerShopAccount[];
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const customerShopAccountSchema = new Schema<ICustomerShopAccount>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    openingBalance: { type: Number, default: 0 },
    currentOutstanding: { type: Number, default: 0 },
    creditLimit: { type: Number, default: 5000, min: 0 },
    dueDate: { type: Date, default: null },
    lastPaymentDate: { type: Date, default: null },
  },
  { _id: false }
);

const customerSchema = new Schema<ICustomer>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    createdByShopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', lowercase: true, trim: true },
    address: { type: String, default: '', trim: true },
    shopAccounts: { type: [customerShopAccountSchema], default: [] },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'customers' }
);

customerSchema.index({ organizationId: 1, phone: 1 });
customerSchema.index({ organizationId: 1, userId: 1 });
customerSchema.index({ organizationId: 1, 'shopAccounts.shopId': 1 });

export const Customer = mongoose.model<ICustomer>('Customer', customerSchema);
