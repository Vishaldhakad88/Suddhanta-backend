"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listMyNotifications = listMyNotifications;
exports.markNotificationRead = markNotificationRead;
exports.markAllNotificationsRead = markAllNotificationsRead;
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
function buildNotificationScopeFilter(user, organizationId) {
    const orClauses = [{ userId: user.id }];
    if (user.shopId && [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF].includes(user.role))
        orClauses.push({ shopId: user.shopId, userId: null });
    if (user.plantId && [constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF].includes(user.role))
        orClauses.push({ plantId: user.plantId, userId: null });
    if (user.role === constants_1.ROLES.SUPER_ADMIN)
        orClauses.push({ targetRole: 'SUPER_ADMIN' });
    return {
        organizationId,
        $or: orClauses,
    };
}
async function listMyNotifications(req, res, next) {
    try {
        const filter = buildNotificationScopeFilter(req.user, req.scope.organizationId);
        const [rows, unreadCount] = await Promise.all([
            models_1.Notification.find(filter).sort({ createdAt: -1 }).limit(40).lean(),
            models_1.Notification.countDocuments({ ...filter, isRead: false }),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, { notifications: rows, unreadCount });
    }
    catch (err) {
        next(err);
    }
}
async function markNotificationRead(req, res, next) {
    try {
        const result = await models_1.Notification.updateOne({ _id: req.params.id, ...buildNotificationScopeFilter(req.user, req.scope.organizationId) }, { $set: { isRead: true, readAt: new Date() } });
        if (!result.matchedCount) {
            return next(new apiResponse_1.AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND'));
        }
        return (0, apiResponse_1.sendSuccess)(res, null, 'Notification marked as read');
    }
    catch (err) {
        next(err);
    }
}
async function markAllNotificationsRead(req, res, next) {
    try {
        await models_1.Notification.updateMany({ ...buildNotificationScopeFilter(req.user, req.scope.organizationId), isRead: false }, { $set: { isRead: true, readAt: new Date() } });
        return (0, apiResponse_1.sendSuccess)(res, null, 'All notifications marked as read');
    }
    catch (err) {
        next(err);
    }
}
