import { ClientSession } from 'mongoose';
import { AuditLog, Notification } from '../models';
import { emitToAdmins, emitToPlant, emitToShop, emitToUser } from '../sockets/socket';

export interface AuditInput {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: string;
  plantId?: string | null;
  shopId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  ipAddress?: string;
  userAgent?: string;
}

export async function recordAuditLog(input: AuditInput, session?: ClientSession | null): Promise<void> {
  try {
    await AuditLog.create(
      [
        {
          organizationId: input.organizationId,
          actorUserId: input.actorUserId || null,
          actorRole: input.actorRole || 'SYSTEM',
          plantId: input.plantId || null,
          shopId: input.shopId || null,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId || null,
          beforeData: input.beforeData || null,
          afterData: input.afterData || null,
          ipAddress: input.ipAddress || '',
          userAgent: input.userAgent || '',
        },
      ],
      session ? { session } : undefined
    );
  } catch (err) {
    console.error('Audit log recording failed:', err);
  }
}

export interface NotifyInput {
  organizationId: string;
  userId?: string | null;
  targetRole?: string;
  plantId?: string | null;
  shopId?: string | null;
  title: string;
  message: string;
  type?: string;
  referenceType?: string;
  referenceId?: string | null;
}

export async function createNotification(input: NotifyInput): Promise<void> {
  try {
    const doc = await Notification.create({
      organizationId: input.organizationId,
      userId: input.userId || null,
      targetRole: input.targetRole || '',
      plantId: input.plantId || null,
      shopId: input.shopId || null,
      title: input.title,
      message: input.message,
      type: input.type || 'INFO',
      referenceType: input.referenceType || '',
      referenceId: input.referenceId || null,
    });

    if (input.userId) {
      emitToUser(String(input.userId), 'notification:new', doc);
    } else if (input.shopId) {
      emitToShop(String(input.shopId), 'notification:new', doc);
    } else if (input.plantId) {
      emitToPlant(String(input.plantId), 'notification:new', doc);
    } else {
      emitToAdmins(String(input.organizationId), 'notification:new', doc);
    }
  } catch (err) {
    console.error('Notification creation failed:', err);
  }
}
