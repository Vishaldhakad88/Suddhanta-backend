import mongoose, { Document, Schema } from 'mongoose';

export interface IPurchase extends Document {
  organizationId: mongoose.Types.ObjectId;
  locationType: 'PLANT' | 'SHOP';
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  supplierId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  purchaseDate: Date;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: 'CASH' | 'ONLINE' | 'CREDIT';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  status: 'RECEIVED' | 'RETURNED' | 'CANCELLED';
  notes: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseSchema = new Schema<IPurchase>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    invoiceNumber: { type: String, required: true, trim: true },
    purchaseDate: { type: Date, default: Date.now },
    subtotal: { type: Number, required: true, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, enum: ['CASH', 'ONLINE', 'CREDIT'], default: 'CASH' },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'PAID' },
    status: { type: String, enum: ['RECEIVED', 'RETURNED', 'CANCELLED'], default: 'RECEIVED' },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'purchases' }
);

purchaseSchema.index({ organizationId: 1, plantId: 1, shopId: 1, purchaseDate: -1 });
purchaseSchema.index({ organizationId: 1, invoiceNumber: 1 });

export const Purchase = mongoose.model<IPurchase>('Purchase', purchaseSchema);
