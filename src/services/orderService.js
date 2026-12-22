"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.placeOnlineOrder = placeOnlineOrder;
exports.assignOrderToShop = assignOrderToShop;
exports.shopRespondToOrder = shopRespondToOrder;
exports.submitUpiPaymentProof = submitUpiPaymentProof;
exports.verifyUpiPayment = verifyUpiPayment;
exports.assignDeliveryBoyToOrder = assignDeliveryBoyToOrder;
exports.updateDeliveryProgress = updateDeliveryProgress;
exports.confirmCodDeliveryCollection = confirmCodDeliveryCollection;
exports.markOrderReadyForPickup = markOrderReadyForPickup;
exports.completeShopPickupWithOtp = completeShopPickupWithOtp;
exports.cancelOrder = cancelOrder;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const socket_1 = require("../sockets/socket");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const jwt_1 = require("../utils/jwt");
const pdfGenerator_1 = require("../utils/pdfGenerator");
const transaction_1 = require("../utils/transaction");
const auditService_1 = require("./auditService");
const galaService_1 = require("./galaService");
const inventoryService_1 = require("./inventoryService");
const invoiceNumberService_1 = require("./invoiceNumberService");
function resolveOrderOwner(order) {
    if (order?.assignedPlantId) {
        return {
            locationType: 'PLANT',
            plantId: String(order.assignedPlantId._id || order.assignedPlantId),
            shopId: null,
        };
    }
    if (order?.assignedShopId) {
        return {
            locationType: 'SHOP',
            plantId: null,
            shopId: String(order.assignedShopId._id || order.assignedShopId),
        };
    }
    return null;
}
function buildOwnerOrderFilter(params) {
    if (params.locationType === 'PLANT' || params.plantId) {
        return {
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedPlantId: params.plantId,
        };
    }
    return {
        _id: params.orderId,
        organizationId: params.organizationId,
        assignedShopId: params.shopId,
    };
}
async function broadcastOrderEvent(organizationId, event, payload) {
    const [activeShops, activePlants] = await Promise.all([
        models_1.Shop.find({ organizationId, isActive: true, isDeleted: false }).select('_id').lean(),
        models_1.Plant.find({ organizationId, isActive: true, isDeleted: false }).select('_id').lean(),
    ]);
    (0, socket_1.emitToAdmins)(organizationId, event, payload);
    for (const s of activeShops)
        (0, socket_1.emitToShop)(String(s._id), event, payload);
    for (const p of activePlants)
        (0, socket_1.emitToPlant)(String(p._id), event, payload);
}
async function placeOnlineOrder(params) {
    if (!params.items.length) {
        throw new apiResponse_1.AppError('Cart is empty', 400, 'EMPTY_CART');
    }
    return (0, transaction_1.runInTransaction)(async (session) => {
        if (params.idempotencyKey) {
            const existing = await models_1.Order.findOne({
                organizationId: params.organizationId,
                customerId: params.customerId,
                idempotencyKey: params.idempotencyKey,
            }).session(session || null);
            if (existing) {
                const items = await models_1.OrderItem.find({ orderId: existing._id }).session(session || null);
                return { order: existing, items, duplicatePrevented: true };
            }
        }
        const customer = await models_1.Customer.findOne({
            _id: params.customerId,
            organizationId: params.organizationId,
        }).session(session || null);
        if (!customer) {
            throw new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND');
        }
        let addressSnapshot = params.deliveryAddress || null;
        if (params.fulfillmentType === 'DELIVERY') {
            if (params.addressId) {
                const addr = await models_1.CustomerAddress.findOne({
                    _id: params.addressId,
                    customerId: customer._id,
                }).session(session || null);
                if (!addr) {
                    throw new apiResponse_1.AppError('Delivery address not found', 404, 'ADDRESS_NOT_FOUND');
                }
                addressSnapshot = {
                    fullName: addr.fullName,
                    phone: addr.phone,
                    line1: addr.line1,
                    line2: addr.line2,
                    landmark: addr.landmark,
                    city: addr.city,
                    state: addr.state,
                    pincode: addr.pincode,
                };
            }
            if (!addressSnapshot || !addressSnapshot.line1) {
                throw new apiResponse_1.AppError('Delivery address is required for home delivery', 400, 'ADDRESS_REQUIRED');
            }
        }
        const settings = await models_1.BusinessSettings.findOne({ organizationId: params.organizationId }).session(session || null);
        const taxEnabled = settings?.taxEnabled ?? true;
        let subtotal = 0;
        let taxAmount = 0;
        const itemRows = [];
        for (const line of params.items) {
            const product = await models_1.Product.findOne({
                _id: line.productId,
                organizationId: params.organizationId,
                isActive: true,
                isDeleted: false,
            }).session(session || null);
            if (!product) {
                throw new apiResponse_1.AppError(`Product unavailable: ${line.productId}`, 404, 'PRODUCT_NOT_FOUND');
            }
            const lineSubtotal = Number((product.defaultSellingPrice * line.quantity).toFixed(2));
            const rate = taxEnabled ? product.taxRate || 0 : 0;
            const lineTax = Number(((lineSubtotal * rate) / 100).toFixed(2));
            const lineTotal = Number((lineSubtotal + lineTax).toFixed(2));
            subtotal += lineSubtotal;
            taxAmount += lineTax;
            itemRows.push({
                organizationId: params.organizationId,
                productId: product._id,
                productName: product.name,
                unit: product.unit,
                quantity: line.quantity,
                unitPrice: product.defaultSellingPrice,
                taxRate: rate,
                taxAmount: lineTax,
                totalAmount: lineTotal,
            });
        }
        const minOrderAmount = settings?.minOrderAmount ?? 0;
        if (subtotal < minOrderAmount) {
            throw new apiResponse_1.AppError(`Minimum order amount is ₹${minOrderAmount}`, 400, 'MIN_ORDER_NOT_MET');
        }
        let deliveryCharge = 0;
        if (params.fulfillmentType === 'DELIVERY') {
            const freeThreshold = settings?.freeDeliveryThreshold ?? 500;
            deliveryCharge = subtotal >= freeThreshold ? 0 : settings?.defaultDeliveryCharge ?? 20;
        }
        const totalAmount = Number((subtotal + taxAmount + deliveryCharge).toFixed(2));
        const orderNumber = `ORD-${Date.now().toString().slice(-7)}${Math.floor(10 + Math.random() * 89)}`;
        // IMPORTANT BUSINESS RULE: assignedShopId MUST remain null so it goes to Admin Unassigned Queue
        const [order] = await models_1.Order.create([
            {
                organizationId: params.organizationId,
                orderNumber,
                idempotencyKey: params.idempotencyKey,
                customerId: customer._id,
                customerUserId: params.userId,
                assignedShopId: null,
                fulfillmentType: params.fulfillmentType,
                deliveryAddressSnapshot: addressSnapshot,
                subtotal: Number(subtotal.toFixed(2)),
                deliveryCharge,
                discountAmount: 0,
                taxAmount: Number(taxAmount.toFixed(2)),
                totalAmount,
                paymentMethod: params.paymentMethod,
                paymentStatus: params.paymentMethod === 'UPI' ? constants_1.ORDER_PAYMENT_STATUS.PENDING : constants_1.ORDER_PAYMENT_STATUS.UNPAID,
                orderStatus: constants_1.ORDER_STATUS.PLACED,
                notes: params.notes || '',
            },
        ], session ? { session } : undefined);
        const savedItems = await models_1.OrderItem.insertMany(itemRows.map((row) => ({ ...row, orderId: order._id })), { session: session || undefined });
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: '',
                toStatus: constants_1.ORDER_STATUS.PLACED,
                changedBy: params.userId,
                role: constants_1.ROLES.CUSTOMER,
                note: 'Order placed online — visible to Admin, Plants & Shops for acceptance',
            },
        ], session ? { session } : undefined);
        let upiDetails = null;
        if (params.paymentMethod === 'UPI') {
            const upiId = settings?.upiId || 'suddhantadairy@upi';
            const payeeName = settings?.upiDisplayName || 'Suddhanta Dairy';
            upiDetails = await (0, pdfGenerator_1.generateUpiQrDataUrl)({
                upiId,
                payeeName,
                amount: totalAmount,
                transactionNote: `Order ${orderNumber}`,
            });
        }
        await broadcastOrderEvent(params.organizationId, 'order:new_unassigned', {
            orderId: order._id,
            orderNumber,
            totalAmount,
            fulfillmentType: params.fulfillmentType,
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            targetRole: constants_1.ROLES.SUPER_ADMIN,
            title: 'New Online Order Placed',
            message: `Order ${orderNumber} (₹${totalAmount}) received and sent to Plants & Shops.`,
            type: 'ORDER',
            referenceType: 'ORDER',
            referenceId: String(order._id),
        });
        const [activeShopsForNotif, activePlantsForNotif] = await Promise.all([
            models_1.Shop.find({ organizationId: params.organizationId, isActive: true, isDeleted: false }).select('_id').lean(),
            models_1.Plant.find({ organizationId: params.organizationId, isActive: true, isDeleted: false }).select('_id').lean(),
        ]);
        await Promise.all([
            ...activeShopsForNotif.map((s) => (0, auditService_1.createNotification)({
                organizationId: params.organizationId,
                shopId: String(s._id),
                title: 'New Online Order Available',
                message: `New order ${orderNumber} (₹${totalAmount}) received — accept now to fulfill!`,
                type: 'ORDER',
                referenceType: 'ORDER',
                referenceId: String(order._id),
            })),
            ...activePlantsForNotif.map((p) => (0, auditService_1.createNotification)({
                organizationId: params.organizationId,
                plantId: String(p._id),
                title: 'New Online Order Available',
                message: `New order ${orderNumber} (₹${totalAmount}) received — accept now to fulfill!`,
                type: 'ORDER',
                referenceType: 'ORDER',
                referenceId: String(order._id),
            })),
        ]);
        return { order, items: savedItems, upiDetails, duplicatePrevented: false };
    });
}
async function assignOrderToShop(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
        if (order.orderStatus !== constants_1.ORDER_STATUS.PLACED &&
            order.orderStatus !== constants_1.ORDER_STATUS.REJECTED &&
            order.orderStatus !== constants_1.ORDER_STATUS.ASSIGNED) {
            throw new apiResponse_1.AppError(`Cannot assign order in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
        }
        const assignType = params.locationType === 'PLANT' || params.plantId ? 'PLANT' : 'SHOP';
        const targetLocId = assignType === 'PLANT' ? params.plantId : params.shopId;
        if (!targetLocId)
            throw new apiResponse_1.AppError('Shop or Plant selection is required', 400, 'LOCATION_REQUIRED');
        const currentOwner = resolveOrderOwner(order);
        if (currentOwner &&
            ((currentOwner.locationType === 'SHOP' ? currentOwner.shopId : currentOwner.plantId) !== String(targetLocId) ||
                currentOwner.locationType !== assignType) &&
            [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
            throw new apiResponse_1.AppError('Cannot reassign an order whose payment is already verified/paid at another location', 400, 'PAYMENT_ALREADY_SETTLED');
        }
        const targetDoc = assignType === 'PLANT'
            ? await models_1.Plant.findOne({ _id: targetLocId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null)
            : await models_1.Shop.findOne({ _id: targetLocId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null);
        if (!targetDoc)
            throw new apiResponse_1.AppError(`Selected ${assignType.toLowerCase()} not found or inactive`, 404, 'LOCATION_NOT_FOUND');
        await models_1.OrderAssignment.updateMany({ orderId: order._id, status: 'PENDING_ACCEPTANCE' }, { $set: { status: 'REASSIGNED' } }, session ? { session } : undefined);
        const prevStatus = order.orderStatus;
        order.assignedLocationType = assignType;
        order.assignedShopId = assignType === 'SHOP' ? targetDoc._id : null;
        order.assignedPlantId = assignType === 'PLANT' ? targetDoc._id : null;
        order.orderStatus = constants_1.ORDER_STATUS.ASSIGNED;
        await order.save(session ? { session } : undefined);
        await models_1.PaymentVerification.updateMany({ orderId: order._id }, { $set: { locationType: assignType, shopId: assignType === 'SHOP' ? targetDoc._id : null, plantId: assignType === 'PLANT' ? targetDoc._id : null } }, session ? { session } : undefined);
        const [assignment] = await models_1.OrderAssignment.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                locationType: assignType,
                shopId: assignType === 'SHOP' ? targetDoc._id : null,
                plantId: assignType === 'PLANT' ? targetDoc._id : null,
                assignedBy: params.adminUserId,
                assignedAt: new Date(),
                status: 'PENDING_ACCEPTANCE',
            },
        ], session ? { session } : undefined);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: prevStatus,
                toStatus: constants_1.ORDER_STATUS.ASSIGNED,
                changedBy: params.adminUserId,
                role: params.adminRole,
                note: `Manually assigned to ${assignType === 'PLANT' ? 'Plant' : 'Shop'} ${targetDoc.name}`,
            },
        ], session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.adminUserId,
            actorRole: params.adminRole,
            shopId: assignType === 'SHOP' ? String(targetDoc._id) : null,
            plantId: assignType === 'PLANT' ? String(targetDoc._id) : null,
            action: 'ASSIGN_ONLINE_ORDER',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { orderNumber: order.orderNumber, locationType: assignType, locationName: targetDoc.name },
        }, session);
        if (assignType === 'SHOP') {
            (0, socket_1.emitToShop)(String(targetDoc._id), 'order:assigned', { orderId: order._id, orderNumber: order.orderNumber, totalAmount: order.totalAmount });
            await (0, auditService_1.createNotification)({
                organizationId: params.organizationId,
                shopId: String(targetDoc._id),
                title: 'New Order Assigned',
                message: `Order ${order.orderNumber} assigned to your shop. Please accept or reject.`,
                type: 'ORDER',
                referenceType: 'ORDER',
                referenceId: String(order._id),
            });
        }
        else {
            (0, socket_1.emitToPlant)(String(targetDoc._id), 'order:assigned', { orderId: order._id, orderNumber: order.orderNumber, totalAmount: order.totalAmount });
            await (0, auditService_1.createNotification)({
                organizationId: params.organizationId,
                plantId: String(targetDoc._id),
                title: 'New Order Assigned',
                message: `Order ${order.orderNumber} assigned to your plant. Please accept or reject.`,
                type: 'ORDER',
                referenceType: 'ORDER',
                referenceId: String(order._id),
            });
        }
        return { order, assignment };
    });
}
async function shopRespondToOrder(params) {
    const locType = params.locationType === 'PLANT' || params.plantId ? 'PLANT' : 'SHOP';
    const locId = locType === 'PLANT' ? params.plantId : params.shopId;
    if (!locId) {
        throw new apiResponse_1.AppError(`${locType} ID is required`, 400, 'LOCATION_REQUIRED');
    }
    return (0, transaction_1.runInTransaction)(async (session) => {
        if (params.action === 'ACCEPT') {
            const locDoc = locType === 'PLANT'
                ? await models_1.Plant.findOne({ _id: locId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null).lean()
                : await models_1.Shop.findOne({ _id: locId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null).lean();
            if (!locDoc) {
                throw new apiResponse_1.AppError(`Active ${locType.toLowerCase()} not found`, 404, 'LOCATION_NOT_FOUND');
            }
            const assignedMatch = locType === 'PLANT'
                ? { orderStatus: constants_1.ORDER_STATUS.ASSIGNED, assignedPlantId: locId }
                : { orderStatus: constants_1.ORDER_STATUS.ASSIGNED, assignedShopId: locId };
            const claimedOrder = await models_1.Order.findOneAndUpdate({
                _id: params.orderId,
                organizationId: params.organizationId,
                $or: [
                    { orderStatus: { $in: [constants_1.ORDER_STATUS.PLACED, constants_1.ORDER_STATUS.REJECTED] }, assignedShopId: null, assignedPlantId: null },
                    assignedMatch,
                ],
            }, {
                $set: {
                    orderStatus: constants_1.ORDER_STATUS.ACCEPTED,
                    assignedLocationType: locType,
                    assignedShopId: locType === 'SHOP' ? locDoc._id : null,
                    assignedPlantId: locType === 'PLANT' ? locDoc._id : null,
                    acceptedBy: new mongoose_1.default.Types.ObjectId(params.userId),
                    acceptedAt: new Date(),
                    ...(locType === 'SHOP' ? {} : {}),
                },
            }, { new: true, session: session || undefined });
            if (!claimedOrder) {
                const existing = await models_1.Order.findOne({ _id: params.orderId, organizationId: params.organizationId })
                    .populate('assignedShopId', 'name')
                    .populate('assignedPlantId', 'name')
                    .session(session || null)
                    .lean();
                if (!existing) {
                    throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
                }
                const holderName = existing.assignedPlantId?.name || existing.assignedShopId?.name;
                if (holderName) {
                    throw new apiResponse_1.AppError(`This order has already been accepted/claimed by ${holderName}!`, 409, 'ORDER_ALREADY_CLAIMED');
                }
                throw new apiResponse_1.AppError(`Order cannot be accepted in status ${existing.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
            }
            const items = await models_1.OrderItem.find({ orderId: claimedOrder._id }).session(session || null);
            for (const item of items) {
                await (0, inventoryService_1.reserveStockFEFO)({
                    organizationId: params.organizationId,
                    locationType: locType,
                    shopId: locType === 'SHOP' ? String(locDoc._id) : null,
                    plantId: locType === 'PLANT' ? String(locDoc._id) : null,
                    orderId: String(claimedOrder._id),
                    productId: String(item.productId),
                    quantity: item.quantity,
                    createdBy: params.userId,
                }, session);
            }
            const assignment = await models_1.OrderAssignment.findOne({
                orderId: claimedOrder._id,
                ...(locType === 'PLANT' ? { plantId: locDoc._id } : { shopId: locDoc._id }),
                status: 'PENDING_ACCEPTANCE',
            }).session(session || null);
            if (assignment) {
                assignment.status = 'ACCEPTED';
                assignment.respondedBy = new mongoose_1.default.Types.ObjectId(params.userId);
                assignment.respondedAt = new Date();
                await assignment.save(session ? { session } : undefined);
            }
            else {
                await models_1.OrderAssignment.create([
                    {
                        organizationId: params.organizationId,
                        orderId: claimedOrder._id,
                        locationType: locType,
                        shopId: locType === 'SHOP' ? locDoc._id : null,
                        plantId: locType === 'PLANT' ? locDoc._id : null,
                        assignedBy: new mongoose_1.default.Types.ObjectId(params.userId),
                        assignedAt: new Date(),
                        status: 'ACCEPTED',
                        respondedBy: new mongoose_1.default.Types.ObjectId(params.userId),
                        respondedAt: new Date(),
                    },
                ], session ? { session } : undefined);
            }
            await models_1.PaymentVerification.updateMany({ orderId: claimedOrder._id }, { $set: { locationType: locType, shopId: locType === 'SHOP' ? locDoc._id : null, plantId: locType === 'PLANT' ? locDoc._id : null } }, session ? { session } : undefined);
            if (claimedOrder.fulfillmentType === 'PICKUP') {
                claimedOrder.pickupOtp = (0, jwt_1.generateOtp)(6);
            }
            else {
                claimedOrder.deliveryOtp = (0, jwt_1.generateOtp)(6);
            }
            await claimedOrder.save(session ? { session } : undefined);
            await models_1.OrderStatusHistory.create([
                {
                    organizationId: params.organizationId,
                    orderId: claimedOrder._id,
                    fromStatus: constants_1.ORDER_STATUS.PLACED,
                    toStatus: constants_1.ORDER_STATUS.ACCEPTED,
                    changedBy: params.userId,
                    role: params.userRole,
                    note: `Accepted by ${locType === 'PLANT' ? 'Plant' : 'Shop'} ${locDoc.name} and stock reserved`,
                },
            ], session ? { session } : undefined);
            await broadcastOrderEvent(params.organizationId, 'order:claimed', {
                orderId: claimedOrder._id,
                orderNumber: claimedOrder.orderNumber,
                locationType: locType,
                locationName: locDoc.name,
            });
            if (claimedOrder.customerUserId) {
                (0, socket_1.emitToUser)(String(claimedOrder.customerUserId), 'order:status_updated', {
                    orderId: claimedOrder._id,
                    orderStatus: claimedOrder.orderStatus,
                });
            }
            return claimedOrder;
        }
        // REJECT: only valid for an order currently ASSIGNED to this specific location
        const order = await models_1.Order.findOne(buildOwnerOrderFilter({
            orderId: params.orderId,
            organizationId: params.organizationId,
            locationType: locType,
            shopId: locType === 'SHOP' ? locId : null,
            plantId: locType === 'PLANT' ? locId : null,
        })).session(session || null);
        if (!order) {
            throw new apiResponse_1.AppError('Order not found for your location', 404, 'ORDER_NOT_FOUND');
        }
        if (order.orderStatus !== constants_1.ORDER_STATUS.ASSIGNED) {
            throw new apiResponse_1.AppError(`Order cannot be rejected in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
        }
        if ([constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
            throw new apiResponse_1.AppError('Cannot reject order after online/UPI payment is already verified for your location. Please cancel the order instead.', 400, 'PAYMENT_ALREADY_VERIFIED');
        }
        if (!params.rejectionReason?.trim()) {
            throw new apiResponse_1.AppError('Rejection reason is required', 400, 'REJECTION_REASON_REQUIRED');
        }
        const assignment = await models_1.OrderAssignment.findOne({
            orderId: order._id,
            ...(locType === 'PLANT' ? { plantId: locId } : { shopId: locId }),
            status: 'PENDING_ACCEPTANCE',
        }).session(session || null);
        if (assignment) {
            assignment.status = 'REJECTED';
            assignment.respondedBy = new mongoose_1.default.Types.ObjectId(params.userId);
            assignment.respondedAt = new Date();
            assignment.rejectionReason = params.rejectionReason.trim();
            await assignment.save(session ? { session } : undefined);
        }
        order.assignedLocationType = null;
        order.assignedShopId = null;
        order.assignedPlantId = null;
        order.orderStatus = constants_1.ORDER_STATUS.PLACED;
        await order.save(session ? { session } : undefined);
        await models_1.PaymentVerification.updateMany({ organizationId: params.organizationId, orderId: order._id }, { $set: { locationType: null, shopId: null, plantId: null } }, session ? { session } : undefined);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: constants_1.ORDER_STATUS.ASSIGNED,
                toStatus: constants_1.ORDER_STATUS.PLACED,
                changedBy: params.userId,
                role: params.userRole,
                note: `Rejected by ${locType.toLowerCase()} (${params.rejectionReason.trim()}); returned to open queue`,
            },
        ], session ? { session } : undefined);
        await broadcastOrderEvent(params.organizationId, 'order:returned_unassigned', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            reason: params.rejectionReason.trim(),
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            targetRole: constants_1.ROLES.SUPER_ADMIN,
            title: 'Order Returned to Open Queue',
            message: `Order ${order.orderNumber} was rejected (${params.rejectionReason.trim()}) and is open again.`,
            type: 'WARNING',
            referenceType: 'ORDER',
            referenceId: String(order._id),
        });
        return order;
    });
}
async function submitUpiPaymentProof(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            customerId: params.customerId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
        if (order.paymentMethod !== 'UPI') {
            throw new apiResponse_1.AppError('This order is not a UPI order', 400, 'INVALID_PAYMENT_METHOD');
        }
        if ([constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Cannot submit UPI proof when order is ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
        }
        if (order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.VERIFIED || order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.PAID) {
            throw new apiResponse_1.AppError('Payment is already verified', 400, 'ALREADY_VERIFIED');
        }
        const cleanUtr = params.utrNumber.trim();
        const existingPendingForOrder = await models_1.PaymentVerification.findOne({
            organizationId: params.organizationId,
            orderId: order._id,
            status: 'SUBMITTED',
        }).session(session || null);
        if (existingPendingForOrder) {
            throw new apiResponse_1.AppError('UPI proof is already submitted and awaiting shop verification', 400, 'PROOF_ALREADY_SUBMITTED');
        }
        const duplicateUtr = await models_1.PaymentVerification.findOne({
            organizationId: params.organizationId,
            utrNumber: cleanUtr,
            orderId: { $ne: order._id },
            status: { $in: ['SUBMITTED', 'VERIFIED'] },
        }).session(session || null);
        if (duplicateUtr) {
            throw new apiResponse_1.AppError('This UTR / Transaction Reference is already used on another order', 409, 'DUPLICATE_UTR');
        }
        const settings = await models_1.BusinessSettings.findOne({ organizationId: params.organizationId }).session(session || null);
        let shopUpiId = settings?.upiId || 'suddhantadairy@upi';
        if (order.assignedShopId) {
            const shop = await models_1.Shop.findById(order.assignedShopId).session(session || null);
            if (shop?.upiId)
                shopUpiId = shop.upiId;
        }
        const [verification] = await models_1.PaymentVerification.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                locationType: order.assignedLocationType || (order.assignedPlantId ? 'PLANT' : order.assignedShopId ? 'SHOP' : null),
                shopId: order.assignedShopId || null,
                plantId: order.assignedPlantId || null,
                upiIdUsed: shopUpiId,
                expectedAmount: order.totalAmount,
                submittedAmount: params.submittedAmount ?? order.totalAmount,
                utrNumber: params.utrNumber.trim(),
                screenshotUrl: params.screenshotUrl || '',
                submittedBy: params.userId,
                submittedAt: new Date(),
                status: 'SUBMITTED',
            },
        ], session ? { session } : undefined);
        // IMPORTANT: Never mark payment as PAID/VERIFIED on submission!
        order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.SUBMITTED;
        await order.save(session ? { session } : undefined);
        return { order, verification };
    });
}
async function verifyUpiPayment(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const verification = await models_1.PaymentVerification.findOne({
            _id: params.verificationId,
            organizationId: params.organizationId,
        }).session(session || null);
        if (!verification) {
            throw new apiResponse_1.AppError('Payment verification record not found', 404, 'VERIFICATION_NOT_FOUND');
        }
        if (verification.status !== 'SUBMITTED') {
            throw new apiResponse_1.AppError(`Payment proof already ${verification.status}`, 400, 'ALREADY_REVIEWED');
        }
        const order = await models_1.Order.findById(verification.orderId).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
        if (order.orderStatus === constants_1.ORDER_STATUS.CANCELLED) {
            throw new apiResponse_1.AppError('Cannot verify payment for a cancelled order', 400, 'ORDER_CANCELLED');
        }
        if (order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.VERIFIED || order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.PAID) {
            throw new apiResponse_1.AppError('Payment for this order is already verified', 400, 'ALREADY_VERIFIED');
        }
        const owner = resolveOrderOwner(order);
        if (params.reviewerRole !== constants_1.ROLES.SUPER_ADMIN) {
            const isMatchingShop = owner?.locationType === 'SHOP' && params.reviewerShopId && owner.shopId === String(params.reviewerShopId);
            const isMatchingPlant = owner?.locationType === 'PLANT' && params.reviewerPlantId && owner.plantId === String(params.reviewerPlantId);
            if (!isMatchingShop && !isMatchingPlant) {
                throw new apiResponse_1.AppError('You can only verify payments for orders accepted by your location', 403, 'FORBIDDEN');
            }
        }
        verification.status = params.decision;
        verification.reviewedBy = new mongoose_1.default.Types.ObjectId(params.reviewerUserId);
        verification.reviewedAt = new Date();
        verification.reviewNote = params.reviewNote || '';
        if (params.decision === 'REJECTED') {
            await verification.save(session ? { session } : undefined);
            order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.REJECTED;
            await order.save(session ? { session } : undefined);
            return { verification, order };
        }
        await models_1.PaymentVerification.updateMany({
            organizationId: params.organizationId,
            orderId: order._id,
            _id: { $ne: verification._id },
            status: 'SUBMITTED',
        }, { $set: { status: 'REJECTED', reviewNote: 'Superseded by verified payment' } }, session ? { session } : undefined);
        if (!owner) {
            throw new apiResponse_1.AppError('Order must be accepted/assigned to a Plant or Shop before verifying UPI payment into Online Gala', 400, 'SHOP_ASSIGNMENT_REQUIRED');
        }
        if (Math.abs((verification.submittedAmount || 0) - verification.expectedAmount) > 0.01) {
            throw new apiResponse_1.AppError(`Submitted UPI amount (${verification.submittedAmount}) does not match expected order amount (${verification.expectedAmount})`, 400, 'AMOUNT_MISMATCH');
        }
        const idempotencyKey = `UPI_ORDER:${order._id}`;
        let payment = await models_1.Payment.findOne({
            organizationId: params.organizationId,
            idempotencyKey,
        }).session(session || null);
        if (!payment) {
            const [createdPayment] = await models_1.Payment.create([
                {
                    organizationId: params.organizationId,
                    locationType: owner.locationType,
                    shopId: owner.shopId,
                    plantId: owner.plantId,
                    referenceType: 'ORDER',
                    referenceId: order._id,
                    idempotencyKey,
                    customerId: order.customerId,
                    paymentMethod: 'UPI',
                    direction: 'IN',
                    amount: verification.expectedAmount,
                    status: 'VERIFIED',
                    galaType: constants_1.GALA_TYPES.ONLINE_GALA,
                    utrNumber: verification.utrNumber,
                    screenshotUrl: verification.screenshotUrl,
                    verifiedBy: params.reviewerUserId,
                    verifiedAt: new Date(),
                    notes: `Verified UPI payment for Order ${order.orderNumber}`,
                    createdBy: params.reviewerUserId,
                },
            ], session ? { session } : undefined);
            payment = createdPayment;
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: params.organizationId,
                locationType: owner.locationType,
                shopId: owner.shopId,
                plantId: owner.plantId,
                accountType: constants_1.GALA_TYPES.ONLINE_GALA,
                idempotencyKey: `GALA:${idempotencyKey}`,
                transactionType: 'ORDER_PAYMENT_IN',
                direction: 'IN',
                amount: verification.expectedAmount,
                referenceType: 'ORDER',
                referenceId: String(order._id),
                reason: `UPI Payment Verified (${order.orderNumber}, UTR: ${verification.utrNumber})`,
                createdBy: params.reviewerUserId,
            }, session);
        }
        verification.paymentId = payment._id;
        await verification.save(session ? { session } : undefined);
        order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.VERIFIED;
        await order.save(session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.reviewerUserId,
            actorRole: params.reviewerRole,
            shopId: owner.shopId,
            plantId: owner.plantId,
            action: 'VERIFY_UPI_PAYMENT',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { utrNumber: verification.utrNumber, amount: verification.expectedAmount },
        }, session);
        return { verification, order, payment };
    });
}
async function assignDeliveryBoyToOrder(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne(buildOwnerOrderFilter(params)).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for your location', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'DELIVERY') {
            throw new apiResponse_1.AppError('Cannot assign delivery boy to a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
        }
        if (![constants_1.ORDER_STATUS.ACCEPTED, constants_1.ORDER_STATUS.PREPARING].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Order must be ACCEPTED or PREPARING first`, 400, 'INVALID_ORDER_STATUS');
        }
        const owner = resolveOrderOwner(order);
        const deliveryQuery = {
            _id: params.deliveryBoyId,
            organizationId: params.organizationId,
            role: constants_1.ROLES.DELIVERY_BOY,
            isActive: true,
            isDeleted: false,
        };
        if (owner?.locationType === 'SHOP' && owner.shopId) {
            deliveryQuery.shopId = owner.shopId;
        }
        const deliveryUser = await models_1.User.findOne(deliveryQuery).session(session || null);
        if (!deliveryUser)
            throw new apiResponse_1.AppError('Delivery boy not found or inactive', 404, 'DELIVERY_BOY_NOT_FOUND');
        let deliveryAssignment = await models_1.DeliveryAssignment.findOne({ orderId: order._id }).session(session || null);
        if (!deliveryAssignment) {
            const [created] = await models_1.DeliveryAssignment.create([
                {
                    organizationId: params.organizationId,
                    orderId: order._id,
                    locationType: owner?.locationType || 'SHOP',
                    shopId: owner?.shopId || null,
                    plantId: owner?.plantId || null,
                    deliveryBoyId: deliveryUser._id,
                    assignedBy: params.assignedBy,
                    status: constants_1.DELIVERY_STATUS.ASSIGNED,
                    codAmountToCollect: order.paymentMethod === 'COD' ? order.totalAmount : 0,
                },
            ], session ? { session } : undefined);
            deliveryAssignment = created;
        }
        else {
            deliveryAssignment.deliveryBoyId = deliveryUser._id;
            deliveryAssignment.assignedBy = params.assignedBy;
            deliveryAssignment.assignedAt = new Date();
            deliveryAssignment.status = constants_1.DELIVERY_STATUS.ASSIGNED;
            deliveryAssignment.pickedUpAt = null;
            deliveryAssignment.deliveredAt = null;
            deliveryAssignment.failureReason = '';
            deliveryAssignment.codAmountCollected = 0;
            await deliveryAssignment.save(session ? { session } : undefined);
        }
        order.deliveryBoyId = deliveryUser._id;
        if (order.orderStatus === constants_1.ORDER_STATUS.ACCEPTED) {
            order.orderStatus = constants_1.ORDER_STATUS.PREPARING;
        }
        await order.save(session ? { session } : undefined);
        (0, socket_1.emitToUser)(String(deliveryUser._id), 'delivery:assigned', {
            orderId: order._id,
            orderNumber: order.orderNumber,
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            userId: String(deliveryUser._id),
            title: 'New Delivery Assigned',
            message: `Order ${order.orderNumber} has been assigned to you for delivery.`,
            type: 'DELIVERY',
            referenceType: 'ORDER',
            referenceId: String(order._id),
        });
        return { order, deliveryAssignment };
    });
}
async function updateDeliveryProgress(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const assignment = await models_1.DeliveryAssignment.findOne({
            _id: params.assignmentId,
            organizationId: params.organizationId,
            deliveryBoyId: params.deliveryBoyId,
        }).session(session || null);
        if (!assignment)
            throw new apiResponse_1.AppError('Delivery assignment not found', 404, 'DELIVERY_NOT_FOUND');
        const order = await models_1.Order.findById(assignment.orderId).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
        if ([constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Cannot update delivery for order in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
        }
        if ([constants_1.DELIVERY_STATUS.DELIVERED, constants_1.DELIVERY_STATUS.FAILED, constants_1.DELIVERY_STATUS.RETURNED].includes(assignment.status)) {
            throw new apiResponse_1.AppError(`Delivery assignment is already closed (${assignment.status})`, 400, 'INVALID_DELIVERY_STATUS');
        }
        const statusOrderRank = {
            [constants_1.DELIVERY_STATUS.ASSIGNED]: 1,
            [constants_1.DELIVERY_STATUS.ACCEPTED]: 2,
            [constants_1.DELIVERY_STATUS.PICKED_UP]: 3,
            [constants_1.DELIVERY_STATUS.OUT_FOR_DELIVERY]: 4,
            [constants_1.DELIVERY_STATUS.DELIVERED]: 5,
            [constants_1.DELIVERY_STATUS.FAILED]: 5,
            [constants_1.DELIVERY_STATUS.RETURNED]: 5,
        };
        if ((statusOrderRank[params.status] || 0) < (statusOrderRank[assignment.status] || 0)) {
            throw new apiResponse_1.AppError(`Cannot move delivery status backward from ${assignment.status} to ${params.status}`, 400, 'INVALID_DELIVERY_TRANSITION');
        }
        assignment.status = params.status;
        if (params.notes)
            assignment.notes = params.notes;
        const prevOrderStatus = order.orderStatus;
        if (params.status === constants_1.DELIVERY_STATUS.PICKED_UP) {
            assignment.pickedUpAt = new Date();
        }
        else if (params.status === constants_1.DELIVERY_STATUS.OUT_FOR_DELIVERY) {
            order.orderStatus = constants_1.ORDER_STATUS.OUT_FOR_DELIVERY;
        }
        else if (params.status === constants_1.DELIVERY_STATUS.DELIVERED) {
            if (!order.deliveryOtp || String(params.deliveryOtp || '').trim() !== order.deliveryOtp) {
                throw new apiResponse_1.AppError('Invalid delivery OTP', 400, 'INVALID_OTP');
            }
            if (order.paymentMethod === 'UPI' && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.VERIFIED && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.PAID) {
                throw new apiResponse_1.AppError('UPI payment must be verified before marking order as delivered', 400, 'UPI_NOT_VERIFIED');
            }
            assignment.otpVerified = true;
            assignment.deliveredAt = new Date();
            if (order.paymentMethod === 'COD') {
                const collected = params.codAmountCollected ?? order.totalAmount;
                if (Math.abs(collected - order.totalAmount) > 0.01) {
                    throw new apiResponse_1.AppError(`COD collected amount (${collected}) must match order total (${order.totalAmount})`, 400, 'INVALID_COD_AMOUNT');
                }
                assignment.codAmountCollected = collected;
            }
            await (0, inventoryService_1.commitOrderReservations)({
                organizationId: params.organizationId,
                orderId: String(order._id),
                createdBy: params.deliveryBoyId,
            }, session);
            order.orderStatus = constants_1.ORDER_STATUS.DELIVERED;
            order.completedAt = new Date();
            // Auto-create Invoice on delivery
            await createOrderInvoiceIfMissing(order, session);
        }
        else if (params.status === constants_1.DELIVERY_STATUS.FAILED || params.status === constants_1.DELIVERY_STATUS.RETURNED) {
            assignment.failureReason = params.failureReason || 'Delivery failed';
            await (0, inventoryService_1.releaseOrderReservations)({
                organizationId: params.organizationId,
                orderId: String(order._id),
                createdBy: params.deliveryBoyId,
                reason: `Delivery ${params.status.toLowerCase()}: ${assignment.failureReason}`,
            }, session);
            const failOwner = resolveOrderOwner(order);
            if (failOwner &&
                [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
                const galaType = order.paymentMethod === 'UPI' ? constants_1.GALA_TYPES.ONLINE_GALA : constants_1.GALA_TYPES.CASH_GALA;
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: params.organizationId,
                    locationType: failOwner.locationType,
                    shopId: failOwner.shopId,
                    plantId: failOwner.plantId,
                    accountType: galaType,
                    idempotencyKey: `REVERSAL:ORDER:${order._id}`,
                    transactionType: 'REVERSAL',
                    direction: 'OUT',
                    amount: order.totalAmount,
                    referenceType: 'ORDER',
                    referenceId: String(order._id),
                    reason: `Refund reversal for ${params.status.toLowerCase()} Order ${order.orderNumber}: ${assignment.failureReason}`,
                    createdBy: params.deliveryBoyId,
                }, session);
                await models_1.Payment.updateMany({ organizationId: params.organizationId, referenceType: 'ORDER', referenceId: order._id }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
                order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.REFUNDED;
            }
            order.orderStatus = constants_1.ORDER_STATUS.CANCELLED;
            order.cancellationReason = assignment.failureReason;
        }
        await assignment.save(session ? { session } : undefined);
        await order.save(session ? { session } : undefined);
        if (order.orderStatus !== prevOrderStatus) {
            await models_1.OrderStatusHistory.create([
                {
                    organizationId: params.organizationId,
                    orderId: order._id,
                    fromStatus: prevOrderStatus,
                    toStatus: order.orderStatus,
                    changedBy: params.deliveryBoyId,
                    role: constants_1.ROLES.DELIVERY_BOY,
                    note: `Delivery status updated to ${params.status}`,
                },
            ], session ? { session } : undefined);
        }
        return { assignment, order };
    });
}
async function confirmCodDeliveryCollection(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne(buildOwnerOrderFilter(params)).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for your location', 404, 'ORDER_NOT_FOUND');
        if (order.paymentMethod !== 'COD') {
            throw new apiResponse_1.AppError('Order payment method is not COD', 400, 'NOT_COD_ORDER');
        }
        if (order.fulfillmentType !== 'DELIVERY') {
            throw new apiResponse_1.AppError('COD delivery confirmation applies only to home delivery orders', 400, 'INVALID_FULFILLMENT');
        }
        if (order.orderStatus !== constants_1.ORDER_STATUS.DELIVERED && order.orderStatus !== constants_1.ORDER_STATUS.COMPLETED) {
            throw new apiResponse_1.AppError(`Order must be DELIVERED before confirming COD cash collection (current: ${order.orderStatus})`, 400, 'INVALID_ORDER_STATUS');
        }
        if (order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.PAID) {
            const existingPaid = await models_1.Payment.findOne({
                organizationId: params.organizationId,
                referenceType: 'ORDER',
                referenceId: order._id,
                status: 'COMPLETED',
            }).session(session || null);
            return { order, payment: existingPaid, duplicatePrevented: true };
        }
        const amount = params.amountCollected ?? order.totalAmount;
        if (Math.abs(amount - order.totalAmount) > 0.01) {
            throw new apiResponse_1.AppError(`Collected COD amount (${amount}) must match order total (${order.totalAmount})`, 400, 'INVALID_COD_AMOUNT');
        }
        const owner = resolveOrderOwner(order);
        const idempotencyKey = `COD_ORDER:${order._id}`;
        const existing = await models_1.Payment.findOne({
            organizationId: params.organizationId,
            idempotencyKey,
        }).session(session || null);
        if (existing) {
            return { order, payment: existing, duplicatePrevented: true };
        }
        const [payment] = await models_1.Payment.create([
            {
                organizationId: params.organizationId,
                locationType: owner?.locationType || 'SHOP',
                shopId: owner?.shopId || null,
                plantId: owner?.plantId || null,
                referenceType: 'ORDER',
                referenceId: order._id,
                idempotencyKey,
                customerId: order.customerId,
                paymentMethod: 'CASH',
                direction: 'IN',
                amount,
                status: 'COMPLETED',
                galaType: constants_1.GALA_TYPES.CASH_GALA,
                collectedBy: order.deliveryBoyId || params.staffUserId,
                verifiedBy: params.staffUserId,
                verifiedAt: new Date(),
                notes: `COD cash collected & confirmed for ${order.orderNumber}`,
                createdBy: params.staffUserId,
            },
        ], session ? { session } : undefined);
        await (0, galaService_1.recordGalaTransaction)({
            organizationId: params.organizationId,
            locationType: owner?.locationType || 'SHOP',
            shopId: owner?.shopId || null,
            plantId: owner?.plantId || null,
            accountType: constants_1.GALA_TYPES.CASH_GALA,
            idempotencyKey: `GALA:${idempotencyKey}`,
            transactionType: 'ORDER_PAYMENT_IN',
            direction: 'IN',
            amount,
            referenceType: 'ORDER',
            referenceId: String(order._id),
            reason: `COD Collection for Order ${order.orderNumber}`,
            createdBy: params.staffUserId,
        }, session);
        order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.PAID;
        if (order.orderStatus === constants_1.ORDER_STATUS.DELIVERED) {
            order.orderStatus = constants_1.ORDER_STATUS.COMPLETED;
        }
        await order.save(session ? { session } : undefined);
        await models_1.Invoice.updateOne({ orderId: order._id }, { $set: { paidAmount: amount } }, session ? { session } : undefined);
        await models_1.DeliveryAssignment.updateOne({ orderId: order._id }, {
            $set: {
                codAmountCollected: amount,
                codConfirmedByShop: true,
                codConfirmedBy: params.staffUserId,
            },
        }, session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.staffUserId,
            actorRole: params.staffRole,
            shopId: owner?.shopId || null,
            plantId: owner?.plantId || null,
            action: 'CONFIRM_COD_COLLECTION',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { amount },
        }, session);
        return { order, payment, duplicatePrevented: false };
    });
}
async function markOrderReadyForPickup(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne(buildOwnerOrderFilter(params)).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for your location', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'PICKUP') {
            throw new apiResponse_1.AppError('Order is not a Pickup order', 400, 'INVALID_FULFILLMENT');
        }
        if (![constants_1.ORDER_STATUS.ACCEPTED, constants_1.ORDER_STATUS.PREPARING].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Order must be ACCEPTED or PREPARING before marking ready for pickup (current: ${order.orderStatus})`, 400, 'INVALID_ORDER_STATUS');
        }
        const prevStatus = order.orderStatus;
        if (!order.pickupOtp)
            order.pickupOtp = (0, jwt_1.generateOtp)(6);
        order.orderStatus = constants_1.ORDER_STATUS.READY_FOR_PICKUP;
        await order.save(session ? { session } : undefined);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: prevStatus,
                toStatus: constants_1.ORDER_STATUS.READY_FOR_PICKUP,
                changedBy: params.staffUserId,
                role: params.staffRole,
                note: 'Order prepared and ready for customer pickup',
            },
        ], session ? { session } : undefined);
        if (order.customerUserId) {
            await (0, auditService_1.createNotification)({
                organizationId: params.organizationId,
                userId: String(order.customerUserId),
                title: 'Order Ready for Pickup',
                message: `Your order ${order.orderNumber} is ready for pickup! Pickup OTP: ${order.pickupOtp}`,
                type: 'PICKUP',
                referenceType: 'ORDER',
                referenceId: String(order._id),
            });
        }
        return order;
    });
}
async function completeShopPickupWithOtp(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne(buildOwnerOrderFilter(params)).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for your location', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'PICKUP') {
            throw new apiResponse_1.AppError('Order is not a Pickup order', 400, 'INVALID_FULFILLMENT');
        }
        if (order.orderStatus !== constants_1.ORDER_STATUS.READY_FOR_PICKUP) {
            throw new apiResponse_1.AppError('Order must be READY_FOR_PICKUP before OTP verification', 400, 'INVALID_ORDER_STATUS');
        }
        if (order.pickupOtp !== params.pickupOtp.trim()) {
            throw new apiResponse_1.AppError('Invalid Pickup OTP', 400, 'INVALID_OTP');
        }
        if (order.paymentMethod === 'UPI' && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.VERIFIED && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.PAID) {
            throw new apiResponse_1.AppError('UPI payment must be verified before completing pickup', 400, 'UPI_NOT_VERIFIED');
        }
        await (0, inventoryService_1.commitOrderReservations)({
            organizationId: params.organizationId,
            orderId: String(order._id),
            createdBy: params.staffUserId,
        }, session);
        const owner = resolveOrderOwner(order);
        if (order.paymentMethod === 'COD' && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.PAID) {
            const idempotencyKey = `PICKUP_COD:${order._id}`;
            const existing = await models_1.Payment.findOne({ organizationId: params.organizationId, idempotencyKey }).session(session || null);
            if (!existing) {
                await models_1.Payment.create([
                    {
                        organizationId: params.organizationId,
                        locationType: owner?.locationType || 'SHOP',
                        shopId: owner?.shopId || null,
                        plantId: owner?.plantId || null,
                        referenceType: 'ORDER',
                        referenceId: order._id,
                        idempotencyKey,
                        customerId: order.customerId,
                        paymentMethod: 'CASH',
                        direction: 'IN',
                        amount: order.totalAmount,
                        status: 'COMPLETED',
                        galaType: constants_1.GALA_TYPES.CASH_GALA,
                        collectedBy: params.staffUserId,
                        verifiedBy: params.staffUserId,
                        verifiedAt: new Date(),
                        notes: `Cash collected at pickup for ${order.orderNumber}`,
                        createdBy: params.staffUserId,
                    },
                ], session ? { session } : undefined);
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: params.organizationId,
                    locationType: owner?.locationType || 'SHOP',
                    shopId: owner?.shopId || null,
                    plantId: owner?.plantId || null,
                    accountType: constants_1.GALA_TYPES.CASH_GALA,
                    idempotencyKey: `GALA:${idempotencyKey}`,
                    transactionType: 'ORDER_PAYMENT_IN',
                    direction: 'IN',
                    amount: order.totalAmount,
                    referenceType: 'ORDER',
                    referenceId: String(order._id),
                    reason: `Pickup Cash Collection (${order.orderNumber})`,
                    createdBy: params.staffUserId,
                }, session);
            }
            order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.PAID;
        }
        const prevStatus = order.orderStatus;
        order.orderStatus = constants_1.ORDER_STATUS.COMPLETED;
        order.completedAt = new Date();
        await order.save(session ? { session } : undefined);
        await createOrderInvoiceIfMissing(order, session);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: prevStatus,
                toStatus: constants_1.ORDER_STATUS.COMPLETED,
                changedBy: params.staffUserId,
                role: params.staffRole,
                note: 'Pickup completed and verified via OTP',
            },
        ], session ? { session } : undefined);
        return order;
    });
}
async function cancelOrder(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const query = {
            _id: params.orderId,
            organizationId: params.organizationId,
        };
        if (params.actorRole === constants_1.ROLES.CUSTOMER) {
            if (!params.customerId) {
                throw new apiResponse_1.AppError('Customer profile not found', 403, 'FORBIDDEN');
            }
            query.customerId = params.customerId;
        }
        else if (params.actorRole === constants_1.ROLES.SHOP_ADMIN || params.actorRole === constants_1.ROLES.SHOP_STAFF) {
            if (!params.shopId) {
                throw new apiResponse_1.AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
            }
            query.assignedShopId = params.shopId;
        }
        else if (params.actorRole === constants_1.ROLES.PLANT_ADMIN || params.actorRole === constants_1.ROLES.PLANT_STAFF) {
            if (!params.plantId) {
                throw new apiResponse_1.AppError('No plant assigned', 403, 'NO_PLANT_ASSIGNED');
            }
            query.assignedPlantId = params.plantId;
        }
        const order = await models_1.Order.findOne(query).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found', 404, 'ORDER_NOT_FOUND');
        if ([constants_1.ORDER_STATUS.OUT_FOR_DELIVERY, constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED, constants_1.ORDER_STATUS.CANCELLED].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Order cannot be cancelled in status ${order.orderStatus}`, 400, 'CANNOT_CANCEL');
        }
        await (0, inventoryService_1.releaseOrderReservations)({
            organizationId: params.organizationId,
            orderId: String(order._id),
            createdBy: params.actorUserId,
            reason: `Order cancelled: ${params.reason}`,
        }, session);
        const owner = resolveOrderOwner(order);
        if (owner &&
            [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
            const galaType = order.paymentMethod === 'UPI' ? constants_1.GALA_TYPES.ONLINE_GALA : constants_1.GALA_TYPES.CASH_GALA;
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: params.organizationId,
                locationType: owner.locationType,
                shopId: owner.shopId,
                plantId: owner.plantId,
                accountType: galaType,
                idempotencyKey: `REVERSAL:ORDER:${order._id}`,
                transactionType: 'REVERSAL',
                direction: 'OUT',
                amount: order.totalAmount,
                referenceType: 'ORDER',
                referenceId: String(order._id),
                reason: `Refund reversal for cancelled Order ${order.orderNumber}: ${params.reason}`,
                createdBy: params.actorUserId,
            }, session);
            await models_1.Payment.updateMany({ organizationId: params.organizationId, referenceType: 'ORDER', referenceId: order._id }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
            order.paymentStatus = constants_1.ORDER_PAYMENT_STATUS.REFUNDED;
        }
        const prevStatus = order.orderStatus;
        order.orderStatus = constants_1.ORDER_STATUS.CANCELLED;
        order.cancellationReason = params.reason;
        order.cancelledBy = new mongoose_1.default.Types.ObjectId(params.actorUserId);
        await order.save(session ? { session } : undefined);
        await models_1.DeliveryAssignment.updateMany({ orderId: order._id, status: { $nin: [constants_1.DELIVERY_STATUS.DELIVERED, constants_1.DELIVERY_STATUS.FAILED, constants_1.DELIVERY_STATUS.RETURNED] } }, { $set: { status: constants_1.DELIVERY_STATUS.FAILED, failureReason: params.reason || 'Order cancelled' } }, session ? { session } : undefined);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: prevStatus,
                toStatus: constants_1.ORDER_STATUS.CANCELLED,
                changedBy: params.actorUserId,
                role: params.actorRole,
                note: params.reason,
            },
        ], session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.actorUserId,
            actorRole: params.actorRole,
            shopId: owner?.shopId || null,
            plantId: owner?.plantId || null,
            action: 'CANCEL_ONLINE_ORDER',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { reason: params.reason },
        }, session);
        return order;
    });
}
async function createOrderInvoiceIfMissing(order, session) {
    const owner = resolveOrderOwner(order);
    if (!owner)
        return;
    const existing = await models_1.Invoice.findOne({ orderId: order._id }).session(session || null);
    if (existing)
        return;
    const items = await models_1.OrderItem.find({ orderId: order._id }).session(session || null);
    const customer = await models_1.Customer.findById(order.customerId).session(session || null);
    const invoiceNumber = await (0, invoiceNumberService_1.generateNextInvoiceNumber)(order.organizationId, session);
    await models_1.Invoice.create([
        {
            organizationId: order.organizationId,
            locationType: owner.locationType,
            shopId: owner.shopId,
            plantId: owner.plantId,
            invoiceNumber,
            orderId: order._id,
            customerId: order.customerId,
            customerSnapshot: {
                name: order.deliveryAddressSnapshot?.fullName || customer?.name || 'Online Customer',
                phone: order.deliveryAddressSnapshot?.phone || customer?.phone || '',
                address: order.deliveryAddressSnapshot
                    ? [order.deliveryAddressSnapshot.line1, order.deliveryAddressSnapshot.city].filter(Boolean).join(', ')
                    : 'Shop Pickup',
            },
            itemsSnapshot: items.map((i) => ({
                productId: String(i.productId),
                productName: i.productName,
                unit: i.unit,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                taxRate: i.taxRate,
                taxAmount: i.taxAmount,
                totalAmount: i.totalAmount,
            })),
            subtotal: order.subtotal,
            deliveryCharge: order.deliveryCharge || 0,
            taxAmount: order.taxAmount,
            discountAmount: order.discountAmount,
            totalAmount: order.totalAmount,
            paidAmount: order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.PAID || order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.VERIFIED ? order.totalAmount : 0,
            paymentMethod: order.paymentMethod,
            issuedAt: new Date(),
        },
    ], session ? { session } : undefined);
}
