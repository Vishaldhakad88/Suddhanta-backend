"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listMyNotifications = listMyNotifications;
exports.markNotificationRead = markNotificationRead;
exports.markAllNotificationsRead = markAllNotificationsRead;
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
async function listMyNotifications(req, res, next) {
    try {
        const orClauses = [{ userId: req.user.id }];
        if (req.user.shopId)
            orClauses.push({ shopId: req.user.shopId, userId: null });
        if (req.user.plantId)
            orClauses.push({ plantId: req.user.plantId, userId: null });
        if (req.user.role === 'SUPER_ADMIN')
            orClauses.push({ targetRole: 'SUPER_ADMIN' });
        const rows = await models_1.Notification.find({
            organizationId: req.scope.organizationId,
            $or: orClauses,
        })
            .sort({ createdAt: -1 })
            .limit(40)
            .lean();
        const unreadCount = rows.filter((n) => !n.isRead).length;
        return (0, apiResponse_1.sendSuccess)(res, { notifications: rows, unreadCount });
    }
    catch (err) {
        next(err);
    }
}
async function markNotificationRead(req, res, next) {
    try {
        await models_1.Notification.updateOne({ _id: req.params.id, organizationId: req.scope.organizationId }, { $set: { isRead: true, readAt: new Date() } });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Notification marked as read');
    }
    catch (err) {
        next(err);
    }
}
async function markAllNotificationsRead(req, res, next) {
    try {
        const orClauses = [{ userId: req.user.id }];
        if (req.user.shopId)
            orClauses.push({ shopId: req.user.shopId, userId: null });
        if (req.user.plantId)
            orClauses.push({ plantId: req.user.plantId, userId: null });
        if (req.user.role === 'SUPER_ADMIN')
            orClauses.push({ targetRole: 'SUPER_ADMIN' });
        await models_1.Notification.updateMany({ organizationId: req.scope.organizationId, isRead: false, $or: orClauses }, { $set: { isRead: true, readAt: new Date() } });
        return (0, apiResponse_1.sendSuccess)(res, null, 'All notifications marked as read');
    }
    catch (err) {
        next(err);
    }
}
