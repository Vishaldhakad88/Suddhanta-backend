"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const adminController_1 = require("../controllers/adminController");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate, auth_1.enforceLocationScope);
// Plants
router.get('/plants', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), adminController_1.listPlants);
router.post('/plants', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.createPlantSchema), adminController_1.createPlant);
router.patch('/plants/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.updatePlantSchema), adminController_1.updatePlant);
router.patch('/plants/:id/status', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.toggleLocationStatusSchema), adminController_1.togglePlantStatus);
router.delete('/plants/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), adminController_1.deletePlant);
// Shops
router.get('/shops', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF), adminController_1.listShops);
router.post('/shops', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.createShopSchema), adminController_1.createShop);
router.patch('/shops/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.updateShopSchema), adminController_1.updateShop);
router.patch('/shops/:id/status', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.toggleLocationStatusSchema), adminController_1.toggleShopStatus);
router.delete('/shops/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), adminController_1.deleteShop);
router.get('/shops/:shopId/inspect', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), adminController_1.inspectShopOverview);
// Staff & Users
router.get('/users', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_ADMIN), adminController_1.listUsers);
router.post('/users', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.PLANT_ADMIN), (0, validate_1.validateBody)(adminController_1.createStaffUserSchema), adminController_1.createStaffUser);
router.patch('/users/:id/status', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.PLANT_ADMIN), (0, validate_1.validateBody)(adminController_1.toggleLocationStatusSchema), adminController_1.toggleUserStatus);
router.delete('/users/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.PLANT_ADMIN), adminController_1.deleteUser);
router.patch('/users/:id/password', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.PLANT_ADMIN), (0, validate_1.validateBody)(adminController_1.resetUserPasswordSchema), adminController_1.resetUserPassword);
// Settings & Audit Logs
router.get('/settings', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.PLANT_ADMIN), adminController_1.getBusinessSettings);
router.put('/settings', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(adminController_1.updateBusinessSettingsSchema), adminController_1.updateBusinessSettings);
router.get('/audit-logs', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), adminController_1.listAuditLogs);
exports.default = router;
