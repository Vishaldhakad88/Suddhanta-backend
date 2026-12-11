"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordAuditLog = recordAuditLog;
exports.createNotification = createNotification;
const models_1 = require("../models");
const socket_1 = require("../sockets/socket");
async function recordAuditLog(input, session) {
    try {
        await models_1.AuditLog.create([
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
        ], session ? { session } : undefined);
    }
    catch (err) {
        console.error('Audit log recording failed:', err);
    }
}
async function createNotification(input) {
    try {
        const doc = await models_1.Notification.create({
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
            (0, socket_1.emitToUser)(String(input.userId), 'notification:new', doc);
        }
        else if (input.shopId) {
            (0, socket_1.emitToShop)(String(input.shopId), 'notification:new', doc);
        }
        else if (input.plantId) {
            (0, socket_1.emitToPlant)(String(input.plantId), 'notification:new', doc);
        }
        else {
            (0, socket_1.emitToAdmins)(String(input.organizationId), 'notification:new', doc);
        }
    }
    catch (err) {
        console.error('Notification creation failed:', err);
    }
}
