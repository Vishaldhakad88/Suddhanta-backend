import mongoose, { Document, Schema } from 'mongoose';

export interface IMilkCollection extends Document {
  organizationId: mongoose.Types.ObjectId;
  plantId: mongoose.Types.ObjectId;
  supplierId: mongoose.Types.ObjectId;
  collectionDate: Date;
  shift: 'MORNING' | 'EVENING';
  milkType: 'COW' | 'BUFFALO' | 'MIXED';
  quantityLitres: number;
  fatPercent: number;
  snfPercent: number;
  temperature: number;
  lactometerReading: number;
  qualityStatus: 'ACCEPTED' | 'REJECTED';
  ratePerLitre: number;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: 'CASH' | 'ONLINE' | 'CREDIT';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  notes: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const milkCollectionSchema = new Schema<IMilkCollection>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    collectionDate: { type: Date, default: Date.now },
    shift: { type: String, enum: ['MORNING', 'EVENING'], default: 'MORNING' },
    milkType: { type: String, enum: ['COW', 'BUFFALO', 'MIXED'], default: 'COW' },
    quantityLitres: { type: Number, required: true, min: 0.1 },
    fatPercent: { type: Number, required: true, min: 0, max: 15 },
    snfPercent: { type: Number, required: true, min: 0, max: 15 },
    temperature: { type: Number, default: 4.5 },
    lactometerReading: { type: Number, default: 28 },
    qualityStatus: { type: String, enum: ['ACCEPTED', 'REJECTED'], default: 'ACCEPTED' },
    ratePerLitre: { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, enum: ['CASH', 'ONLINE', 'CREDIT'], default: 'CREDIT' },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'UNPAID' },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'milkCollections' }
);

milkCollectionSchema.index({ organizationId: 1, plantId: 1, collectionDate: -1 });
milkCollectionSchema.index({ supplierId: 1, collectionDate: -1 });

export const MilkCollection = mongoose.model<IMilkCollection>('MilkCollection', milkCollectionSchema);
