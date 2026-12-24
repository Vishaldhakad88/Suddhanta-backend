"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifyEventOrderRecipients = notifyEventOrderRecipients;
exports.runEventOrderRemindersOnce = runEventOrderRemindersOnce;
exports.startEventOrderReminderScheduler = startEventOrderReminderScheduler;

const models_1 = require("../models");
const socket_1 = require("../sockets/socket");
const constants_1 = require("../utils/constants");
const pushService_1 = require("./pushService");

function getIstParts(now = new Date()) {
    const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    const hour = ist.getUTCHours();
    const tomorrow = new Date(ist.getTime() + 24 * 60 * 60 * 1000);
    const ty = tomorrow.getUTCFullYear();
    const tm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
    const td = String(tomorrow.getUTCDate()).padStart(2, '0');
    return {
        todayKey: `${y}-${m}-${d}`,
        tomorrowKey: `${ty}-${tm}-${td}`,
        hour,
    };
}

function summarizeItems(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length)
        return '';
    const preview = list.slice(0, 3).map((i) => `${i.productName} (${i.quantity} ${i.unit || ''})`.trim()).join(', ');
    return list.length > 3 ? `${preview} +${list.length - 3} more` : preview;
}

async function notifyEventOrderRecipients({ order, title, message, type = 'EVENT_ORDER' }) {
    if (!order || !order.organizationId)
        return { notifiedCount: 0 };
    const orClauses = [{ role: constants_1.ROLES.SUPER_ADMIN }];
    if (order.shopId) {
        orClauses.push({
            shopId: order.shopId,
            role: { $in: [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF] },
        });
    }
    else if (order.plantId) {
        orClauses.push({
            plantId: order.plantId,
            role: { $in: [constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF] },
        });
    }
    const recipients = await models_1.User.find({
        organizationId: order.organizationId,
        isActive: true,
        isDeleted: { $ne: true },
        $or: orClauses,
    })
        .select('_id role shopId plantId')
        .lean();

    if (recipients.length) {
        await models_1.Notification.insertMany(recipients.map((u) => ({
            organizationId: order.organizationId,
            userId: u._id,
            targetRole: u.role,
            plantId: order.plantId || null,
            shopId: order.shopId || null,
            title,
            message,
            type,
            referenceType: 'EventOrder',
            referenceId: order._id,
        })));
    }

    const socketPayload = {
        eventOrderId: String(order._id),
        bookingNumber: order.bookingNumber,
        eventDate: order.eventDate,
        eventTime: order.eventTime,
        title,
        message,
    };
    try {
        (0, socket_1.emitToAdmins)(String(order.organizationId), 'notification:new', socketPayload);
        if (order.shopId) {
            (0, socket_1.emitToShop)(String(order.shopId), 'notification:new', socketPayload);
        }
        else if (order.plantId) {
            (0, socket_1.emitToPlant)(String(order.plantId), 'notification:new', socketPayload);
        }
    }
    catch {
        // Socket may not be initialized in standalone test scripts
    }

    const pushUrl = order.shopId ? '/shop/events' : order.plantId ? '/plant/events' : '/admin/events';
    await Promise.allSettled(recipients.map((u) => (0, pushService_1.sendPushToUser)(String(u._id), {
        title,
        body: message,
        url: pushUrl,
    })));

    return { notifiedCount: recipients.length };
}

async function runEventOrderRemindersOnce(now = new Date()) {
    const { todayKey, tomorrowKey, hour } = getIstParts(now);
    let eveningSent = 0;
    let morningSent = 0;

    // Evening before reminder (6:00 PM IST onwards) for TOMORROW's event orders
    if (hour >= 18) {
        const tomorrowOrders = await models_1.EventOrder.find({
            isDeleted: { $ne: true },
            status: { $nin: ['DELIVERED', 'CANCELLED'] },
            eventDate: tomorrowKey,
            lastEveningReminderDate: { $ne: todayKey },
        }).lean();

        for (const order of tomorrowOrders) {
            const itemsText = summarizeItems(order.items);
            const title = `Tomorrow Event Reminder: ${order.bookingNumber}`;
            const message = `${order.customerName} (${order.eventType}) tomorrow at ${order.eventTime || '10:00'}${order.venue ? `, ${order.venue}` : ''}${itemsText ? ` — ${itemsText}` : ''}.`;
            const claimed = await models_1.EventOrder.findOneAndUpdate(
                { _id: order._id, lastEveningReminderDate: { $ne: todayKey } },
                { $set: { lastEveningReminderDate: todayKey } }
            );
            if (claimed) {
                await notifyEventOrderRecipients({ order, title, message, type: 'EVENT_REMINDER' }).catch(() => {});
                eveningSent += 1;
            }
        }
    }

    // Morning reminder (6:00 AM IST to 2:00 PM IST) for TODAY's event orders
    if (hour >= 6 && hour < 14) {
        const todayOrders = await models_1.EventOrder.find({
            isDeleted: { $ne: true },
            status: { $nin: ['DELIVERED', 'CANCELLED'] },
            eventDate: todayKey,
            lastMorningReminderDate: { $ne: todayKey },
        }).lean();

        for (const order of todayOrders) {
            const itemsText = summarizeItems(order.items);
            const title = `Today Event Reminder: ${order.bookingNumber}`;
            const message = `${order.customerName} (${order.eventType}) TODAY at ${order.eventTime || '10:00'}${order.venue ? `, ${order.venue}` : ''}${itemsText ? ` — ${itemsText}` : ''}.`;
            const claimed = await models_1.EventOrder.findOneAndUpdate(
                { _id: order._id, lastMorningReminderDate: { $ne: todayKey } },
                { $set: { lastMorningReminderDate: todayKey } }
            );
            if (claimed) {
                await notifyEventOrderRecipients({ order, title, message, type: 'EVENT_REMINDER' }).catch(() => {});
                morningSent += 1;
            }
        }
    }

    return { todayKey, tomorrowKey, hour, eveningSent, morningSent };
}

let schedulerTimer = null;
function startEventOrderReminderScheduler() {
    if (schedulerTimer)
        return schedulerTimer;
    const runSafely = () => {
        runEventOrderRemindersOnce().catch((err) => {
            console.error('Event order reminder job failed:', err);
        });
    };
    const initial = setTimeout(runSafely, 10000);
    if (initial.unref)
        initial.unref();
    schedulerTimer = setInterval(runSafely, 15 * 60 * 1000);
    if (schedulerTimer.unref)
        schedulerTimer.unref();
    return schedulerTimer;
}
