import { Router } from 'express';
import {
  createExpense,
  createExpenseSchema,
  galaAdjustmentSchema,
  getGalaSummary,
  listExpenses,
  listGalaTransactions,
  postGalaAction,
  reverseExpense,
} from '../controllers/galaController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

const galaRoles = [
  ROLES.SUPER_ADMIN,
  ROLES.PLANT_ADMIN,
  ROLES.PLANT_STAFF,
  ROLES.SHOP_ADMIN,
  ROLES.SHOP_STAFF,
];

router.get('/summary', authorizeRoles(...galaRoles), getGalaSummary);
router.get('/transactions', authorizeRoles(...galaRoles), listGalaTransactions);
router.post('/action', authorizeRoles(...galaRoles), validateBody(galaAdjustmentSchema), postGalaAction);

router.get('/expenses', authorizeRoles(...galaRoles), listExpenses);
router.post('/expenses', authorizeRoles(...galaRoles), validateBody(createExpenseSchema), createExpense);
router.post('/expenses/:id/reverse', authorizeRoles(...galaRoles), reverseExpense);

export default router;
