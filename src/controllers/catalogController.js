"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shopPriceSchema = exports.updateCategorySchema = exports.updateProductSchema = exports.productSchema = exports.categorySchema = void 0;
exports.listCategories = listCategories;
exports.createCategory = createCategory;
exports.updateCategory = updateCategory;
exports.listProducts = listProducts;
exports.getProductById = getProductById;
exports.createProduct = createProduct;
exports.updateProduct = updateProduct;
exports.deleteProduct = deleteProduct;
exports.setShopProductPrice = setShopProductPrice;
exports.uploadImage = uploadImage;
const zod_1 = require("zod");
const cloudinary_1 = require("../config/cloudinary");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
exports.categorySchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    slug: zod_1.z.string().min(2).optional(),
    description: zod_1.z.string().optional().default(''),
    imageUrl: zod_1.z.string().optional().default(''),
    sortOrder: zod_1.z.coerce.number().optional().default(0),
    isActive: zod_1.z.boolean().optional().default(true),
});
exports.productSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    sku: zod_1.z.string().min(2),
    barcode: zod_1.z.string().optional().default(''),
    categoryId: zod_1.z.string().min(1),
    description: zod_1.z.string().optional().default(''),
    images: zod_1.z.array(zod_1.z.string()).optional().default([]),
    unit: zod_1.z.enum(constants_1.PRODUCT_UNITS),
    packSize: zod_1.z.coerce.number().positive().optional().default(1),
    purchasePrice: zod_1.z.coerce.number().min(0).optional().default(0),
    defaultSellingPrice: zod_1.z.coerce.number().min(0),
    shopPrices: zod_1.z
        .array(zod_1.z.object({ shopId: zod_1.z.string(), sellingPrice: zod_1.z.coerce.number().min(0) }))
        .optional()
        .default([]),
    taxRate: zod_1.z.coerce.number().min(0).max(50).optional().default(0),
    minStock: zod_1.z.coerce.number().min(0).optional().default(10),
    expiryTracking: zod_1.z.boolean().optional().default(true),
    batchTracking: zod_1.z.boolean().optional().default(true),
    shelfLifeDays: zod_1.z.coerce.number().int().min(1).optional().default(3),
    sectionTag: zod_1.z.enum(['FRESH_MILK', 'GHEE_PANEER', 'CURD_LASSI', 'SWEETS', 'OTHER']).optional().default('OTHER'),
    isFeatured: zod_1.z.boolean().optional().default(false),
    isActive: zod_1.z.boolean().optional().default(true),
});
exports.updateCategorySchema = exports.categorySchema.partial();
exports.shopPriceSchema = zod_1.z.object({
    sellingPrice: zod_1.z.coerce.number().min(0),
    shopId: zod_1.z.string().optional(),
});
exports.updateProductSchema = exports.productSchema.partial();
async function getDefaultOrgId(req) {
    if (req.user?.organizationId)
        return req.user.organizationId;
    const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
    if (!org)
        throw new apiResponse_1.AppError('Organization not configured', 500, 'ORG_MISSING');
    return String(org._id);
}
async function listCategories(req, res, next) {
    try {
        const orgId = await getDefaultOrgId(req);
        const filter = { organizationId: orgId };
        if (req.query.activeOnly === 'true')
            filter.isActive = true;
        const categories = await models_1.Category.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
        return (0, apiResponse_1.sendSuccess)(res, categories);
    }
    catch (err) {
        next(err);
    }
}
async function createCategory(req, res, next) {
    try {
        const slug = (req.body.slug || req.body.name)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');
        const created = await models_1.Category.create({
            ...req.body,
            slug,
            organizationId: req.scope.organizationId,
            createdBy: req.user.id,
        });
        return (0, apiResponse_1.sendSuccess)(res, created, 'Category created', 201);
    }
    catch (err) {
        next(err);
    }
}
async function updateCategory(req, res, next) {
    try {
        const updateData = { ...req.body };
        if (updateData.slug || updateData.name) {
            updateData.slug = (updateData.slug || updateData.name)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/(^-|-$)/g, '');
        }
        const updated = await models_1.Category.findOneAndUpdate({ _id: req.params.id, organizationId: req.scope.organizationId }, { $set: updateData }, { new: true, runValidators: true });
        if (!updated)
            return next(new apiResponse_1.AppError('Category not found', 404, 'CATEGORY_NOT_FOUND'));
        return (0, apiResponse_1.sendSuccess)(res, updated, 'Category updated');
    }
    catch (err) {
        next(err);
    }
}
async function listProducts(req, res, next) {
    try {
        const orgId = await getDefaultOrgId(req);
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: orgId, isDeleted: false };
        if (req.query.activeOnly === 'true' || !req.user || req.user.role === constants_1.ROLES.CUSTOMER) {
            filter.isActive = true;
        }
        if (req.query.categoryId)
            filter.categoryId = req.query.categoryId;
        if (req.query.sectionTag)
            filter.sectionTag = req.query.sectionTag;
        if (req.query.featured === 'true')
            filter.isFeatured = true;
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search)), 'i');
            filter.$or = [{ name: rx }, { sku: rx }, { barcode: rx }, { description: rx }];
        }
        const [products, total] = await Promise.all([
            models_1.Product.find(filter)
                .populate('categoryId', 'name slug')
                .sort({ isFeatured: -1, createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Product.countDocuments(filter),
        ]);
        const shopIdForPrice = req.user?.shopId || req.query.shopId || null;
        const isPublicOrCustomer = !req.user || req.user.role === constants_1.ROLES.CUSTOMER;
        const isPlantStaff = req.user?.role === constants_1.ROLES.PLANT_STAFF;
        let makingCostMap = new Map();
        if (!isPublicOrCustomer && products.length > 0) {
            const productIds = products.map((p) => p._id);
            const latestProds = await models_1.Production.aggregate([
                {
                    $match: {
                        organizationId: products[0].organizationId,
                        productId: { $in: productIds },
                        status: 'COMPLETED',
                        costPerUnit: { $gt: 0 },
                    },
                },
                { $sort: { productionDate: -1, createdAt: -1 } },
                {
                    $group: {
                        _id: '$productId',
                        makingCostPerUnit: { $first: '$costPerUnit' },
                        lastProductionDate: { $first: '$productionDate' },
                    },
                },
            ]);
            makingCostMap = new Map(latestProds.map((r) => [String(r._id), r]));
        }
        const enriched = products.map((p) => {
            const effectiveSellingPrice = (0, models_1.resolveProductPriceForShop)(p, shopIdForPrice);
            if (isPublicOrCustomer) {
                const { purchasePrice, shopPrices, ...safeProd } = p;
                return { ...safeProd, effectiveSellingPrice };
            }
            const prodCost = makingCostMap.get(String(p._id));
            const makingCostPerUnit = prodCost?.makingCostPerUnit ? Number(prodCost.makingCostPerUnit.toFixed(2)) : null;
            const resolvedPurchasePrice = makingCostPerUnit && makingCostPerUnit > 0 ? makingCostPerUnit : p.purchasePrice;
            const costSource = makingCostPerUnit && makingCostPerUnit > 0 ? 'MAKING_COST' : resolvedPurchasePrice > 0 ? 'MANUAL' : 'PENDING';
            if (isPlantStaff) {
                const { defaultSellingPrice: _dsp, shopPrices: _sp, ...staffProd } = p;
                return {
                    ...staffProd,
                    purchasePrice: resolvedPurchasePrice,
                    makingCostPerUnit,
                    lastProductionDate: prodCost?.lastProductionDate || null,
                    costSource,
                };
            }
            return {
                ...p,
                purchasePrice: resolvedPurchasePrice,
                makingCostPerUnit,
                lastProductionDate: prodCost?.lastProductionDate || null,
                costSource,
                effectiveSellingPrice,
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enriched, 'Products fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (err) {
        next(err);
    }
}
async function getProductById(req, res, next) {
    try {
        const orgId = await getDefaultOrgId(req);
        const filter = {
            _id: req.params.id,
            organizationId: orgId,
            isDeleted: false,
        };
        if (!req.user || req.user.role === constants_1.ROLES.CUSTOMER) {
            filter.isActive = true;
        }
        const product = await models_1.Product.findOne(filter)
            .populate('categoryId', 'name slug')
            .lean();
        if (!product)
            return next(new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
        const shopIdForPrice = req.user?.shopId || req.query.shopId || null;
        const isPublicOrCustomer = !req.user || req.user.role === constants_1.ROLES.CUSTOMER;
        const isPlantStaff = req.user?.role === constants_1.ROLES.PLANT_STAFF;
        const related = await models_1.Product.find({
            organizationId: orgId,
            categoryId: product.categoryId?._id || product.categoryId,
            _id: { $ne: product._id },
            isActive: true,
            isDeleted: false,
        })
            .limit(4)
            .lean();
        const sanitizeProd = (item) => {
            const effectiveSellingPrice = (0, models_1.resolveProductPriceForShop)(item, shopIdForPrice);
            if (isPublicOrCustomer) {
                const { purchasePrice, shopPrices, ...safeItem } = item;
                return { ...safeItem, effectiveSellingPrice };
            }
            return { ...item, effectiveSellingPrice };
        };
        return (0, apiResponse_1.sendSuccess)(res, {
            ...sanitizeProd(product),
            relatedProducts: related.map(sanitizeProd),
        });
    }
    catch (err) {
        next(err);
    }
}
async function createProduct(req, res, next) {
    try {
        const created = await models_1.Product.create({
            ...req.body,
            sku: req.body.sku.toUpperCase().trim(),
            organizationId: req.scope.organizationId,
            createdBy: req.user.id,
        });
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'CREATE_PRODUCT',
            entityType: 'Product',
            entityId: String(created._id),
            afterData: { name: created.name, sku: created.sku, price: created.defaultSellingPrice },
        });
        return (0, apiResponse_1.sendSuccess)(res, created, 'Product created', 201);
    }
    catch (err) {
        next(err);
    }
}
async function updateProduct(req, res, next) {
    try {
        const payload = { ...req.body };
        if (typeof payload.sku === 'string') {
            payload.sku = payload.sku.toUpperCase().trim();
        }
        const updated = await models_1.Product.findOneAndUpdate({ _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: false }, { $set: payload }, { new: true, runValidators: true });
        if (!updated)
            return next(new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'UPDATE_PRODUCT',
            entityType: 'Product',
            entityId: String(updated._id),
            afterData: {
                name: updated.name,
                sku: updated.sku,
                purchasePrice: updated.purchasePrice,
                defaultSellingPrice: updated.defaultSellingPrice,
                isActive: updated.isActive,
            },
        });
        return (0, apiResponse_1.sendSuccess)(res, updated, 'Product updated');
    }
    catch (err) {
        next(err);
    }
}
async function deleteProduct(req, res, next) {
    try {
        const existing = await models_1.Product.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        }).lean();
        if (!existing)
            return next(new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
        const deletedSku = `${existing.sku}__DEL_${Date.now()}`;
        await models_1.Product.findOneAndUpdate({ _id: existing._id, organizationId: req.scope.organizationId }, { $set: { isDeleted: true, isActive: false, sku: deletedSku } });
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'DELETE_PRODUCT',
            entityType: 'Product',
            entityId: String(existing._id),
            afterData: { name: existing.name, isDeleted: true },
        });
        return (0, apiResponse_1.sendSuccess)(res, { id: existing._id }, 'Product deleted successfully');
    }
    catch (err) {
        next(err);
    }
}
async function setShopProductPrice(req, res, next) {
    try {
        const { sellingPrice } = req.body;
        const targetShopId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body.shopId : req.scope.shopId;
        if (!targetShopId)
            return next(new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED'));
        const shopExists = await models_1.Shop.findOne({
            _id: targetShopId,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        }).lean();
        if (!shopExists)
            return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
        const product = await models_1.Product.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        });
        if (!product)
            return next(new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
        const idx = product.shopPrices.findIndex((sp) => String(sp.shopId) === String(targetShopId));
        if (idx >= 0) {
            product.shopPrices[idx].sellingPrice = sellingPrice;
        }
        else {
            product.shopPrices.push({ shopId: targetShopId, sellingPrice });
        }
        await product.save();
        return (0, apiResponse_1.sendSuccess)(res, product, 'Shop selling price override updated');
    }
    catch (err) {
        next(err);
    }
}
async function uploadImage(req, res, next) {
    try {
        if (!req.file) {
            return next(new apiResponse_1.AppError('No file uploaded', 400, 'FILE_REQUIRED'));
        }
        const uploaded = await (0, cloudinary_1.uploadImageAsset)(req.file.path);
        return (0, apiResponse_1.sendSuccess)(res, uploaded, 'Image uploaded', 201);
    }
    catch (err) {
        next(err);
    }
}
