import { Router } from 'express';
import {
  createPlant,
  createPlantSchema,
  createShop,
  createShopSchema,
  createStaffUser,
  createStaffUserSchema,
  getBusinessSettings,
  inspectShopOverview,
  listAuditLogs,
  listPlants,
  listShops,
  listUsers,
  toggleUserStatus,
  updateBusinessSettings,
  updatePlant,
  updateShop,
} from '../controllers/adminController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

// Plants
router.get('/plants', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF), listPlants);
router.post('/plants', authorizeRoles(ROLES.SUPER_ADMIN), validateBody(createPlantSchema), createPlant);
router.patch('/plants/:id', authorizeRoles(ROLES.SUPER_ADMIN), updatePlant);

// Shops
router.get('/shops', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF), listShops);
router.post('/shops', authorizeRoles(ROLES.SUPER_ADMIN), validateBody(createShopSchema), createShop);
router.patch('/shops/:id', authorizeRoles(ROLES.SUPER_ADMIN), updateShop);
router.get('/shops/:shopId/inspect', authorizeRoles(ROLES.SUPER_ADMIN), inspectShopOverview);

// Staff & Users
router.get('/users', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.PLANT_ADMIN), listUsers);
router.post(
  '/users',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.PLANT_ADMIN),
  validateBody(createStaffUserSchema),
  createStaffUser
);
router.patch('/users/:id/status', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.PLANT_ADMIN), toggleUserStatus);

// Settings & Audit Logs
router.get('/settings', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.PLANT_ADMIN), getBusinessSettings);
router.put('/settings', authorizeRoles(ROLES.SUPER_ADMIN), updateBusinessSettings);
router.get('/audit-logs', authorizeRoles(ROLES.SUPER_ADMIN), listAuditLogs);

export default router;
