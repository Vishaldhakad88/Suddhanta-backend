import { Router } from 'express';
import {
  addressSchema,
  collectCustomerPayment,
  collectPaymentSchema,
  createCustomerSchema,
  createMyAddress,
  createShopCustomer,
  deleteMyAddress,
  downloadLedgerPdf,
  getCustomerLedger,
  getMyAddresses,
  getMyPayments,
  listCustomers,
} from '../controllers/customerController';
import { authenticate, authorizeRoles, enforceLocationScope } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();
router.use(authenticate, enforceLocationScope);

// Online Customer self-service routes
router.get('/me/addresses', authorizeRoles(ROLES.CUSTOMER), getMyAddresses);
router.post('/me/addresses', authorizeRoles(ROLES.CUSTOMER), validateBody(addressSchema), createMyAddress);
router.delete('/me/addresses/:id', authorizeRoles(ROLES.CUSTOMER), deleteMyAddress);
router.get('/me/payments', authorizeRoles(ROLES.CUSTOMER), getMyPayments);

// Shop / Super Admin customer & monthly udhar ledger routes
router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  listCustomers
);
router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(createCustomerSchema),
  createShopCustomer
);
router.get(
  '/:id/ledger',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  getCustomerLedger
);
router.get(
  '/:id/ledger/pdf',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  downloadLedgerPdf
);
router.post(
  '/:id/pay',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF),
  validateBody(collectPaymentSchema),
  collectCustomerPayment
);

export default router;
