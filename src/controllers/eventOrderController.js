"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.eventPaymentSchema = exports.eventStatusSchema = exports.updateEventOrderSchema = exports.createEventOrderSchema = void 0;
exports.listEventOrders = listEventOrders;
exports.createEventOrder = createEventOrder;
exports.updateEventOrder = updateEventOrder;
exports.updateEventOrderStatus = updateEventOrderStatus;
exports.recordEventOrderPayment = recordEventOrderPayment;
exports.deleteEventOrder = deleteEventOrder;

const zod_1 = require("zod");
const models_1 = require("../models");
const eventReminderService_1 = require("../services/eventReminderService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");

const itemSchema = zod_1.z.object({
    productId: zod_1.z.string().nullable().optional(),
    productName: zod_1.z.string().trim().min(1),
    quantity: zod_1.z.coerce.number().positive(),
    unit: zod_1.z.string().trim().optional().default('kg'),
    unitPrice: zod_1.z.coerce.number().min(0),
});

const phoneField = zod_1.z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v.length >= 10 && v.length <= 12, 'Enter a valid 10-digit mobile number');

exports.createEventOrderSchema = zod_1.z.object({
    customerName: zod_1.z.string().trim().min(2),
    customerPhone: phoneField,
    eventType: zod_1.z.enum(['WEDDING', 'PARTY', 'RELIGIOUS', 'CORPORATE', 'OTHER']).optional().default('WEDDING'),
    eventDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Event date must be YYYY-MM-DD'),
    eventTime: zod_1.z.string().trim().optional().default('10:00'),
    venue: zod_1.z.string().trim().optional().default(''),
    items: zod_1.z.array(itemSchema).min(1, 'Add at least one item'),
    advancePaid: zod_1.z.coerce.number().min(0).optional().default(0),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']).optional().default('CASH'),
    notes: zod_1.z.string().trim().optional().default(''),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
});

exports.updateEventOrderSchema = zod_1.z.object({
    customerName: zod_1.z.string().trim().min(2).optional(),
    customerPhone: phoneField.optional(),
    eventType: zod_1.z.enum(['WEDDING', 'PARTY', 'RELIGIOUS', 'CORPORATE', 'OTHER']).optional(),
    eventDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    eventTime: zod_1.z.string().trim().optional(),
    venue: zod_1.z.string().trim().optional(),
    items: zod_1.z.array(itemSchema).min(1).optional(),
    notes: zod_1.z.string().trim().optional(),
});

exports.eventStatusSchema = zod_1.z.object({
    status: zod_1.z.enum(['BOOKED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']),
});

exports.eventPaymentSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']).optional().default('CASH'),
    note: zod_1.z.string().trim().optional().default(''),
});

function getIstTodayKey() {
    const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
}

function buildLocationScopeFilter(req) {
    const filter = { organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        filter.shopId = req.scope.shopId;
    }
    else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        filter.plantId = req.scope.plantId;
    }
    else {
        if (req.query.plantId)
            filter.plantId = req.query.plantId;
        if (req.query.shopId)
            filter.shopId = req.query.shopId;
    }
    return filter;
}

