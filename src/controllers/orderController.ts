import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  BusinessSettings,
  DeliveryAssignment,
  Order,
  OrderAssignment,
  OrderItem,
  OrderStatusHistory,
  PaymentVerification,
  Shop,
} from '../models';
import {
  assignDeliveryBoyToOrder,
  assignOrderToShop,
  cancelOrder,
  completeShopPickupWithOtp,
  confirmCodDeliveryCollection,
  markOrderReadyForPickup,
  placeOnlineOrder,
  shopRespondToOrder,
  submitUpiPaymentProof,
  updateDeliveryProgress,
  verifyUpiPayment,
} from '../services/orderService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { DELIVERY_STATUS, ORDER_STATUS, ROLES } from '../utils/constants';
import { generateUpiQrDataUrl } from '../utils/pdfGenerator';

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().optional(),
  fulfillmentType: z.enum(['DELIVERY', 'PICKUP']),
  addressId: z.string().optional(),
  deliveryAddress: z
    .object({
      fullName: z.string().min(2),
      phone: z.string().min(8),
      line1: z.string().min(3),
      line2: z.string().optional(),
      landmark: z.string().optional(),
      city: z.string().min(2),
      state: z.string().min(2),
      pincode: z.string().min(4),
    })
    .optional(),
  paymentMethod: z.enum(['COD', 'UPI']),
  notes: z.string().optional(),
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.coerce.number().positive() })).min(1),
});

export const assignShopSchema = z.object({
  shopId: z.string().min(1),
});

export const shopRespondSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT']),
  rejectionReason: z.string().optional(),
});

export const upiProofSchema = z.object({
  utrNumber: z.string().min(6),
  submittedAmount: z.coerce.number().positive().optional(),
  screenshotUrl: z.string().optional(),
});

export const verifyUpiSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  reviewNote: z.string().optional(),
});

export const assignDeliverySchema = z.object({
  deliveryBoyId: z.string().min(1),
});

export const deliveryStatusSchema = z.object({
  status: z.enum([
    DELIVERY_STATUS.ACCEPTED,
    DELIVERY_STATUS.PICKED_UP,
    DELIVERY_STATUS.OUT_FOR_DELIVERY,
    DELIVERY_STATUS.DELIVERED,
    DELIVERY_STATUS.FAILED,
    DELIVERY_STATUS.RETURNED,
  ]),
  deliveryOtp: z.string().optional(),
  codAmountCollected: z.coerce.number().min(0).optional(),
  failureReason: z.string().optional(),
  notes: z.string().optional(),
});

export const pickupOtpSchema = z.object({
  pickupOtp: z.string().min(4),
});

export const cancelOrderSchema = z.object({
  reason: z.string().min(2),
});

// ==================== CUSTOMER ROUTES ====================
export async function createOrder(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user!.customerId) {
      return next(new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
    }
    const result = await placeOnlineOrder({
      organizationId: req.scope!.organizationId,
      userId: req.user!.id,
      customerId: req.user!.customerId,
      ...req.body,
    });
    return sendSuccess(res, result, 'Order placed successfully', result.duplicatePrevented ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function listMyOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const orders = await Order.find({
      organizationId: req.scope!.organizationId,
      customerId: req.user!.customerId,
    })
      .populate('assignedShopId', 'name code address phone upiId')
      .sort({ createdAt: -1 })
      .lean();

    const orderIds = orders.map((o) => o._id);
    const items = await OrderItem.find({ orderId: { $in: orderIds } }).lean();
    const enriched = orders.map((o) => ({
      ...o,
      items: items.filter((i) => String(i.orderId) === String(o._id)),
    }));
    return sendSuccess(res, enriched);
  } catch (err) {
    next(err);
  }
}

