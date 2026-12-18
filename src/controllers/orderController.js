"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.confirmCodSchema = exports.cancelOrderSchema = exports.pickupOtpSchema = exports.deliveryStatusSchema = exports.assignDeliverySchema = exports.verifyUpiSchema = exports.upiProofSchema = exports.shopRespondSchema = exports.assignShopSchema = exports.placeOrderSchema = void 0;
exports.createOrder = createOrder;
exports.listMyOrders = listMyOrders;
exports.getOrderDetail = getOrderDetail;
exports.submitUpiProof = submitUpiProof;
exports.listAdminOrders = listAdminOrders;
exports.adminAssignShop = adminAssignShop;
exports.listShopOrders = listShopOrders;
exports.shopRespond = shopRespond;
exports.shopAssignDelivery = shopAssignDelivery;
exports.shopConfirmCod = shopConfirmCod;
exports.shopMarkReadyForPickup = shopMarkReadyForPickup;
exports.shopCompletePickup = shopCompletePickup;
exports.listPaymentVerifications = listPaymentVerifications;
exports.reviewUpiVerification = reviewUpiVerification;
exports.listMyDeliveries = listMyDeliveries;
exports.updateMyDelivery = updateMyDelivery;
exports.cancelOrderHandler = cancelOrderHandler;
const zod_1 = require("zod");
const models_1 = require("../models");
const orderService_1 = require("../services/orderService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const pdfGenerator_1 = require("../utils/pdfGenerator");
exports.placeOrderSchema = zod_1.z.object({
    idempotencyKey: zod_1.z.string().optional(),
    fulfillmentType: zod_1.z.enum(['DELIVERY', 'PICKUP']),
    addressId: zod_1.z.string().optional(),
    deliveryAddress: zod_1.z
        .object({
        fullName: zod_1.z.string().min(2),
        phone: zod_1.z.string().min(8),
        line1: zod_1.z.string().min(3),
        line2: zod_1.z.string().optional(),
        landmark: zod_1.z.string().optional(),
        city: zod_1.z.string().min(2),
        state: zod_1.z.string().min(2),
        pincode: zod_1.z.string().min(4),
    })
        .optional(),
    paymentMethod: zod_1.z.enum(['COD', 'UPI']),
    notes: zod_1.z.string().optional(),
    items: zod_1.z.array(zod_1.z.object({ productId: zod_1.z.string().min(1), quantity: zod_1.z.coerce.number().positive() })).min(1),
});
exports.assignShopSchema = zod_1.z.object({
    shopId: zod_1.z.string().min(1),
});
exports.shopRespondSchema = zod_1.z.object({
    action: zod_1.z.enum(['ACCEPT', 'REJECT']),
    rejectionReason: zod_1.z.string().optional(),
    shopId: zod_1.z.string().optional(),
});
exports.upiProofSchema = zod_1.z.object({
    utrNumber: zod_1.z.string().min(6),
    submittedAmount: zod_1.z.coerce.number().positive().optional(),
    screenshotUrl: zod_1.z.string().optional(),
});
exports.verifyUpiSchema = zod_1.z.object({
    decision: zod_1.z.enum(['VERIFIED', 'REJECTED']),
    reviewNote: zod_1.z.string().optional(),
});
exports.assignDeliverySchema = zod_1.z.object({
    deliveryBoyId: zod_1.z.string().min(1),
    shopId: zod_1.z.string().optional(),
});
exports.confirmCodSchema = zod_1.z.object({
    amountCollected: zod_1.z.coerce.number().positive().optional(),
    shopId: zod_1.z.string().optional(),
});
exports.deliveryStatusSchema = zod_1.z.object({
    status: zod_1.z.enum([
        constants_1.DELIVERY_STATUS.ACCEPTED,
        constants_1.DELIVERY_STATUS.PICKED_UP,
        constants_1.DELIVERY_STATUS.OUT_FOR_DELIVERY,
        constants_1.DELIVERY_STATUS.DELIVERED,
        constants_1.DELIVERY_STATUS.FAILED,
        constants_1.DELIVERY_STATUS.RETURNED,
    ]),
    deliveryOtp: zod_1.z.string().optional(),
    codAmountCollected: zod_1.z.coerce.number().min(0).optional(),
    failureReason: zod_1.z.string().optional(),
    notes: zod_1.z.string().optional(),
});
exports.pickupOtpSchema = zod_1.z.object({
    pickupOtp: zod_1.z.string().min(4),
    shopId: zod_1.z.string().optional(),
});
exports.cancelOrderSchema = zod_1.z.object({
    reason: zod_1.z.string().min(2),
});
// ==================== CUSTOMER ROUTES ====================
async function createOrder(req, res, next) {
    try {
        if (!req.user.customerId) {
            return next(new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
        }
        const result = await (0, orderService_1.placeOnlineOrder)({
            organizationId: req.scope.organizationId,
            userId: req.user.id,
            customerId: req.user.customerId,
            ...req.body,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Order placed successfully', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function listMyOrders(req, res, next) {
    try {
        const orders = await models_1.Order.find({
            organizationId: req.scope.organizationId,
            customerId: req.user.customerId,
        })
            .populate('assignedShopId', 'name code address phone upiId')
            .sort({ createdAt: -1 })
            .lean();
        const orderIds = orders.map((o) => o._id);
        const items = await models_1.OrderItem.find({ orderId: { $in: orderIds } }).lean();
        const enriched = orders.map((o) => ({
            ...o,
            items: items.filter((i) => String(i.orderId) === String(o._id)),
        }));
        return (0, apiResponse_1.sendSuccess)(res, enriched);
    }
    catch (err) {
        next(err);
    }
}
async function getOrderDetail(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
        };
        if (req.user.role === constants_1.ROLES.CUSTOMER) {
            filter.customerId = req.user.customerId;
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.assignedShopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.DELIVERY_BOY) {
            filter.deliveryBoyId = req.user.id;
        }
        const order = await models_1.Order.findOne(filter)
            .populate('assignedShopId', 'name code address phone upiId')
            .populate('customerId', 'name phone email')
            .populate('deliveryBoyId', 'name phone')
            .lean();
        if (!order)
            return next(new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND'));
        if (req.user.role === constants_1.ROLES.DELIVERY_BOY) {
            delete order.deliveryOtp;
            delete order.pickupOtp;
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            delete order.pickupOtp;
        }
        const [items, history, assignments, verifications, settings] = await Promise.all([
            models_1.OrderItem.find({ orderId: order._id }).lean(),
            models_1.OrderStatusHistory.find({ orderId: order._id }).sort({ createdAt: 1 }).lean(),
            models_1.OrderAssignment.find({ orderId: order._id }).populate('shopId', 'name code').sort({ createdAt: -1 }).lean(),
            models_1.PaymentVerification.find({ orderId: order._id }).sort({ createdAt: -1 }).lean(),
            models_1.BusinessSettings.findOne({ organizationId: req.scope.organizationId }).lean(),
        ]);
        let upiDetails = null;
        if (order.paymentMethod === 'UPI') {
            const assignedShop = order.assignedShopId;
            const upiId = assignedShop?.upiId || settings?.upiId || 'suddhantadairy@upi';
            upiDetails = await (0, pdfGenerator_1.generateUpiQrDataUrl)({
                upiId,
                payeeName: settings?.upiDisplayName || 'Suddhanta Dairy',
                amount: order.totalAmount,
                transactionNote: `Order ${order.orderNumber}`,
            });
        }
        return (0, apiResponse_1.sendSuccess)(res, { order, items, history, assignments, verifications, upiDetails });
    }
    catch (err) {
        next(err);
    }
}
async function submitUpiProof(req, res, next) {
    try {
        const result = await (0, orderService_1.submitUpiPaymentProof)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            customerId: req.user.customerId,
            userId: req.user.id,
            ...req.body,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'UPI payment proof submitted for verification', 201);
    }
    catch (err) {
        next(err);
    }
}
// ==================== SUPER ADMIN ROUTES ====================
async function listAdminOrders(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.query.unassigned === 'true') {
            filter.assignedShopId = null;
            filter.orderStatus = { $in: [constants_1.ORDER_STATUS.PLACED, constants_1.ORDER_STATUS.REJECTED] };
        }
        else if (req.query.shopId) {
            filter.assignedShopId = req.query.shopId;
        }
        if (req.query.orderStatus)
            filter.orderStatus = req.query.orderStatus;
        const [orders, total] = await Promise.all([
            models_1.Order.find(filter)
                .populate('customerId', 'name phone')
                .populate('assignedShopId', 'name code')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Order.countDocuments(filter),
        ]);
        const orderIds = orders.map((o) => o._id);
        const [items, assignments] = await Promise.all([
            models_1.OrderItem.find({ orderId: { $in: orderIds } }).lean(),
            models_1.OrderAssignment.find({ orderId: { $in: orderIds } }).populate('shopId', 'name code').sort({ createdAt: -1 }).lean(),
        ]);
        const enriched = orders.map((o) => ({
            ...o,
            items: items.filter((i) => String(i.orderId) === String(o._id)),
            assignmentHistory: assignments.filter((a) => String(a.orderId) === String(o._id)),
        }));
        return (0, apiResponse_1.sendSuccess)(res, enriched, 'Admin orders fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (err) {
        next(err);
    }
}
async function adminAssignShop(req, res, next) {
    try {
        const result = await (0, orderService_1.assignOrderToShop)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId: req.body.shopId,
            adminUserId: req.user.id,
            adminRole: req.user.role,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Order manually assigned to shop');
    }
    catch (err) {
        next(err);
    }
}
// ==================== SHOP ROUTES ====================
async function listShopOrders(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.query.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId required', 400, 'SHOP_REQUIRED'));
        const filter = {
            organizationId: req.scope.organizationId,
            assignedShopId: shopId,
        };
        if (req.query.orderStatus)
            filter.orderStatus = req.query.orderStatus;
        if (req.query.fulfillmentType)
            filter.fulfillmentType = req.query.fulfillmentType;
        const [orders, total] = await Promise.all([
            models_1.Order.find(filter)
                .populate('customerId', 'name phone')
                .populate('deliveryBoyId', 'name phone')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Order.countDocuments(filter),
        ]);
        const orderIds = orders.map((o) => o._id);
        const [items, deliveries] = await Promise.all([
            models_1.OrderItem.find({ orderId: { $in: orderIds } }).lean(),
            models_1.DeliveryAssignment.find({ orderId: { $in: orderIds } }).lean(),
        ]);
        const enriched = orders.map((o) => {
            const safeOrder = { ...o };
            if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
                delete safeOrder.pickupOtp;
            }
            return {
                ...safeOrder,
                items: items.filter((i) => String(i.orderId) === String(o._id)),
                deliveryAssignment: deliveries.find((d) => String(d.orderId) === String(o._id)) || null,
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enriched, 'Shop orders fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (err) {
        next(err);
    }
}
async function shopRespond(req, res, next) {
    try {
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body?.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const order = await (0, orderService_1.shopRespondToOrder)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId,
            userId: req.user.id,
            userRole: req.user.role,
            action: req.body.action,
            rejectionReason: req.body.rejectionReason,
        });
        return (0, apiResponse_1.sendSuccess)(res, order, `Order ${req.body.action.toLowerCase()}ed`);
    }
    catch (err) {
        next(err);
    }
}
async function shopAssignDelivery(req, res, next) {
    try {
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body?.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const result = await (0, orderService_1.assignDeliveryBoyToOrder)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId,
            deliveryBoyId: req.body.deliveryBoyId,
            assignedBy: req.user.id,
            userRole: req.user.role,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Delivery boy assigned');
    }
    catch (err) {
        next(err);
    }
}
async function shopConfirmCod(req, res, next) {
    try {
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body?.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const result = await (0, orderService_1.confirmCodDeliveryCollection)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId,
            staffUserId: req.user.id,
            staffRole: req.user.role,
            amountCollected: req.body.amountCollected,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'COD cash collection confirmed into Cash Gala');
    }
    catch (err) {
        next(err);
    }
}
async function shopMarkReadyForPickup(req, res, next) {
    try {
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body?.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const order = await (0, orderService_1.markOrderReadyForPickup)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId,
            staffUserId: req.user.id,
            staffRole: req.user.role,
        });
        return (0, apiResponse_1.sendSuccess)(res, order, 'Order marked ready for pickup');
    }
    catch (err) {
        next(err);
    }
}
async function shopCompletePickup(req, res, next) {
    try {
        const shopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body?.shopId : req.scope.shopId;
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const order = await (0, orderService_1.completeShopPickupWithOtp)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            shopId,
            staffUserId: req.user.id,
            staffRole: req.user.role,
            pickupOtp: req.body.pickupOtp,
        });
        return (0, apiResponse_1.sendSuccess)(res, order, 'Pickup verified via OTP and order completed');
    }
    catch (err) {
        next(err);
    }
}
// ==================== PAYMENT VERIFICATIONS ====================
async function listPaymentVerifications(req, res, next) {
    try {
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.query.shopId) {
            filter.shopId = req.query.shopId;
        }
        if (req.query.status)
            filter.status = req.query.status;
        const rows = await models_1.PaymentVerification.find(filter)
            .populate('orderId', 'orderNumber totalAmount assignedShopId paymentStatus orderStatus')
            .populate('submittedBy', 'name phone')
            .sort({ createdAt: -1 })
            .lean();
        return (0, apiResponse_1.sendSuccess)(res, rows);
    }
    catch (err) {
        next(err);
    }
}
async function reviewUpiVerification(req, res, next) {
    try {
        const result = await (0, orderService_1.verifyUpiPayment)({
            organizationId: req.scope.organizationId,
            verificationId: String(req.params.id),
            reviewerUserId: req.user.id,
            reviewerRole: req.user.role,
            reviewerShopId: req.scope.shopId,
            decision: req.body.decision,
            reviewNote: req.body.reviewNote,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, `UPI payment ${req.body.decision.toLowerCase()}`);
    }
    catch (err) {
        next(err);
    }
}
// ==================== DELIVERY BOY ROUTES ====================
async function listMyDeliveries(req, res, next) {
    try {
        const filter = {
            organizationId: req.scope.organizationId,
            deliveryBoyId: req.user.id,
        };
        if (req.query.status)
            filter.status = req.query.status;
        const assignments = await models_1.DeliveryAssignment.find(filter)
            .populate({
            path: 'orderId',
            populate: { path: 'customerId', select: 'name phone' },
        })
            .populate('shopId', 'name address phone')
            .sort({ createdAt: -1 })
            .lean();
        const orderIds = assignments.map((a) => a.orderId?._id).filter(Boolean);
        const items = await models_1.OrderItem.find({ orderId: { $in: orderIds } }).lean();
        const enriched = assignments.map((a) => {
            const ord = a.orderId ? { ...a.orderId } : null;
            if (ord) {
                delete ord.deliveryOtp;
                delete ord.pickupOtp;
            }
            return {
                ...a,
                orderId: ord,
                items: ord ? items.filter((i) => String(i.orderId) === String(ord._id)) : [],
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enriched);
    }
    catch (err) {
        next(err);
    }
}
async function updateMyDelivery(req, res, next) {
    try {
        const result = await (0, orderService_1.updateDeliveryProgress)({
            organizationId: req.scope.organizationId,
            assignmentId: String(req.params.assignmentId),
            deliveryBoyId: req.user.id,
            ...req.body,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Delivery status updated');
    }
    catch (err) {
        next(err);
    }
}
async function cancelOrderHandler(req, res, next) {
    try {
        const order = await (0, orderService_1.cancelOrder)({
            organizationId: req.scope.organizationId,
            orderId: String(req.params.id),
            actorUserId: req.user.id,
            actorRole: req.user.role,
            customerId: req.user.customerId,
            shopId: req.scope.shopId,
            reason: req.body.reason,
        });
        return (0, apiResponse_1.sendSuccess)(res, order, 'Order cancelled and any stock reservations released');
    }
    catch (err) {
        next(err);
    }
}
