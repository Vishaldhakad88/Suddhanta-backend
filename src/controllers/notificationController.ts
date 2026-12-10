import { NextFunction, Request, Response } from 'express';
import { Notification } from '../models';
import { sendSuccess } from '../utils/apiResponse';

export async function listMyNotifications(req: Request, res: Response, next: NextFunction) {
  try {
    const orClauses: Record<string, unknown>[] = [{ userId: req.user!.id }];
    if (req.user!.shopId) orClauses.push({ shopId: req.user!.shopId, userId: null });
    if (req.user!.plantId) orClauses.push({ plantId: req.user!.plantId, userId: null });
    if (req.user!.role === 'SUPER_ADMIN') orClauses.push({ targetRole: 'SUPER_ADMIN' });

    const rows = await Notification.find({
      organizationId: req.scope!.organizationId,
      $or: orClauses,
    })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    const unreadCount = rows.filter((n) => !n.isRead).length;
    return sendSuccess(res, { notifications: rows, unreadCount });
  } catch (err) {
    next(err);
  }
}

export async function markNotificationRead(req: Request, res: Response, next: NextFunction) {
  try {
    await Notification.updateOne(
      { _id: req.params.id, organizationId: req.scope!.organizationId },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return sendSuccess(res, null, 'Notification marked as read');
  } catch (err) {
    next(err);
  }
}

export async function markAllNotificationsRead(req: Request, res: Response, next: NextFunction) {
  try {
    const orClauses: Record<string, unknown>[] = [{ userId: req.user!.id }];
    if (req.user!.shopId) orClauses.push({ shopId: req.user!.shopId, userId: null });
    if (req.user!.plantId) orClauses.push({ plantId: req.user!.plantId, userId: null });
    if (req.user!.role === 'SUPER_ADMIN') orClauses.push({ targetRole: 'SUPER_ADMIN' });

    await Notification.updateMany(
      { organizationId: req.scope!.organizationId, isRead: false, $or: orClauses },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return sendSuccess(res, null, 'All notifications marked as read');
  } catch (err) {
    next(err);
  }
}