export async function getOrderDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.user!.role === ROLES.CUSTOMER) {
      filter.customerId = req.user!.customerId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.assignedShopId = req.scope!.shopId;
    } else if (req.user!.role === ROLES.DELIVERY_BOY) {
      filter.deliveryBoyId = req.user!.id;
    }

    const order = await Order.findOne(filter)
      .populate('assignedShopId', 'name code address phone upiId')
      .populate('customerId', 'name phone email')
      .populate('deliveryBoyId', 'name phone')
      .lean();
    if (!order) return next(new AppError('Order not found', 404, 'ORDER_NOT_FOUND'));

    const [items, history, assignments, verifications, settings] = await Promise.all([
      OrderItem.find({ orderId: order._id }).lean(),
      OrderStatusHistory.find({ orderId: order._id }).sort({ createdAt: 1 }).lean(),
      OrderAssignment.find({ orderId: order._id }).populate('shopId', 'name code').sort({ createdAt: -1 }).lean(),
      PaymentVerification.find({ orderId: order._id }).sort({ createdAt: -1 }).lean(),
      BusinessSettings.findOne({ organizationId: req.scope!.organizationId }).lean(),
    ]);

    let upiDetails = null;
    if (order.paymentMethod === 'UPI') {
      const assignedShop = order.assignedShopId as unknown as { upiId?: string; name?: string } | null;
      const upiId = assignedShop?.upiId || settings?.upiId || 'suddhantadairy@upi';
      upiDetails = await generateUpiQrDataUrl({
        upiId,
        payeeName: settings?.upiDisplayName || 'Suddhanta Dairy',
        amount: order.totalAmount,
        transactionNote: `Order ${order.orderNumber}`,
      });
    }

    return sendSuccess(res, { order, items, history, assignments, verifications, upiDetails });
  } catch (err) {
    next(err);
  }
}

export async function submitUpiProof(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await submitUpiPaymentProof({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      customerId: req.user!.customerId!,
      userId: req.user!.id,
      ...req.body,
    });
    return sendSuccess(res, result, 'UPI payment proof submitted for verification', 201);
  } catch (err) {
    next(err);
  }
}

// ==================== SUPER ADMIN ROUTES ====================
export async function listAdminOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.query.unassigned === 'true') {
      filter.assignedShopId = null;
      filter.orderStatus = { $in: [ORDER_STATUS.PLACED, ORDER_STATUS.REJECTED] };
    } else if (req.query.shopId) {
      filter.assignedShopId = req.query.shopId;
    }
    if (req.query.orderStatus) filter.orderStatus = req.query.orderStatus;

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .populate('customerId', 'name phone')
        .populate('assignedShopId', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
    ]);

    const orderIds = orders.map((o) => o._id);
    const [items, assignments] = await Promise.all([
      OrderItem.find({ orderId: { $in: orderIds } }).lean(),
      OrderAssignment.find({ orderId: { $in: orderIds } }).populate('shopId', 'name code').sort({ createdAt: -1 }).lean(),
    ]);

    const enriched = orders.map((o) => ({
      ...o,
      items: items.filter((i) => String(i.orderId) === String(o._id)),
      assignmentHistory: assignments.filter((a) => String(a.orderId) === String(o._id)),
    }));

    return sendSuccess(res, enriched, 'Admin orders fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function adminAssignShop(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await assignOrderToShop({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId: req.body.shopId,
      adminUserId: req.user!.id,
      adminRole: req.user!.role,
    });
    return sendSuccess(res, result, 'Order manually assigned to shop');
  } catch (err) {
    next(err);
  }
}

// ==================== SHOP ROUTES ====================
export async function listShopOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.query.shopId as string) : req.scope!.shopId;
    if (!shopId) return next(new AppError('shopId required', 400, 'SHOP_REQUIRED'));

    const filter: Record<string, unknown> = {
      organizationId: req.scope!.organizationId,
      assignedShopId: shopId,
    };
    if (req.query.orderStatus) filter.orderStatus = req.query.orderStatus;
    if (req.query.fulfillmentType) filter.fulfillmentType = req.query.fulfillmentType;

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .populate('customerId', 'name phone')
        .populate('deliveryBoyId', 'name phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
    ]);

    const orderIds = orders.map((o) => o._id);
    const [items, deliveries] = await Promise.all([
      OrderItem.find({ orderId: { $in: orderIds } }).lean(),
      DeliveryAssignment.find({ orderId: { $in: orderIds } }).lean(),
    ]);

    const enriched = orders.map((o) => ({
      ...o,
      items: items.filter((i) => String(i.orderId) === String(o._id)),
      deliveryAssignment: deliveries.find((d) => String(d.orderId) === String(o._id)) || null,
    }));

    return sendSuccess(res, enriched, 'Shop orders fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function shopRespond(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId!;
    const order = await shopRespondToOrder({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId,
      userId: req.user!.id,
      userRole: req.user!.role,
      action: req.body.action,
      rejectionReason: req.body.rejectionReason,
    });
    return sendSuccess(res, order, `Order ${req.body.action.toLowerCase()}ed`);
  } catch (err) {
    next(err);
  }
}

