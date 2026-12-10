import mongoose from 'mongoose';
import {
  BusinessSettings,
  Customer,
  CustomerAddress,
  DeliveryAssignment,
  Invoice,
  Order,
  OrderAssignment,
  OrderItem,
  OrderStatusHistory,
  Payment,
  PaymentVerification,
  Product,
  Shop,
  User,
} from '../models';
import { emitToAdmins, emitToShop, emitToUser } from '../sockets/socket';
import { AppError } from '../utils/apiResponse';
import {
  DELIVERY_STATUS,
  GALA_TYPES,
  ORDER_PAYMENT_STATUS,
  ORDER_STATUS,
  ROLES,
} from '../utils/constants';
import { generateOtp } from '../utils/jwt';
import { generateUpiQrDataUrl } from '../utils/pdfGenerator';
import { runInTransaction } from '../utils/transaction';
import { createNotification, recordAuditLog } from './auditService';
import { recordGalaTransaction } from './galaService';
import {
  commitOrderReservations,
  releaseOrderReservations,
  reserveStockFEFO,
} from './inventoryService';

export async function placeOnlineOrder(params: {
  organizationId: string;
  userId: string;
  customerId: string;
  idempotencyKey?: string;
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  addressId?: string;
  deliveryAddress?: {
    fullName: string;
    phone: string;
    line1: string;
    line2?: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
  };
  paymentMethod: 'COD' | 'UPI';
  notes?: string;
  items: Array<{ productId: string; quantity: number }>;
}) {
  if (!params.items.length) {
    throw new AppError('Cart is empty', 400, 'EMPTY_CART');
  }

  return runInTransaction(async (session) => {
    if (params.idempotencyKey) {
      const existing = await Order.findOne({ idempotencyKey: params.idempotencyKey }).session(session || null);
      if (existing) {
        const items = await OrderItem.find({ orderId: existing._id }).session(session || null);
        return { order: existing, items, duplicatePrevented: true };
      }
    }

    const customer = await Customer.findOne({
      _id: params.customerId,
      organizationId: params.organizationId,
    }).session(session || null);
    if (!customer) {
      throw new AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND');
    }

    let addressSnapshot = params.deliveryAddress || null;
    if (params.fulfillmentType === 'DELIVERY') {
      if (params.addressId) {
        const addr = await CustomerAddress.findOne({
          _id: params.addressId,
          customerId: customer._id,
        }).session(session || null);
        if (!addr) {
          throw new AppError('Delivery address not found', 404, 'ADDRESS_NOT_FOUND');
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
        throw new AppError('Delivery address is required for home delivery', 400, 'ADDRESS_REQUIRED');
      }
    }

    const settings = await BusinessSettings.findOne({ organizationId: params.organizationId }).session(session || null);
    const taxEnabled = settings?.taxEnabled ?? true;

    let subtotal = 0;
    let taxAmount = 0;
    const itemRows: Array<{
      organizationId: string;
      productId: mongoose.Types.ObjectId;
      productName: string;
      unit: string;
      quantity: number;
      unitPrice: number;
      taxRate: number;
      taxAmount: number;
      totalAmount: number;
    }> = [];

    for (const line of params.items) {
      const product = await Product.findOne({
        _id: line.productId,
        organizationId: params.organizationId,
        isActive: true,
        isDeleted: false,
      }).session(session || null);

      if (!product) {
        throw new AppError(`Product unavailable: ${line.productId}`, 404, 'PRODUCT_NOT_FOUND');
      }

      const lineSubtotal = Number((product.defaultSellingPrice * line.quantity).toFixed(2));
      const rate = taxEnabled ? product.taxRate || 0 : 0;
      const lineTax = Number(((lineSubtotal * rate) / 100).toFixed(2));
      const lineTotal = Number((lineSubtotal + lineTax).toFixed(2));

      subtotal += lineSubtotal;
      taxAmount += lineTax;

      itemRows.push({
        organizationId: params.organizationId,
        productId: product._id as mongoose.Types.ObjectId,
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
      throw new AppError(`Minimum order amount is ₹${minOrderAmount}`, 400, 'MIN_ORDER_NOT_MET');
    }

    let deliveryCharge = 0;
    if (params.fulfillmentType === 'DELIVERY') {
      const freeThreshold = settings?.freeDeliveryThreshold ?? 500;
      deliveryCharge = subtotal >= freeThreshold ? 0 : settings?.defaultDeliveryCharge ?? 20;
    }

    const totalAmount = Number((subtotal + taxAmount + deliveryCharge).toFixed(2));
    const orderNumber = `ORD-${Date.now().toString().slice(-7)}${Math.floor(10 + Math.random() * 89)}`;

    // IMPORTANT BUSINESS RULE: assignedShopId MUST remain null so it goes to Admin Unassigned Queue
    const [order] = await Order.create(
      [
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
          paymentStatus:
            params.paymentMethod === 'UPI' ? ORDER_PAYMENT_STATUS.PENDING : ORDER_PAYMENT_STATUS.UNPAID,
          orderStatus: ORDER_STATUS.PLACED,
          notes: params.notes || '',
        },
      ],
      session ? { session } : undefined
    );

    const savedItems = await OrderItem.insertMany(
      itemRows.map((row) => ({ ...row, orderId: order._id })),
      { session: session || undefined }
    );

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: '',
          toStatus: ORDER_STATUS.PLACED,
          changedBy: params.userId,
          role: ROLES.CUSTOMER,
          note: 'Order placed online and queued for Super Admin shop assignment',
        },
      ],
      session ? { session } : undefined
    );

    let upiDetails = null;
    if (params.paymentMethod === 'UPI') {
      const upiId = settings?.upiId || 'suddhantadairy@upi';
      const payeeName = settings?.upiDisplayName || 'Suddhanta Dairy';
      upiDetails = await generateUpiQrDataUrl({
        upiId,
        payeeName,
        amount: totalAmount,
        transactionNote: `Order ${orderNumber}`,
      });
    }

    emitToAdmins(params.organizationId, 'order:new_unassigned', {
      orderId: order._id,
      orderNumber,
      totalAmount,
      fulfillmentType: params.fulfillmentType,
    });

    await createNotification({
      organizationId: params.organizationId,
      targetRole: ROLES.SUPER_ADMIN,
      title: 'New Unassigned Online Order',
      message: `Order ${orderNumber} (₹${totalAmount}) needs manual Shop assignment.`,
      type: 'ORDER',
      referenceType: 'ORDER',
      referenceId: String(order._id),
    });

    return { order, items: savedItems, upiDetails, duplicatePrevented: false };
  });
}

