import { Router } from 'express';
import {
  categorySchema,
  createCategory,
  createProduct,
  getProductById,
  listCategories,
  listProducts,
  productSchema,
  setShopProductPrice,
  updateCategory,
  updateProduct,
  uploadImage,
} from '../controllers/catalogController';
import { BusinessSettings, Organization, Plant, Shop } from '../models';
import { sendSuccess } from '../utils/apiResponse';
import { authenticate, authorizeRoles, enforceLocationScope, optionalAuthenticate } from '../middleware/auth';
import { uploadMiddleware } from '../middleware/upload';
import { validateBody } from '../middleware/validate';
import { ROLES } from '../utils/constants';

const router = Router();

// Public storefront catalog endpoints
router.get('/settings', async (_req, res, next) => {
  try {
    const org = await Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
    const settings = org ? await BusinessSettings.findOne({ organizationId: org._id }).lean() : null;
    return sendSuccess(res, settings);
  } catch (err) {
    next(err);
  }
});
router.get('/plants', async (_req, res, next) => {
  try {
    const plants = await Plant.find({ isActive: true, isDeleted: false })
      .select('name code address city state pincode phone capacityLitresPerDay managerName')
      .lean();
    return sendSuccess(res, plants);
  } catch (err) {
    next(err);
  }
});
router.get('/shops', async (_req, res, next) => {
  try {
    const shops = await Shop.find({ isActive: true, isDeleted: false })
      .select('name code address city state pincode phone')
      .lean();
    return sendSuccess(res, shops);
  } catch (err) {
    next(err);
  }
});
router.get('/categories', optionalAuthenticate, listCategories);
router.get('/products', optionalAuthenticate, listProducts);
router.get('/products/:id', optionalAuthenticate, getProductById);

// Protected Admin & Shop catalog management
router.use(authenticate, enforceLocationScope);
router.post('/categories', authorizeRoles(ROLES.SUPER_ADMIN), validateBody(categorySchema), createCategory);
router.patch('/categories/:id', authorizeRoles(ROLES.SUPER_ADMIN), updateCategory);
router.post('/products', authorizeRoles(ROLES.SUPER_ADMIN), validateBody(productSchema), createProduct);
router.patch('/products/:id', authorizeRoles(ROLES.SUPER_ADMIN), updateProduct);
router.put('/products/:id/shop-price', authorizeRoles(ROLES.SUPER_ADMIN, ROLES.SHOP_ADMIN), setShopProductPrice);
router.post('/upload', uploadMiddleware.single('file'), uploadImage);

export default router;
