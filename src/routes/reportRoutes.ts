import { Router } from 'express';
import {
  exportReportFile,
  getComprehensiveReport,
  getShopDashboard,
  getSuperAdminDashboard,
} from '../controllers/reportController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

router.get('/admin-dashboard', authorizeRoles(ROLES.SUPER_ADMIN), getSuperAdminDashboard);
router.get(
  '/shop-dashboard',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getShopDashboard
);
router.get(
  '/summary',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getComprehensiveReport
);
router.get(
  '/export',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  exportReportFile
);

export default router;
