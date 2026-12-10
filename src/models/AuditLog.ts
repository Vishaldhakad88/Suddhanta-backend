import mongoose, { Document, Schema } from 'mongoose';

export interface IAuditLog extends Document {
  organizationId: mongoose.Types.ObjectId;
  actorUserId: mongoose.Types.ObjectId | null;
  actorRole: string;
  plantId: mongoose.Types.ObjectId | null;
  shopId: mongoose.Types.ObjectId | null;
  action: string;
  entityType: string;
  entityId: mongoose.Types.ObjectId | null;
  beforeData: unknown;
  afterData: unknown;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
  updatedAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: 'SYSTEM' },
    plantId: { type: Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, default: null },
    beforeData: { type: Schema.Types.Mixed, default: null },
    afterData: { type: Schema.Types.Mixed, default: null },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true, collection: 'auditLogs' }
);

auditLogSchema.index({ organizationId: 1, createdAt: -1 });
auditLogSchema.index({ actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