export async function shopAssignDelivery(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId!;
    const result = await assignDeliveryBoyToOrder({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId,
      deliveryBoyId: req.body.deliveryBoyId,
      assignedBy: req.user!.id,
      userRole: req.user!.role,
    });
    return sendSuccess(res, result, 'Delivery boy assigned');
  } catch (err) {
    next(err);
  }
}

export async function shopConfirmCod(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId!;
    const result = await confirmCodDeliveryCollection({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId,
      staffUserId: req.user!.id,
      staffRole: req.user!.role,
      amountCollected: req.body.amountCollected,
    });
    return sendSuccess(res, result, 'COD cash collection confirmed into Cash Gala');
  } catch (err) {
    next(err);
  }
}

export async function shopMarkReadyForPickup(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId!;
    const order = await markOrderReadyForPickup({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId,
      staffUserId: req.user!.id,
      staffRole: req.user!.role,
    });
    return sendSuccess(res, order, 'Order marked ready for pickup');
  } catch (err) {
    next(err);
  }
}

export async function shopCompletePickup(req: Request, res: Response, next: NextFunction) {
  try {
    const shopId = req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId!;
    const order = await completeShopPickupWithOtp({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      shopId,
      staffUserId: req.user!.id,
      staffRole: req.user!.role,
      pickupOtp: req.body.pickupOtp,
    });
    return sendSuccess(res, order, 'Pickup verified via OTP and order completed');
  } catch (err) {
    next(err);
  }
}

// ==================== PAYMENT VERIFICATIONS ====================
export async function listPaymentVerifications(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.shopId = req.scope!.shopId;
    } else if (req.query.shopId) {
      filter.shopId = req.query.shopId;
    }
    if (req.query.status) filter.status = req.query.status;

    const rows = await PaymentVerification.find(filter)
      .populate('orderId', 'orderNumber totalAmount assignedShopId paymentStatus orderStatus')
      .populate('submittedBy', 'name phone')
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, rows);
  } catch (err) {
    next(err);
  }
}

export async function reviewUpiVerification(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await verifyUpiPayment({
      organizationId: req.scope!.organizationId,
      verificationId: String(req.params.id),
      reviewerUserId: req.user!.id,
      reviewerRole: req.user!.role,
      reviewerShopId: req.scope!.shopId,
      decision: req.body.decision,
      reviewNote: req.body.reviewNote,
    });
    return sendSuccess(res, result, `UPI payment ${req.body.decision.toLowerCase()}`);
  } catch (err) {
    next(err);
  }
}

// ==================== DELIVERY BOY ROUTES ====================
export async function listMyDeliveries(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      organizationId: req.scope!.organizationId,
      deliveryBoyId: req.user!.id,
    };
    if (req.query.status) filter.status = req.query.status;

    const assignments = await DeliveryAssignment.find(filter)
      .populate({
        path: 'orderId',
        populate: { path: 'customerId', select: 'name phone' },
      })
      .populate('shopId', 'name address phone')
      .sort({ createdAt: -1 })
      .lean();

    const orderIds = assignments.map((a) => (a.orderId as unknown as { _id: string })?._id).filter(Boolean);
    const items = await OrderItem.find({ orderId: { $in: orderIds } }).lean();

    const enriched = assignments.map((a) => {
      const ord = a.orderId as unknown as { _id: string } | null;
      return {
        ...a,
        items: ord ? items.filter((i) => String(i.orderId) === String(ord._id)) : [],
      };
    });

    return sendSuccess(res, enriched);
  } catch (err) {
    next(err);
  }
}

export async function updateMyDelivery(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await updateDeliveryProgress({
      organizationId: req.scope!.organizationId,
      assignmentId: String(req.params.assignmentId),
      deliveryBoyId: req.user!.id,
      ...req.body,
    });
    return sendSuccess(res, result, 'Delivery status updated');
  } catch (err) {
    next(err);
  }
}

export async function cancelOrderHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await cancelOrder({
      organizationId: req.scope!.organizationId,
      orderId: String(req.params.id),
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      customerId: req.user!.customerId,
      shopId: req.scope!.shopId,
      reason: req.body.reason,
    });
    return sendSuccess(res, order, 'Order cancelled and any stock reservations released');
  } catch (err) {
    next(err);
  }
}