export async function assignOrderToShop(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  adminUserId: string;
  adminRole: string;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
    }).session(session || null);
    if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

    if (
      order.orderStatus !== ORDER_STATUS.PLACED &&
      order.orderStatus !== ORDER_STATUS.REJECTED &&
      order.orderStatus !== ORDER_STATUS.ASSIGNED
    ) {
      throw new AppError(`Cannot assign order in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
    }

    const shop = await Shop.findOne({
      _id: params.shopId,
      organizationId: params.organizationId,
      isActive: true,
      isDeleted: false,
    }).session(session || null);
    if (!shop) throw new AppError('Selected shop not found or inactive', 404, 'SHOP_NOT_FOUND');

    // Mark previous pending assignments as REASSIGNED
    await OrderAssignment.updateMany(
      { orderId: order._id, status: 'PENDING_ACCEPTANCE' },
      { $set: { status: 'REASSIGNED' } },
      session ? { session } : undefined
    );

    const prevStatus = order.orderStatus;
    order.assignedShopId = shop._id as mongoose.Types.ObjectId;
    order.orderStatus = ORDER_STATUS.ASSIGNED;
    await order.save(session ? { session } : undefined);

    const [assignment] = await OrderAssignment.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          shopId: shop._id,
          assignedBy: params.adminUserId,
          assignedAt: new Date(),
          status: 'PENDING_ACCEPTANCE',
        },
      ],
      session ? { session } : undefined
    );

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: prevStatus,
          toStatus: ORDER_STATUS.ASSIGNED,
          changedBy: params.adminUserId,
          role: params.adminRole,
          note: `Manually assigned to Shop ${shop.name}`,
        },
      ],
      session ? { session } : undefined
    );

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.adminUserId,
        actorRole: params.adminRole,
        shopId: String(shop._id),
        action: 'ASSIGN_ONLINE_ORDER',
        entityType: 'Order',
        entityId: String(order._id),
        afterData: { orderNumber: order.orderNumber, shopId: shop._id, shopName: shop.name },
      },
      session
    );

    emitToShop(String(shop._id), 'order:assigned', {
      orderId: order._id,
      orderNumber: order.orderNumber,
      totalAmount: order.totalAmount,
    });

    await createNotification({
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

export async function shopRespondToOrder(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  userId: string;
  userRole: string;
  action: 'ACCEPT' | 'REJECT';
  rejectionReason?: string;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      assignedShopId: params.shopId,
    }).session(session || null);

    if (!order) {
      throw new AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
    }
    if (order.orderStatus !== ORDER_STATUS.ASSIGNED) {
      throw new AppError(`Order cannot be responded to in status ${order.orderStatus}`, 400, 'INVALID_ORDER_STATUS');
    }

    const assignment = await OrderAssignment.findOne({
      orderId: order._id,
      shopId: params.shopId,
      status: 'PENDING_ACCEPTANCE',
    }).session(session || null);

    if (params.action === 'ACCEPT') {
      const items = await OrderItem.find({ orderId: order._id }).session(session || null);
      for (const item of items) {
        await reserveStockFEFO(
          {
            organizationId: params.organizationId,
            shopId: params.shopId,
            orderId: String(order._id),
            productId: String(item.productId),
            quantity: item.quantity,
            createdBy: params.userId,
          },
          session
        );
      }

      if (assignment) {
        assignment.status = 'ACCEPTED';
        assignment.respondedBy = new mongoose.Types.ObjectId(params.userId);
        assignment.respondedAt = new Date();
        await assignment.save(session ? { session } : undefined);
      }

      order.orderStatus = ORDER_STATUS.ACCEPTED;
      if (order.fulfillmentType === 'PICKUP') {
        order.pickupOtp = generateOtp(6);
      } else {
        order.deliveryOtp = generateOtp(6);
      }
      await order.save(session ? { session } : undefined);

      await OrderStatusHistory.create(
        [
          {
            organizationId: params.organizationId,
            orderId: order._id,
            fromStatus: ORDER_STATUS.ASSIGNED,
            toStatus: ORDER_STATUS.ACCEPTED,
            changedBy: params.userId,
            role: params.userRole,
            note: 'Shop accepted order and reserved inventory',
          },
        ],
        session ? { session } : undefined
      );

      if (order.customerUserId) {
        emitToUser(String(order.customerUserId), 'order:status_updated', {
          orderId: order._id,
          orderStatus: order.orderStatus,
        });
      }

      return order;
    }

    // REJECT: Return order to Admin's Unassigned Queue!
    if (!params.rejectionReason?.trim()) {
      throw new AppError('Rejection reason is required', 400, 'REJECTION_REASON_REQUIRED');
    }

    if (assignment) {
      assignment.status = 'REJECTED';
      assignment.respondedBy = new mongoose.Types.ObjectId(params.userId);
      assignment.respondedAt = new Date();
      assignment.rejectionReason = params.rejectionReason.trim();
      await assignment.save(session ? { session } : undefined);
    }

    order.assignedShopId = null;
    order.orderStatus = ORDER_STATUS.PLACED;
    await order.save(session ? { session } : undefined);

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: ORDER_STATUS.ASSIGNED,
          toStatus: ORDER_STATUS.PLACED,
          changedBy: params.userId,
          role: params.userRole,
          note: `Rejected by shop (${params.rejectionReason.trim()}); returned to unassigned queue`,
        },
      ],
      session ? { session } : undefined
    );

    emitToAdmins(params.organizationId, 'order:returned_unassigned', {
      orderId: order._id,
      orderNumber: order.orderNumber,
      reason: params.rejectionReason.trim(),
    });

    await createNotification({
      organizationId: params.organizationId,
      targetRole: ROLES.SUPER_ADMIN,
      title: 'Order Returned to Unassigned Queue',
      message: `Order ${order.orderNumber} was rejected by shop: ${params.rejectionReason.trim()}`,
      type: 'WARNING',
      referenceType: 'ORDER',
      referenceId: String(order._id),
    });

    return order;
  });
}

export async function submitUpiPaymentProof(params: {
  organizationId: string;
  orderId: string;
  customerId: string;
  userId: string;
  utrNumber: string;
  submittedAmount?: number;
  screenshotUrl?: string;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      customerId: params.customerId,
    }).session(session || null);

    if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
    if (order.paymentMethod !== 'UPI') {
      throw new AppError('This order is not a UPI order', 400, 'INVALID_PAYMENT_METHOD');
    }
    if (order.paymentStatus === ORDER_PAYMENT_STATUS.VERIFIED || order.paymentStatus === ORDER_PAYMENT_STATUS.PAID) {
      throw new AppError('Payment is already verified', 400, 'ALREADY_VERIFIED');
    }

    const settings = await BusinessSettings.findOne({ organizationId: params.organizationId }).session(session || null);
    let shopUpiId = settings?.upiId || 'suddhantadairy@upi';
    if (order.assignedShopId) {
      const shop = await Shop.findById(order.assignedShopId).session(session || null);
      if (shop?.upiId) shopUpiId = shop.upiId;
    }

    const [verification] = await PaymentVerification.create(
      [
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
      ],
      session ? { session } : undefined
    );

    // IMPORTANT: Never mark payment as PAID/VERIFIED on submission!
    order.paymentStatus = ORDER_PAYMENT_STATUS.SUBMITTED;
    await order.save(session ? { session } : undefined);

    return { order, verification };
  });
}

export async function verifyUpiPayment(params: {
  organizationId: string;
  verificationId: string;
  reviewerUserId: string;
  reviewerRole: string;
  reviewerShopId?: string | null;
  decision: 'VERIFIED' | 'REJECTED';
  reviewNote?: string;
}) {
  return runInTransaction(async (session) => {
    const verification = await PaymentVerification.findOne({
      _id: params.verificationId,
      organizationId: params.organizationId,
    }).session(session || null);

    if (!verification) {
      throw new AppError('Payment verification record not found', 404, 'VERIFICATION_NOT_FOUND');
    }
    if (verification.status !== 'SUBMITTED') {
      throw new AppError(`Payment proof already ${verification.status}`, 400, 'ALREADY_REVIEWED');
    }

    const order = await Order.findById(verification.orderId).session(session || null);
    if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

    if (
      params.reviewerRole !== ROLES.SUPER_ADMIN &&
      String(order.assignedShopId) !== String(params.reviewerShopId)
    ) {
      throw new AppError('You can only verify payments for your assigned shop orders', 403, 'FORBIDDEN');
    }

    verification.status = params.decision;
    verification.reviewedBy = new mongoose.Types.ObjectId(params.reviewerUserId);
    verification.reviewedAt = new Date();
    verification.reviewNote = params.reviewNote || '';

    if (params.decision === 'REJECTED') {
      await verification.save(session ? { session } : undefined);
      order.paymentStatus = ORDER_PAYMENT_STATUS.REJECTED;
      await order.save(session ? { session } : undefined);
      return { verification, order };
    }

    if (!order.assignedShopId) {
      throw new AppError(
        'Order must be assigned to a Shop before verifying UPI payment into Shop Online Gala',
        400,
        'SHOP_ASSIGNMENT_REQUIRED'
      );
    }

    const idempotencyKey = `UPI_ORDER:${order._id}`;
    let payment = await Payment.findOne({
      organizationId: params.organizationId,
      idempotencyKey,
    }).session(session || null);

    if (!payment) {
      const [createdPayment] = await Payment.create(
        [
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
            galaType: GALA_TYPES.ONLINE_GALA,
            utrNumber: verification.utrNumber,
            screenshotUrl: verification.screenshotUrl,
            verifiedBy: params.reviewerUserId,
            verifiedAt: new Date(),
            notes: `Verified UPI payment for Order ${order.orderNumber}`,
            createdBy: params.reviewerUserId,
          },
        ],
        session ? { session } : undefined
      );
      payment = createdPayment;

      await recordGalaTransaction(
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: String(order.assignedShopId),
          accountType: GALA_TYPES.ONLINE_GALA,
          idempotencyKey: `GALA:${idempotencyKey}`,
          transactionType: 'ORDER_PAYMENT_IN',
          direction: 'IN',
          amount: verification.expectedAmount,
          referenceType: 'ORDER',
          referenceId: String(order._id),
          reason: `UPI Payment Verified (${order.orderNumber}, UTR: ${verification.utrNumber})`,
          createdBy: params.reviewerUserId,
        },
        session
      );
    }

    verification.paymentId = payment._id as mongoose.Types.ObjectId;
    await verification.save(session ? { session } : undefined);

    order.paymentStatus = ORDER_PAYMENT_STATUS.VERIFIED;
    await order.save(session ? { session } : undefined);

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.reviewerUserId,
        actorRole: params.reviewerRole,
        shopId: String(order.assignedShopId),
        action: 'VERIFY_UPI_PAYMENT',
        entityType: 'Order',
        entityId: String(order._id),
        afterData: { utrNumber: verification.utrNumber, amount: verification.expectedAmount },
      },
      session
    );

    return { verification, order, payment };
  });
}

export async function assignDeliveryBoyToOrder(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  deliveryBoyId: string;
  assignedBy: string;
  userRole: string;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      assignedShopId: params.shopId,
    }).session(session || null);
    if (!order) throw new AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
    if (order.fulfillmentType !== 'DELIVERY') {
      throw new AppError('Cannot assign delivery boy to a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
    }
    if (![ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING].includes(order.orderStatus as typeof ORDER_STATUS.ACCEPTED)) {
      throw new AppError(`Order must be ACCEPTED or PREPARING first`, 400, 'INVALID_ORDER_STATUS');
    }

    const deliveryUser = await User.findOne({
      _id: params.deliveryBoyId,
      organizationId: params.organizationId,
      role: ROLES.DELIVERY_BOY,
      isActive: true,
    }).session(session || null);
    if (!deliveryUser) throw new AppError('Delivery boy not found or inactive', 404, 'DELIVERY_BOY_NOT_FOUND');

    let deliveryAssignment = await DeliveryAssignment.findOne({ orderId: order._id }).session(session || null);
    if (!deliveryAssignment) {
      const [created] = await DeliveryAssignment.create(
        [
          {
            organizationId: params.organizationId,
            orderId: order._id,
            shopId: params.shopId,
            deliveryBoyId: deliveryUser._id,
            assignedBy: params.assignedBy,
            status: DELIVERY_STATUS.ASSIGNED,
            codAmountToCollect: order.paymentMethod === 'COD' ? order.totalAmount : 0,
          },
        ],
        session ? { session } : undefined
      );
      deliveryAssignment = created;
    } else {
      deliveryAssignment.deliveryBoyId = deliveryUser._id as mongoose.Types.ObjectId;
      deliveryAssignment.status = DELIVERY_STATUS.ASSIGNED;
      await deliveryAssignment.save(session ? { session } : undefined);
    }

    order.deliveryBoyId = deliveryUser._id as mongoose.Types.ObjectId;
    if (order.orderStatus === ORDER_STATUS.ACCEPTED) {
      order.orderStatus = ORDER_STATUS.PREPARING;
    }
    await order.save(session ? { session } : undefined);

    emitToUser(String(deliveryUser._id), 'delivery:assigned', {
      orderId: order._id,
      orderNumber: order.orderNumber,
    });

    await createNotification({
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

export async function updateDeliveryProgress(params: {
  organizationId: string;
  assignmentId: string;
  deliveryBoyId: string;
  status: (typeof DELIVERY_STATUS)[keyof typeof DELIVERY_STATUS];
  deliveryOtp?: string;
  codAmountCollected?: number;
  failureReason?: string;
  notes?: string;
}) {
  return runInTransaction(async (session) => {
    const assignment = await DeliveryAssignment.findOne({
      _id: params.assignmentId,
      organizationId: params.organizationId,
      deliveryBoyId: params.deliveryBoyId,
    }).session(session || null);

    if (!assignment) throw new AppError('Delivery assignment not found', 404, 'DELIVERY_NOT_FOUND');

    const order = await Order.findById(assignment.orderId).session(session || null);
    if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

    assignment.status = params.status;
    if (params.notes) assignment.notes = params.notes;

    const prevOrderStatus = order.orderStatus;

    if (params.status === DELIVERY_STATUS.PICKED_UP) {
      assignment.pickedUpAt = new Date();
    } else if (params.status === DELIVERY_STATUS.OUT_FOR_DELIVERY) {
      order.orderStatus = ORDER_STATUS.OUT_FOR_DELIVERY;
    } else if (params.status === DELIVERY_STATUS.DELIVERED) {
      if (order.deliveryOtp && params.deliveryOtp !== order.deliveryOtp) {
        throw new AppError('Invalid delivery OTP', 400, 'INVALID_OTP');
      }
      if (order.paymentMethod === 'UPI' && order.paymentStatus !== ORDER_PAYMENT_STATUS.VERIFIED && order.paymentStatus !== ORDER_PAYMENT_STATUS.PAID) {
        throw new AppError('UPI payment must be verified before marking order as delivered', 400, 'UPI_NOT_VERIFIED');
      }

      assignment.otpVerified = true;
      assignment.deliveredAt = new Date();
      if (order.paymentMethod === 'COD') {
        assignment.codAmountCollected = params.codAmountCollected ?? order.totalAmount;
      }

      await commitOrderReservations(
        {
          organizationId: params.organizationId,
          orderId: String(order._id),
          createdBy: params.deliveryBoyId,
        },
        session
      );

      order.orderStatus = ORDER_STATUS.DELIVERED;
      order.completedAt = new Date();

      // Auto-create Invoice on delivery
      await createOrderInvoiceIfMissing(order, session);
    } else if (params.status === DELIVERY_STATUS.FAILED || params.status === DELIVERY_STATUS.RETURNED) {
      assignment.failureReason = params.failureReason || 'Delivery failed';
    }

    await assignment.save(session ? { session } : undefined);
    await order.save(session ? { session } : undefined);

    if (order.orderStatus !== prevOrderStatus) {
      await OrderStatusHistory.create(
        [
          {
            organizationId: params.organizationId,
            orderId: order._id,
            fromStatus: prevOrderStatus,
            toStatus: order.orderStatus,
            changedBy: params.deliveryBoyId,
            role: ROLES.DELIVERY_BOY,
            note: `Delivery status updated to ${params.status}`,
          },
        ],
        session ? { session } : undefined
      );
    }

    return { assignment, order };
  });
}

export async function confirmCodDeliveryCollection(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  staffUserId: string;
  staffRole: string;
  amountCollected?: number;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      assignedShopId: params.shopId,
    }).session(session || null);
    if (!order) throw new AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
    if (order.paymentMethod !== 'COD') {
      throw new AppError('Order payment method is not COD', 400, 'NOT_COD_ORDER');
    }

    const amount = params.amountCollected ?? order.totalAmount;
    const idempotencyKey = `COD_ORDER:${order._id}`;

    const existing = await Payment.findOne({
      organizationId: params.organizationId,
      idempotencyKey,
    }).session(session || null);
    if (existing) {
      return { order, payment: existing, duplicatePrevented: true };
    }

    const [payment] = await Payment.create(
      [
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
          galaType: GALA_TYPES.CASH_GALA,
          collectedBy: order.deliveryBoyId || params.staffUserId,
          verifiedBy: params.staffUserId,
          verifiedAt: new Date(),
          notes: `COD cash collected & confirmed for ${order.orderNumber}`,
          createdBy: params.staffUserId,
        },
      ],
      session ? { session } : undefined
    );

    await recordGalaTransaction(
      {
        organizationId: params.organizationId,
        locationType: 'SHOP',
        shopId: params.shopId,
        accountType: GALA_TYPES.CASH_GALA,
        idempotencyKey: `GALA:${idempotencyKey}`,
        transactionType: 'ORDER_PAYMENT_IN',
        direction: 'IN',
        amount,
        referenceType: 'ORDER',
        referenceId: String(order._id),
        reason: `COD Collection for Order ${order.orderNumber}`,
        createdBy: params.staffUserId,
      },
      session
    );

    order.paymentStatus = ORDER_PAYMENT_STATUS.PAID;
    if (order.orderStatus === ORDER_STATUS.DELIVERED) {
      order.orderStatus = ORDER_STATUS.COMPLETED;
    }
    await order.save(session ? { session } : undefined);

    await DeliveryAssignment.updateOne(
      { orderId: order._id },
      {
        $set: {
          codAmountCollected: amount,
          codConfirmedByShop: true,
          codConfirmedBy: params.staffUserId,
        },
      },
      session ? { session } : undefined
    );

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.staffUserId,
        actorRole: params.staffRole,
        shopId: params.shopId,
        action: 'CONFIRM_COD_COLLECTION',
        entityType: 'Order',
        entityId: String(order._id),
        afterData: { amount },
      },
      session
    );

    return { order, payment, duplicatePrevented: false };
  });
}

export async function markOrderReadyForPickup(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  staffUserId: string;
  staffRole: string;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      assignedShopId: params.shopId,
    }).session(session || null);
    if (!order) throw new AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
    if (order.fulfillmentType !== 'PICKUP') {
      throw new AppError('Order is not a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
    }

    const prevStatus = order.orderStatus;
    if (!order.pickupOtp) order.pickupOtp = generateOtp(6);
    order.orderStatus = ORDER_STATUS.READY_FOR_PICKUP;
    await order.save(session ? { session } : undefined);

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: prevStatus,
          toStatus: ORDER_STATUS.READY_FOR_PICKUP,
          changedBy: params.staffUserId,
          role: params.staffRole,
          note: 'Order prepared and ready for customer shop pickup',
        },
      ],
      session ? { session } : undefined
    );

    if (order.customerUserId) {
      await createNotification({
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

export async function completeShopPickupWithOtp(params: {
  organizationId: string;
  orderId: string;
  shopId: string;
  staffUserId: string;
  staffRole: string;
  pickupOtp: string;
  cashCollectedAtPickup?: boolean;
}) {
  return runInTransaction(async (session) => {
    const order = await Order.findOne({
      _id: params.orderId,
      organizationId: params.organizationId,
      assignedShopId: params.shopId,
    }).session(session || null);
    if (!order) throw new AppError('Order not found for this shop', 404, 'ORDER_NOT_FOUND');
    if (order.fulfillmentType !== 'PICKUP') {
      throw new AppError('Order is not a Shop Pickup order', 400, 'INVALID_FULFILLMENT');
    }
    if (order.orderStatus !== ORDER_STATUS.READY_FOR_PICKUP) {
      throw new AppError('Order must be READY_FOR_PICKUP before OTP verification', 400, 'INVALID_ORDER_STATUS');
    }
    if (order.pickupOtp !== params.pickupOtp.trim()) {
      throw new AppError('Invalid Pickup OTP', 400, 'INVALID_OTP');
    }

    if (order.paymentMethod === 'UPI' && order.paymentStatus !== ORDER_PAYMENT_STATUS.VERIFIED && order.paymentStatus !== ORDER_PAYMENT_STATUS.PAID) {
      throw new AppError('UPI payment must be verified before completing pickup', 400, 'UPI_NOT_VERIFIED');
    }

    await commitOrderReservations(
      {
        organizationId: params.organizationId,
        orderId: String(order._id),
        createdBy: params.staffUserId,
      },
      session
    );

    if (order.paymentMethod === 'COD' && order.paymentStatus !== ORDER_PAYMENT_STATUS.PAID) {
      const idempotencyKey = `PICKUP_COD:${order._id}`;
      const existing = await Payment.findOne({ organizationId: params.organizationId, idempotencyKey }).session(
        session || null
      );
      if (!existing) {
        await Payment.create(
          [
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
              galaType: GALA_TYPES.CASH_GALA,
              collectedBy: params.staffUserId,
              verifiedBy: params.staffUserId,
              verifiedAt: new Date(),
              notes: `Cash collected at shop pickup for ${order.orderNumber}`,
              createdBy: params.staffUserId,
            },
          ],
          session ? { session } : undefined
        );
        await recordGalaTransaction(
          {
            organizationId: params.organizationId,
            locationType: 'SHOP',
            shopId: params.shopId,
            accountType: GALA_TYPES.CASH_GALA,
            idempotencyKey: `GALA:${idempotencyKey}`,
            transactionType: 'ORDER_PAYMENT_IN',
            direction: 'IN',
            amount: order.totalAmount,
            referenceType: 'ORDER',
            referenceId: String(order._id),
            reason: `Shop Pickup Cash Collection (${order.orderNumber})`,
            createdBy: params.staffUserId,
          },
          session
        );
      }
      order.paymentStatus = ORDER_PAYMENT_STATUS.PAID;
    }

    const prevStatus = order.orderStatus;
    order.orderStatus = ORDER_STATUS.COMPLETED;
    order.completedAt = new Date();
    await order.save(session ? { session } : undefined);

    await createOrderInvoiceIfMissing(order, session);

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: prevStatus,
          toStatus: ORDER_STATUS.COMPLETED,
          changedBy: params.staffUserId,
          role: params.staffRole,
          note: 'Shop pickup completed and verified via OTP',
        },
      ],
      session ? { session } : undefined
    );

    return order;
  });
}

export async function cancelOrder(params: {
  organizationId: string;
  orderId: string;
  actorUserId: string;
  actorRole: string;
  customerId?: string | null;
  shopId?: string | null;
  reason: string;
}) {
  return runInTransaction(async (session) => {
    const query: Record<string, unknown> = {
      _id: params.orderId,
      organizationId: params.organizationId,
    };
    if (params.actorRole === ROLES.CUSTOMER && params.customerId) {
      query.customerId = params.customerId;
    } else if (
      (params.actorRole === ROLES.SHOP_ADMIN || params.actorRole === ROLES.SHOP_STAFF) &&
      params.shopId
    ) {
      query.assignedShopId = params.shopId;
    }

    const order = await Order.findOne(query).session(session || null);
    if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

    if ([ORDER_STATUS.DELIVERED, ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED].includes(order.orderStatus as typeof ORDER_STATUS.CANCELLED)) {
      throw new AppError(`Order cannot be cancelled in status ${order.orderStatus}`, 400, 'CANNOT_CANCEL');
    }

    await releaseOrderReservations(
      {
        organizationId: params.organizationId,
        orderId: String(order._id),
        createdBy: params.actorUserId,
        reason: `Order cancelled: ${params.reason}`,
      },
      session
    );

    const prevStatus = order.orderStatus;
    order.orderStatus = ORDER_STATUS.CANCELLED;
    order.cancellationReason = params.reason;
    order.cancelledBy = new mongoose.Types.ObjectId(params.actorUserId);
    await order.save(session ? { session } : undefined);

    await OrderStatusHistory.create(
      [
        {
          organizationId: params.organizationId,
          orderId: order._id,
          fromStatus: prevStatus,
          toStatus: ORDER_STATUS.CANCELLED,
          changedBy: params.actorUserId,
          role: params.actorRole,
          note: params.reason,
        },
      ],
      session ? { session } : undefined
    );

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        shopId: order.assignedShopId ? String(order.assignedShopId) : null,
        action: 'CANCEL_ONLINE_ORDER',
        entityType: 'Order',
        entityId: String(order._id),
        afterData: { reason: params.reason },
      },
      session
    );

    return order;
  });
}

async function createOrderInvoiceIfMissing(order: InstanceType<typeof Order>, session?: mongoose.ClientSession | null) {
  if (!order.assignedShopId) return;
  const existing = await Invoice.findOne({ orderId: order._id }).session(session || null);
  if (existing) return;

  const items = await OrderItem.find({ orderId: order._id }).session(session || null);
  const customer = await Customer.findById(order.customerId).session(session || null);

  await Invoice.create(
    [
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
        paidAmount: order.paymentStatus === ORDER_PAYMENT_STATUS.PAID || order.paymentStatus === ORDER_PAYMENT_STATUS.VERIFIED ? order.totalAmount : 0,
        paymentMethod: order.paymentMethod,
        issuedAt: new Date(),
      },
    ],
    session ? { session } : undefined
  );
}