function computeNormalizedItems(rawItems) {
    const items = rawItems.map((it) => {
        const qty = Number(it.quantity || 0);
        const price = Number(it.unitPrice || 0);
        const lineTotal = Number((qty * price).toFixed(2));
        return {
            productId: it.productId || null,
            productName: String(it.productName).trim(),
            quantity: qty,
            unit: String(it.unit || 'kg').trim(),
            unitPrice: price,
            lineTotal,
        };
    });
    const totalAmount = Number(items.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
    return { items, totalAmount };
}

async function listEventOrders(req, res, next) {
    try {
        const baseFilter = buildLocationScopeFilter(req);
        const filter = { ...baseFilter };
        const todayKey = getIstTodayKey();

        if (req.query.status) {
            filter.status = String(req.query.status).toUpperCase();
        }
        if (req.query.eventType) {
            filter.eventType = String(req.query.eventType).toUpperCase();
        }
        const dateQuery = {};
        if (req.query.startDate)
            dateQuery.$gte = String(req.query.startDate).slice(0, 10);
        if (req.query.endDate)
            dateQuery.$lte = String(req.query.endDate).slice(0, 10);
        if (req.query.upcomingOnly === 'true') {
            dateQuery.$gte = dateQuery.$gte && dateQuery.$gte > todayKey ? dateQuery.$gte : todayKey;
            if (!filter.status) {
                filter.status = { $nin: ['DELIVERED', 'CANCELLED'] };
            }
        }
        if (Object.keys(dateQuery).length > 0) {
            filter.eventDate = dateQuery;
        }
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search).trim()), 'i');
            filter.$and = [
                ...(filter.$and || []),
                {
                    $or: [
                        { customerName: rx },
                        { customerPhone: rx },
                        { bookingNumber: rx },
                        { venue: rx },
                        { 'items.productName': rx },
                    ],
                },
            ];
        }

        const [orders, allActive] = await Promise.all([
            models_1.EventOrder.find(filter)
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .sort({ eventDate: 1, eventTime: 1, createdAt: -1 })
                .lean(),
            models_1.EventOrder.find({
                ...baseFilter,
                status: { $ne: 'CANCELLED' },
            })
                .select('eventDate status totalAmount advancePaid pendingBalance')
                .lean(),
        ]);

        let upcomingCount = 0;
        let todayCount = 0;
        let totalPending = 0;
        let totalAdvance = 0;
        for (const o of allActive) {
            if (o.eventDate === todayKey && o.status !== 'DELIVERED')
                todayCount += 1;
            if (o.eventDate >= todayKey && o.status !== 'DELIVERED')
                upcomingCount += 1;
            totalPending += Number(o.pendingBalance || 0);
            totalAdvance += Number(o.advancePaid || 0);
        }

        return (0, apiResponse_1.sendSuccess)(res, orders, 'Event orders fetched', 200, {
            summary: {
                todayKey,
                upcomingCount,
                todayCount,
                totalPending: Number(totalPending.toFixed(2)),
                totalAdvance: Number(totalAdvance.toFixed(2)),
            },
        });
    }
    catch (err) {
        next(err);
    }
}

async function createEventOrder(req, res, next) {
    try {
        const isShopRole = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF;
        const isPlantRole = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF;
        const shopId = isShopRole ? req.scope.shopId : (req.body.shopId || null);
        const plantId = isPlantRole ? req.scope.plantId : (req.body.plantId || null);
        const locationType = shopId ? 'SHOP' : plantId ? 'PLANT' : 'ALL';

        const { items, totalAmount } = computeNormalizedItems(req.body.items);
        const rawAdvance = Number(req.body.advancePaid || 0);
        if (rawAdvance > totalAmount + 0.01) {
            return next(new apiResponse_1.AppError(`Advance paid (₹${rawAdvance.toFixed(2)}) cannot exceed total order amount (₹${totalAmount.toFixed(2)})`, 400, 'INVALID_ADVANCE'));
        }
        const advancePaid = Number(Math.min(totalAmount, rawAdvance).toFixed(2));
        const pendingBalance = Number(Math.max(0, totalAmount - advancePaid).toFixed(2));

        const count = await models_1.EventOrder.countDocuments({ organizationId: req.scope.organizationId });
        const bookingNumber = `EVT-${String(count + 1).padStart(3, '0')}`;

        const payments = advancePaid > 0
            ? [{
                amount: advancePaid,
                paymentMethod: req.body.paymentMethod || 'CASH',
                note: 'Initial booking advance',
                paidAt: new Date(),
                recordedBy: req.user.id,
            }]
            : [];

        const created = await models_1.EventOrder.create({
            organizationId: req.scope.organizationId,
            locationType,
            plantId,
            shopId,
            bookingNumber,
            customerName: req.body.customerName,
            customerPhone: (0, apiResponse_1.normalizePhone)(req.body.customerPhone).slice(-10) || req.body.customerPhone,
            eventType: req.body.eventType || 'WEDDING',
            eventDate: req.body.eventDate,
            eventTime: req.body.eventTime || '10:00',
            venue: req.body.venue || '',
            items,
            totalAmount,
            advancePaid,
            pendingBalance,
            payments,
            status: 'BOOKED',
            notes: req.body.notes || '',
            createdBy: req.user.id,
        });

        // Notify only the location's Admin & Staff (plus Super Admin)
        (0, eventReminderService_1.notifyEventOrderRecipients)({
            order: created,
            title: `New Event Order: ${bookingNumber}`,
            message: `${created.customerName} (${created.eventType}) on ${created.eventDate} at ${created.eventTime} — Total ₹${totalAmount.toFixed(2)}.`,
            type: 'EVENT_ORDER',
        }).catch((err) => console.error('Event order notification failed:', err));

        return (0, apiResponse_1.sendSuccess)(res, created, `Event order ${bookingNumber} booked`, 201);
    }
    catch (err) {
        next(err);
    }
}

