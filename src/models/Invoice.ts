import mongoose, { Document, Schema } from 'mongoose';

export interface IInvoiceItemSnapshot {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
}

export interface IInvoice extends Document {
  organizationId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  saleId: mongoose.Types.ObjectId | null;
  orderId: mongoose.Types.ObjectId | null;
  customerId: mongoose.Types.ObjectId | null;
  customerSnapshot: {
    name: string;
    phone: string;
    address?: string;
  };
  itemsSnapshot: IInvoiceItemSnapshot[];
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: string;
  status: 'ISSUED' | 'CANCELLED';
  issuedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const invoiceSchema = new Schema<IInvoice>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    invoiceNumber: { type: String, required: true, uppercase: true, trim: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', default: null },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
    customerSnapshot: {
      name: { type: String, default: 'Walk-in Customer' },
      phone: { type: String, default: '' },
      address: { type: String, default: '' },
    },
    itemsSnapshot: { type: Schema.Types.Mixed, default: [] },
    subtotal: { type: Number, required: true },
    taxAmount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    paymentMethod: { type: String, required: true },
    status: { type: String, enum: ['ISSUED', 'CANCELLED'], default: 'ISSUED' },
    issuedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'invoices' }
);

invoiceSchema.index({ organizationId: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ saleId: 1 });
invoiceSchema.index({ orderId: 1 });

export const Invoice = mongoose.model<IInvoice>('Invoice', invoiceSchema);
