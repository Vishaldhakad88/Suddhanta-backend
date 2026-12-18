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
                note: 'Order placed online and queued for Super Admin shop assignment',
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
        (0, socket_1.emitToAdmins)(params.organizationId, 'order:new_unassigned', {
            orderId: order._id,
            orderNumber,
            totalAmount,
            fulfillmentType: params.fulfillmentType,
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            targetRole: constants_1.ROLES.SUPER_ADMIN,
            title: 'New Unassigned Online Order',
            message: `Order ${orderNumber} (₹${totalAmount}) needs manual Shop assignment.`,
            type: 'ORDER',
            referenceType: 'ORDER',
            referenceId: String(order._id),
        });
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
        if (order.assignedShopId &&
            String(order.assignedShopId) !== String(params.shopId) &&
            [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
            throw new apiResponse_1.AppError('Cannot reassign an order whose payment is already verified/paid at another shop', 400, 'PAYMENT_ALREADY_SETTLED');
        }
        const shop = await models_1.Shop.findOne({
            _id: params.shopId,
            organizationId: params.organizationId,
            isActive: true,
            isDeleted: false,
        }).session(session || null);
        if (!shop)
            throw new apiResponse_1.AppError('Selected shop not found or inactive', 404, 'SHOP_NOT_FOUND');
        // Mark previous pending assignments as REASSIGNED
        await models_1.OrderAssignment.updateMany({ orderId: order._id, status: 'PENDING_ACCEPTANCE' }, { $set: { status: 'REASSIGNED' } }, session ? { session } : undefined);
        const prevStatus = order.orderStatus;
        order.assignedShopId = shop._id;
        order.orderStatus = constants_1.ORDER_STATUS.ASSIGNED;
        await order.save(session ? { session } : undefined);
        // Backfill shopId on any UPI payment verifications submitted before shop assignment
        await models_1.PaymentVerification.updateMany({ orderId: order._id }, { $set: { shopId: shop._id } }, session ? { session } : undefined);
        const [assignment] = await models_1.OrderAssignment.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                shopId: shop._id,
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
                note: `Manually assigned to Shop ${shop.name}`,
            },
        ], session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.adminUserId,
            actorRole: params.adminRole,
            shopId: String(shop._id),
            action: 'ASSIGN_ONLINE_ORDER',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { orderNumber: order.orderNumber, shopId: shop._id, shopName: shop.name },
        }, session);
        (0, socket_1.emitToShop)(String(shop._id), 'order:assigned', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            totalAmount: order.totalAmount,
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            shopId: String(shop._id),
            title: 'New Order Assigned',
            message: `Order ${order.orderNumber} assigned to your shop. Please accept or reject.`,
            type: 'ORDER',
            referenceType: 'ORDER',
            referenceId: String(order._id),
        });
        return { order, assignment };
    });
}
async function shopRespondToOrder(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedShopId: params.shopId,
        }).session(session || null);
        if (!order) {
            throw new apiResponse_1.AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
        }
        if (order.orderStatus !== constants_1.ORDER_STATUS.ASSIGNED) {
            throw new apiResponse_1.AppError(`Order cannot be responded to in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
        }
        const assignment = await models_1.OrderAssignment.findOne({
            orderId: order._id,
            shopId: params.shopId,
            status: 'PENDING_ACCEPTANCE',
        }).session(session || null);
        if (params.action === 'ACCEPT') {
            const items = await models_1.OrderItem.find({ orderId: order._id }).session(session || null);
            for (const item of items) {
                await (0, inventoryService_1.reserveStockFEFO)({
                    organizationId: params.organizationId,
                    shopId: params.shopId,
                    orderId: String(order._id),
                    productId: String(item.productId),
                    quantity: item.quantity,
                    createdBy: params.userId,
                }, session);
            }
            if (assignment) {
                assignment.status = 'ACCEPTED';
                assignment.respondedBy = new mongoose_1.default.Types.ObjectId(params.userId);
                assignment.respondedAt = new Date();
                await assignment.save(session ? { session } : undefined);
            }
            order.orderStatus = constants_1.ORDER_STATUS.ACCEPTED;
            if (order.fulfillmentType === 'PICKUP') {
                order.pickupOtp = (0, jwt_1.generateOtp)(6);
            }
            else {
                order.deliveryOtp = (0, jwt_1.generateOtp)(6);
            }
            await order.save(session ? { session } : undefined);
            await models_1.OrderStatusHistory.create([
                {
                    organizationId: params.organizationId,
                    orderId: order._id,
                    fromStatus: constants_1.ORDER_STATUS.ASSIGNED,
                    toStatus: constants_1.ORDER_STATUS.ACCEPTED,
                    changedBy: params.userId,
                    role: params.userRole,
                    note: 'Shop accepted order and reserved inventory',
                },
            ], session ? { session } : undefined);
            if (order.customerUserId) {
                (0, socket_1.emitToUser)(String(order.customerUserId), 'order:status_updated', {
                    orderId: order._id,
                    orderStatus: order.orderStatus,
                });
            }
            return order;
        }
        // REJECT: Return order to Admin's Unassigned Queue!
        if (!params.rejectionReason?.trim()) {
            throw new apiResponse_1.AppError('Rejection reason is required', 400, 'REJECTION_REASON_REQUIRED');
        }
        if (assignment) {
            assignment.status = 'REJECTED';
            assignment.respondedBy = new mongoose_1.default.Types.ObjectId(params.userId);
            assignment.respondedAt = new Date();
            assignment.rejectionReason = params.rejectionReason.trim();
            await assignment.save(session ? { session } : undefined);
        }
        order.assignedShopId = null;
        order.orderStatus = constants_1.ORDER_STATUS.PLACED;
        await order.save(session ? { session } : undefined);
        await models_1.OrderStatusHistory.create([
            {
                organizationId: params.organizationId,
                orderId: order._id,
                fromStatus: constants_1.ORDER_STATUS.ASSIGNED,
                toStatus: constants_1.ORDER_STATUS.PLACED,
                changedBy: params.userId,
                role: params.userRole,
                note: `Rejected by shop (${params.rejectionReason.trim()}); returned to unassigned queue`,
            },
        ], session ? { session } : undefined);
        (0, socket_1.emitToAdmins)(params.organizationId, 'order:returned_unassigned', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            reason: params.rejectionReason.trim(),
        });
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            targetRole: constants_1.ROLES.SUPER_ADMIN,
            title: 'Order Returned to Unassigned Queue',
            message: `Order ${order.orderNumber} was rejected by shop: ${params.rejectionReason.trim()}`,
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
                shopId: order.assignedShopId || null,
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
        if (params.reviewerRole !== constants_1.ROLES.SUPER_ADMIN &&
            String(order.assignedShopId) !== String(params.reviewerShopId)) {
            throw new apiResponse_1.AppError('You can only verify payments for your assigned shop orders', 403, 'FORBIDDEN');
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
        if (!order.assignedShopId) {
            throw new apiResponse_1.AppError('Order must be assigned to a Shop before verifying UPI payment into Shop Online Gala', 400, 'SHOP_ASSIGNMENT_REQUIRED');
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
                    locationType: 'SHOP',
                    shopId: order.assignedShopId,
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
                locationType: 'SHOP',
                shopId: String(order.assignedShopId),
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
            shopId: String(order.assignedShopId),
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
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedShopId: params.shopId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'DELIVERY') {
            throw new apiResponse_1.AppError('Cannot assign delivery boy to a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
        }
        if (![constants_1.ORDER_STATUS.ACCEPTED, constants_1.ORDER_STATUS.PREPARING].includes(order.orderStatus)) {
            throw new apiResponse_1.AppError(`Order must be ACCEPTED or PREPARING first`, 400, 'INVALID_ORDER_STATUS');
        }
        const deliveryUser = await models_1.User.findOne({
            _id: params.deliveryBoyId,
            organizationId: params.organizationId,
            shopId: params.shopId,
            role: constants_1.ROLES.DELIVERY_BOY,
            isActive: true,
            isDeleted: false,
        }).session(session || null);
        if (!deliveryUser)
            throw new apiResponse_1.AppError('Delivery boy not found for this shop or inactive', 404, 'DELIVERY_BOY_NOT_FOUND');
        let deliveryAssignment = await models_1.DeliveryAssignment.findOne({ orderId: order._id }).session(session || null);
        if (!deliveryAssignment) {
            const [created] = await models_1.DeliveryAssignment.create([
                {
                    organizationId: params.organizationId,
                    orderId: order._id,
                    shopId: params.shopId,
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
            deliveryAssignment.status = constants_1.DELIVERY_STATUS.ASSIGNED;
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
            if (order.assignedShopId &&
                [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
                const galaType = order.paymentMethod === 'UPI' ? constants_1.GALA_TYPES.ONLINE_GALA : constants_1.GALA_TYPES.CASH_GALA;
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: params.organizationId,
                    locationType: 'SHOP',
                    shopId: String(order.assignedShopId),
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
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedShopId: params.shopId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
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
                locationType: 'SHOP',
                shopId: params.shopId,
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
            locationType: 'SHOP',
            shopId: params.shopId,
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
            shopId: params.shopId,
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
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedShopId: params.shopId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'PICKUP') {
            throw new apiResponse_1.AppError('Order is not a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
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
                note: 'Order prepared and ready for customer shop pickup',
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
        const order = await models_1.Order.findOne({
            _id: params.orderId,
            organizationId: params.organizationId,
            assignedShopId: params.shopId,
        }).session(session || null);
        if (!order)
            throw new apiResponse_1.AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
        if (order.fulfillmentType !== 'PICKUP') {
            throw new apiResponse_1.AppError('Order is not a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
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
        if (order.paymentMethod === 'COD' && order.paymentStatus !== constants_1.ORDER_PAYMENT_STATUS.PAID) {
            const idempotencyKey = `PICKUP_COD:${order._id}`;
            const existing = await models_1.Payment.findOne({ organizationId: params.organizationId, idempotencyKey }).session(session || null);
            if (!existing) {
                await models_1.Payment.create([
                    {
                        organizationId: params.organizationId,
                        locationType: 'SHOP',
                        shopId: params.shopId,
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
                        notes: `Cash collected at shop pickup for ${order.orderNumber}`,
                        createdBy: params.staffUserId,
                    },
                ], session ? { session } : undefined);
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: params.organizationId,
                    locationType: 'SHOP',
                    shopId: params.shopId,
                    accountType: constants_1.GALA_TYPES.CASH_GALA,
                    idempotencyKey: `GALA:${idempotencyKey}`,
                    transactionType: 'ORDER_PAYMENT_IN',
                    direction: 'IN',
                    amount: order.totalAmount,
                    referenceType: 'ORDER',
                    referenceId: String(order._id),
                    reason: `Shop Pickup Cash Collection (${order.orderNumber})`,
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
                note: 'Shop pickup completed and verified via OTP',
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
        if (order.assignedShopId &&
            [constants_1.ORDER_PAYMENT_STATUS.VERIFIED, constants_1.ORDER_PAYMENT_STATUS.PAID].includes(order.paymentStatus)) {
            const galaType = order.paymentMethod === 'UPI' ? constants_1.GALA_TYPES.ONLINE_GALA : constants_1.GALA_TYPES.CASH_GALA;
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: params.organizationId,
                locationType: 'SHOP',
                shopId: String(order.assignedShopId),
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
            shopId: order.assignedShopId ? String(order.assignedShopId) : null,
            action: 'CANCEL_ONLINE_ORDER',
            entityType: 'Order',
            entityId: String(order._id),
            afterData: { reason: params.reason },
        }, session);
        return order;
    });
}
async function createOrderInvoiceIfMissing(order, session) {
    if (!order.assignedShopId)
        return;
    const existing = await models_1.Invoice.findOne({ orderId: order._id }).session(session || null);
    if (existing)
        return;
    const items = await models_1.OrderItem.find({ orderId: order._id }).session(session || null);
    const customer = await models_1.Customer.findById(order.customerId).session(session || null);
    await models_1.Invoice.create([
        {
            organizationId: order.organizationId,
            shopId: order.assignedShopId,
            invoiceNumber: `INV-${order.orderNumber}`,
            orderId: order._id,
            customerId: order.customerId,
            customerSnapshot: {
                name: order.deliveryAddressSnapshot?.fullName || customer?.name || 'Online Customer',
                phone: order.deliveryAddressSnapshot?.phone || customer?.phone || '',
                address: order.deliveryAddressSnapshot
                    ? `${order.deliveryAddressSnapshot.line1}, ${order.deliveryAddressSnapshot.city}`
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
            taxAmount: order.taxAmount,
            discountAmount: order.discountAmount,
            totalAmount: order.totalAmount,
            paidAmount: order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.PAID || order.paymentStatus === constants_1.ORDER_PAYMENT_STATUS.VERIFIED ? order.totalAmount : 0,
            paymentMethod: order.paymentMethod,
            issuedAt: new Date(),
        },
    ], session ? { session } : undefined);
}