async function updateEventOrder(req, res, next) {
    try {
        const filter = { _id: req.params.id, ...buildLocationScopeFilter(req) };
        const order = await models_1.EventOrder.findOne(filter);
        if (!order) {
            return next(new apiResponse_1.AppError('Event order not found', 404, 'EVENT_ORDER_NOT_FOUND'));
        }
        if (req.body.customerName !== undefined)
            order.customerName = req.body.customerName;
        if (req.body.customerPhone !== undefined)
            order.customerPhone = (0, apiResponse_1.normalizePhone)(req.body.customerPhone).slice(-10) || req.body.customerPhone;
        if (req.body.eventType !== undefined)
            order.eventType = req.body.eventType;
        if (req.body.eventDate !== undefined)
            order.eventDate = req.body.eventDate;
        if (req.body.eventTime !== undefined)
            order.eventTime = req.body.eventTime;
        if (req.body.venue !== undefined)
            order.venue = req.body.venue;
        if (req.body.notes !== undefined)
            order.notes = req.body.notes;
        if (Array.isArray(req.body.items) && req.body.items.length > 0) {
            const { items, totalAmount } = computeNormalizedItems(req.body.items);
            order.items = items;
            order.totalAmount = totalAmount;
            order.pendingBalance = Number(Math.max(0, totalAmount - Number(order.advancePaid || 0)).toFixed(2));
        }
        await order.save();
        return (0, apiResponse_1.sendSuccess)(res, order, 'Event order updated');
    }
    catch (err) {
        next(err);
    }
}

async function updateEventOrderStatus(req, res, next) {
    try {
        const filter = { _id: req.params.id, ...buildLocationScopeFilter(req) };
        const order = await models_1.EventOrder.findOneAndUpdate(
            filter,
            { $set: { status: req.body.status } },
            { new: true }
        );
        if (!order) {
            return next(new apiResponse_1.AppError('Event order not found', 404, 'EVENT_ORDER_NOT_FOUND'));
        }
        return (0, apiResponse_1.sendSuccess)(res, order, `Status updated to ${req.body.status}`);
    }
    catch (err) {
        next(err);
    }
}

async function recordEventOrderPayment(req, res, next) {
    try {
        const filter = { _id: req.params.id, ...buildLocationScopeFilter(req) };
        const order = await models_1.EventOrder.findOne(filter);
        if (!order) {
            return next(new apiResponse_1.AppError('Event order not found', 404, 'EVENT_ORDER_NOT_FOUND'));
        }
        if (order.status === 'CANCELLED') {
            return next(new apiResponse_1.AppError('Cannot record payment for a cancelled event order', 400, 'ORDER_CANCELLED'));
        }
        const amount = Number(Number(req.body.amount || 0).toFixed(2));
        const currentPending = Number(Math.max(0, order.totalAmount - order.advancePaid).toFixed(2));
        if (amount > currentPending + 0.01) {
            return next(new apiResponse_1.AppError(`Amount (₹${amount.toFixed(2)}) exceeds pending balance (₹${currentPending.toFixed(2)})`, 400, 'EXCEEDS_PENDING'));
        }
        const applied = Number(Math.min(amount, currentPending).toFixed(2));
        order.payments.push({
            amount: applied,
            paymentMethod: req.body.paymentMethod || 'CASH',
            note: req.body.note || 'Event balance payment',
            paidAt: new Date(),
            recordedBy: req.user.id,
        });
        order.advancePaid = Number((Number(order.advancePaid || 0) + applied).toFixed(2));
        order.pendingBalance = Number(Math.max(0, order.totalAmount - order.advancePaid).toFixed(2));
        await order.save();
        return (0, apiResponse_1.sendSuccess)(res, order, `Payment of ₹${applied.toFixed(2)} recorded`);
    }
    catch (err) {
        next(err);
    }
}

async function deleteEventOrder(req, res, next) {
    try {
        const filter = { _id: req.params.id, ...buildLocationScopeFilter(req) };
        const order = await models_1.EventOrder.findOneAndUpdate(filter, { $set: { isDeleted: true } }, { new: true });
        if (!order) {
            return next(new apiResponse_1.AppError('Event order not found', 404, 'EVENT_ORDER_NOT_FOUND'));
        }
        return (0, apiResponse_1.sendSuccess)(res, { _id: order._id }, 'Event order deleted');
    }
    catch (err) {
        next(err);
    }
}
