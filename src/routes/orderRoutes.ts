import { Router } from 'express';
import {
  adminAssignShop,
  assignDeliverySchema,
  assignShopSchema,
  cancelOrderHandler,
  cancelOrderSchema,
  createOrder,
  deliveryStatusSchema,
  getOrderDetail,
  listAdminOrders,
  listMyDeliveries,
  listMyOrders,
  listPaymentVerifications,
  listShopOrders,
  pickupOtpSchema,
  placeOrderSchema,
  reviewUpiVerification,
  shopAssignDelivery,
  shopCompletePickup,
  shopConfirmCod,
  shopMarkReadyForPickup,
  shopRespond,
  shopRespondSchema,
  submitUpiProof,
  updateMyDelivery,
  upiProofSchema,
  verifyUpiSchema,
} from '../controllers/orderController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

// Customer endpoints
router.post('/', authorizeRoles(ROLES.CUSTOMER), validateBody(placeOrderSchema), createOrder);
router.get('/my', authorizeRoles(ROLES.CUSTOMER), listMyOrders);
router.post('/:id/upi-proof', authorizeRoles(ROLES.CUSTOMER), validateBody(upiProofSchema), submitUpiProof);

// Admin Unassigned Queue & Manual Assignment
router.get('/admin', authorizeRoles(ROLES.SUPER_ADMIN), listAdminOrders);
router.post('/:id/assign-shop', authorizeRoles(ROLES.SUPER_ADMIN), validateBody(assignShopSchema), adminAssignShop);

// Shop Order Execution & Pickup
router.get('/shop', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF), listShopOrders);
router.post(
  '/:id/respond',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(shopRespondSchema),
  shopRespond
);
router.post(
  '/:id/assign-delivery',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(assignDeliverySchema),
  shopAssignDelivery
);
router.post(
  '/:id/confirm-cod',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  shopConfirmCod
);
router.post(
  '/:id/ready-for-pickup',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  shopMarkReadyForPickup
);
router.post(
  '/:id/complete-pickup',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(pickupOtpSchema),
  shopCompletePickup
);

// UPI Verifications
router.get(
  '/verifications/list',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listPaymentVerifications
);
router.post(
  '/verifications/:id/review',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(verifyUpiSchema),
  reviewUpiVerification
);

// Delivery Boy
router.get('/delivery/my', authorizeRoles(ROLES.DELIVERY_BOY), listMyDeliveries);
router.post(
  '/delivery/:assignmentId/status',
  authorizeRoles(ROLES.DELIVERY_BOY),
  validateBody(deliveryStatusSchema),
  updateMyDelivery
);

// Shared Order Detail & Cancellation
router.get('/:id', getOrderDetail);
router.post(
  '/:id/cancel',
  authorizeRoles(ROLES.CUSTOMER, ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(cancelOrderSchema),
  cancelOrderHandler
);

export default router;
