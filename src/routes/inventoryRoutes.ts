import { Router } from 'express';
import {
  adjustStock,
  adjustStockSchema,
  dispatchTransfer,
  dispatchTransferSchema,
  getInventoryAlerts,
  listInventory,
  listStockMovements,
  listTransfers,
  receiveTransfer,
  receiveTransferSchema,
} from '../controllers/inventoryController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listInventory
);
router.get(
  '/movements',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listStockMovements
);
router.get(
  '/alerts',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getInventoryAlerts
);
router.post(
  '/adjust',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(adjustStockSchema),
  adjustStock
);

router.get(
  '/transfers',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listTransfers
);
router.post(
  '/transfers/dispatch',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  validateBody(dispatchTransferSchema),
  dispatchTransfer
);
router.post(
  '/transfers/:id/receive',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(receiveTransferSchema),
  receiveTransfer
);

export default router;
