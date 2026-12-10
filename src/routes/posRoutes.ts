import { Router } from 'express';
import {
  cancelPosSale,
  cancelSaleSchema,
  createPosSale,
  createSaleSchema,
  downloadInvoicePdf,
  getInvoiceJson,
  getPosCatalog,
  getSaleDetail,
  listSales,
} from '../controllers/posController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

router.get(
  '/products',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getPosCatalog
);
router.get(
  '/sales',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listSales
);
router.get(
  '/sales/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getSaleDetail
);
router.post(
  '/sales',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(createSaleSchema),
  createPosSale
);
router.post(
  '/sales/:id/cancel',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(cancelSaleSchema),
  cancelPosSale
);
router.get(
  '/invoices/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF, ROLES.CUSTOMER),
  getInvoiceJson
);
router.get(
  '/invoices/:id/pdf',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF, ROLES.CUSTOMER),
  downloadInvoicePdf
);

export default router;
