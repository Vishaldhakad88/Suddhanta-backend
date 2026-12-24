"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const customerController_1 = require("../controllers/customerController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate, auth_1.enforceLocationScope);
// Online Customer self-service routes
router.get('/me/addresses', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), customerController_1.getMyAddresses);
router.post('/me/addresses', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), (0, validate_1.validateBody)(customerController_1.addressSchema), customerController_1.createMyAddress);
router.delete('/me/addresses/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), customerController_1.deleteMyAddress);
router.get('/me/payments', (0, auth_1.authorizeRoles)(constants_1.ROLES.CUSTOMER), customerController_1.getMyPayments);
// Shop / Plant / Super Admin customer & monthly ledger routes
router.get('/', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.listCustomers);
router.get('/ledger/pdf', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.downloadAllCustomersLedgerPdf);
router.post('/', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(customerController_1.createCustomerSchema), customerController_1.createShopCustomer);
router.get('/:id/ledger', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.getCustomerLedger);
router.get('/:id/ledger/pdf', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.downloadLedgerPdf);
router.post('/:id/pay', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), (0, validate_1.validateBody)(customerController_1.collectPaymentSchema), customerController_1.collectCustomerPayment);
router.delete('/:id/ledger/:entryId', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.deleteCustomerLedgerEntry);
router.delete('/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), customerController_1.deleteShopCustomer);
exports.default = router;
