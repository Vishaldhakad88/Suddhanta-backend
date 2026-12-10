import mongoose, { Document, Schema } from 'mongoose';
import { GALA_TYPES } from '../utils/constants';

export interface IExpense extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP' | 'HEAD_OFFICE';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  category: string;
  title: string;
  description: string;
  amount: number;
  paymentMethod: 'CASH' | 'UPI' | 'BANK';
  galaType: (typeof GALA_TYPES)[keyof typeof GALA_TYPES];
  expenseDate: Date;
  receiptUrl: string;
  status: 'RECORDED' | 'REVERSED';
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const expenseSchema = new Schema<IExpense>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP', 'HEAD_OFFICE'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    category: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['CASH', 'UPI', 'BANK'], required: true },
    galaType: { type: String, enum: Object.values(GALA_TYPES), required: true },
    expenseDate: { type: Date, default: Date.now },
    receiptUrl: { type: String, default: '' },
    status: { type: String, enum: ['RECORDED', 'REVERSED'], default: 'RECORDED' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'expenses' }
);

expenseSchema.index({ organizationId: 1, plantId: 1, shopId: 1, expenseDate: -1 });

export const Expense = mongoose.model<IExpense>('Expense', expenseSchema);
