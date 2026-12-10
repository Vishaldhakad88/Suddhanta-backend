import { Router } from 'express';
import {
  createMilkCollection,
  createProductionBatch,
  createPurchase,
  createSupplier,
  getPlantDashboard,
  listMilkCollections,
  listProductions,
  listPurchases,
  listSuppliers,
  milkCollectionSchema,
  productionSchema,
  purchaseSchema,
  supplierSchema,
} from '../controllers/plantController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

router.get(
  '/dashboard',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  getPlantDashboard
);

router.get(
  '/suppliers',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN),
  listSuppliers
);
router.post(
  '/suppliers',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.SHOP_ADMIN),
  validateBody(supplierSchema),
  createSupplier
);

router.get(
  '/milk-collections',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  listMilkCollections
);
router.post(
  '/milk-collections',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  validateBody(milkCollectionSchema),
  createMilkCollection
);

router.get(
  '/production',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  listProductions
);
router.post(
  '/production',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF),
  validateBody(productionSchema),
  createProductionBatch
);

router.get(
  '/purchases',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN),
  listPurchases
);
router.post(
  '/purchases',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN),
  validateBody(purchaseSchema),
  createPurchase
);

export default router;
