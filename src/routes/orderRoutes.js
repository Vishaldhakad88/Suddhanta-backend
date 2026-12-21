"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const orderController_1 = require("../controllers/orderController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate, auth_1.enforceLocationScope);
// Customer endpoints
router.post('/', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), (0, validate_1.validateBody)(orderController_1.placeOrderSchema), orderController_1.createOrder);
router.get('/my', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), orderController_1.listMyOrders);
router.post('/:id/upi-proof', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), (0, validate_1.validateBody)(orderController_1.upiProofSchema), orderController_1.submitUpiProof);
// Admin Unassigned Queue & Manual Assignment
router.get('/admin', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), orderController_1.listAdminOrders);
router.post('/:id/assign-shop', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(orderController_1.assignShopSchema), orderController_1.adminAssignShop);
// Shop & Plant Order Pool, Execution & Pickup
router.get('/shop', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), orderController_1.listShopOrders);
router.get('/delivery-boys', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), orderController_1.listOrgDeliveryBoys);
router.post('/:id/respond', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.shopRespondSchema), orderController_1.shopRespond);
router.post('/:id/assign-delivery', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.assignDeliverySchema), orderController_1.shopAssignDelivery);
router.post('/:id/confirm-cod', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.confirmCodSchema), orderController_1.shopConfirmCod);
router.post('/:id/ready-for-pickup', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), orderController_1.shopMarkReadyForPickup);
router.post('/:id/complete-pickup', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.pickupOtpSchema), orderController_1.shopCompletePickup);
// UPI Verifications
router.get('/verifications/list', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), orderController_1.listPaymentVerifications);
router.post('/verifications/:id/review', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.verifyUpiSchema), orderController_1.reviewUpiVerification);
// Delivery Boy
router.get('/delivery/my', (0, auth_1.authorizeRoles)(constants_1.ROLES.DELIVERY_BOY), orderController_1.listMyDeliveries);
router.post('/delivery/:assignmentId/status', (0, auth_1.authorizeRoles)(constants_1.ROLES.DELIVERY_BOY), (0, validate_1.validateBody)(orderController_1.deliveryStatusSchema), orderController_1.updateMyDelivery);
// Shared Order Detail & Cancellation
router.get('/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER, constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF, constants_1.ROLES.DELIVERY_BOY), orderController_1.getOrderDetail);
router.post('/:id/cancel', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER, constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(orderController_1.cancelOrderSchema), orderController_1.cancelOrderHandler);
exports.default = router;
