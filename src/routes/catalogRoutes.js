"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const catalogController_1 = require("../controllers/catalogController");
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const auth_1 = require("../middleware/auth");
const upload_1 = require("../middleware/upload");
const validate_1 = require("../middleware/validate");
const constants_1 = require("../utils/constants");
const router = (0, express_1.Router)();
// Public storefront catalog endpoints
router.get('/settings', async (_req, res, next) => {
    try {
        const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
        const settings = org ? await models_1.BusinessSettings.findOne({ organizationId: org._id }).lean() : null;
        return (0, apiResponse_1.sendSuccess)(res, settings);
    }
    catch (err) {
        next(err);
    }
});
router.get('/plants', async (_req, res, next) => {
    try {
        const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
        const plants = org
            ? await models_1.Plant.find({ organizationId: org._id, isActive: true, isDeleted: false })
                .select('name code address city state pincode phone capacityLitresPerDay managerName')
                .lean()
            : [];
        return (0, apiResponse_1.sendSuccess)(res, plants);
    }
    catch (err) {
        next(err);
    }
});
router.get('/shops', async (_req, res, next) => {
    try {
        const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
        const shops = org
            ? await models_1.Shop.find({ organizationId: org._id, isActive: true, isDeleted: false })
                .select('name code address city state pincode phone')
                .lean()
            : [];
        return (0, apiResponse_1.sendSuccess)(res, shops);
    }
    catch (err) {
        next(err);
    }
});
router.get('/categories', auth_1.optionalAuthenticate, catalogController_1.listCategories);
router.get('/products', auth_1.optionalAuthenticate, catalogController_1.listProducts);
router.get('/products/:id', auth_1.optionalAuthenticate, catalogController_1.getProductById);
// Protected Admin & Shop catalog management
router.use(auth_1.authenticate, auth_1.enforceLocationScope);
router.post('/categories', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(catalogController_1.categorySchema), catalogController_1.createCategory);
router.patch('/categories/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(catalogController_1.updateCategorySchema), catalogController_1.updateCategory);
router.post('/products', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(catalogController_1.productSchema), catalogController_1.createProduct);
router.patch('/products/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), (0, validate_1.validateBody)(catalogController_1.updateProductSchema), catalogController_1.updateProduct);
router.delete('/products/:id', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN), catalogController_1.deleteProduct);
router.put('/products/:id/shop-price', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.SHOP_ADMIN), (0, validate_1.validateBody)(catalogController_1.shopPriceSchema), catalogController_1.setShopProductPrice);
router.post('/upload', (0, auth_1.authorizeRoles)(constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.CUSTOMER), upload_1.uploadMiddleware.single('file'), catalogController_1.uploadImage);
exports.default = router;
