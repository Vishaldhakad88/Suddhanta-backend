import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { uploadImageAsset } from '../config/cloudinary';
import { Category, Organization, Product, resolveProductPriceForShop } from '../models';
import { recordAuditLog } from '../services/auditService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { PRODUCT_UNITS, ROLES } from '../utils/constants';

export const categorySchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).optional(),
  description: z.string().optional().default(''),
  imageUrl: z.string().optional().default(''),
  sortOrder: z.coerce.number().optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const productSchema = z.object({
  name: z.string().min(2),
  sku: z.string().min(2),
  barcode: z.string().optional().default(''),
  categoryId: z.string().min(1),
  description: z.string().optional().default(''),
  images: z.array(z.string()).optional().default([]),
  unit: z.enum(PRODUCT_UNITS),
  packSize: z.coerce.number().positive().optional().default(1),
  purchasePrice: z.coerce.number().min(0),
  defaultSellingPrice: z.coerce.number().min(0),
  shopPrices: z
    .array(z.object({ shopId: z.string(), sellingPrice: z.coerce.number().min(0) }))
    .optional()
    .default([]),
  taxRate: z.coerce.number().min(0).max(50).optional().default(0),
  minStock: z.coerce.number().min(0).optional().default(10),
  expiryTracking: z.boolean().optional().default(true),
  batchTracking: z.boolean().optional().default(true),
  shelfLifeDays: z.coerce.number().int().min(1).optional().default(3),
  sectionTag: z.enum(['FRESH_MILK', 'GHEE_PANEER', 'CURD_LASSI', 'SWEETS', 'OTHER']).optional().default('OTHER'),
  isFeatured: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

async function getDefaultOrgId(req: Request): Promise<string> {
  if (req.user?.organizationId) return req.user.organizationId;
  const org = await Organization.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
  if (!org) throw new AppError('Organization not configured', 500, 'ORG_MISSING');
  return String(org._id);
}

export async function listCategories(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = await getDefaultOrgId(req);
    const filter: Record<string, unknown> = { organizationId: orgId };
    if (req.query.activeOnly === 'true') filter.isActive = true;

    const categories = await Category.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
    return sendSuccess(res, categories);
  } catch (err) {
    next(err);
  }
}

export async function createCategory(req: Request, res: Response, next: NextFunction) {
  try {
    const slug = (req.body.slug || req.body.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const created = await Category.create({
      ...req.body,
      slug,
      organizationId: req.scope!.organizationId,
      createdBy: req.user!.id,
    });
    return sendSuccess(res, created, 'Category created', 201);
  } catch (err) {
    next(err);
  }
}

export async function updateCategory(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await Category.findOneAndUpdate(
      { _id: req.params.id, organizationId: req.scope!.organizationId },
      { $set: req.body },
      { new: true }
    );
    if (!updated) return next(new AppError('Category not found', 404, 'CATEGORY_NOT_FOUND'));
    return sendSuccess(res, updated, 'Category updated');
  } catch (err) {
    next(err);
  }
}

export async function listProducts(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = await getDefaultOrgId(req);
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: orgId, isDeleted: false };

    if (req.query.activeOnly === 'true' || !req.user || req.user.role === ROLES.CUSTOMER) {
      filter.isActive = true;
    }
    if (req.query.categoryId) filter.categoryId = req.query.categoryId;
    if (req.query.sectionTag) filter.sectionTag = req.query.sectionTag;
    if (req.query.featured === 'true') filter.isFeatured = true;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search), 'i');
      filter.$or = [{ name: rx }, { sku: rx }, { barcode: rx }, { description: rx }];
    }

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate('categoryId', 'name slug')
        .sort({ isFeatured: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);

    const shopIdForPrice = req.user?.shopId || (req.query.shopId as string) || null;
    const enriched = products.map((p) => ({
      ...p,
      effectiveSellingPrice: resolveProductPriceForShop(p, shopIdForPrice),
    }));

    return sendSuccess(res, enriched, 'Products fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function getProductById(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = await getDefaultOrgId(req);
    const product = await Product.findOne({
      _id: req.params.id,
      organizationId: orgId,
      isDeleted: false,
    })
      .populate('categoryId', 'name slug')
      .lean();
    if (!product) return next(new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));

    const related = await Product.find({
      organizationId: orgId,
      categoryId: product.categoryId,
      _id: { $ne: product._id },
      isActive: true,
      isDeleted: false,
    })
      .limit(4)
      .lean();

    return sendSuccess(res, { ...product, relatedProducts: related });
  } catch (err) {
    next(err);
  }
}

export async function createProduct(req: Request, res: Response, next: NextFunction) {
  try {
    const created = await Product.create({
      ...req.body,
      sku: req.body.sku.toUpperCase().trim(),
      organizationId: req.scope!.organizationId,
      createdBy: req.user!.id,
    });

    await recordAuditLog({
      organizationId: req.scope!.organizationId,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CREATE_PRODUCT',
      entityType: 'Product',
      entityId: String(created._id),
      afterData: { name: created.name, sku: created.sku, price: created.defaultSellingPrice },
    });

    return sendSuccess(res, created, 'Product created', 201);
  } catch (err) {
    next(err);
  }
}

export async function updateProduct(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await Product.findOneAndUpdate(
      { _id: req.params.id, organizationId: req.scope!.organizationId, isDeleted: false },
      { $set: req.body },
      { new: true }
    );
    if (!updated) return next(new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
    return sendSuccess(res, updated, 'Product updated');
  } catch (err) {
    next(err);
  }
}

export async function setShopProductPrice(req: Request, res: Response, next: NextFunction) {
  try {
    const { sellingPrice } = z.object({ sellingPrice: z.coerce.number().min(0), shopId: z.string().optional() }).parse(req.body);
    const targetShopId =
      req.user!.role === ROLES.SUPER_ADMIN ? (req.body.shopId as string) : req.scope!.shopId;
    if (!targetShopId) return next(new AppError('shopId is required', 400, 'SHOP_REQUIRED'));

    const product = await Product.findOne({
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
      isDeleted: false,
    });
    if (!product) return next(new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));

    const idx = product.shopPrices.findIndex((sp) => String(sp.shopId) === String(targetShopId));
    if (idx >= 0) {
      product.shopPrices[idx].sellingPrice = sellingPrice;
    } else {
      product.shopPrices.push({ shopId: targetShopId as unknown as typeof product.shopPrices[0]['shopId'], sellingPrice });
    }
    await product.save();

    return sendSuccess(res, product, 'Shop selling price override updated');
  } catch (err) {
    next(err);
  }
}

export async function uploadImage(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) {
      return next(new AppError('No file uploaded', 400, 'FILE_REQUIRED'));
    }
    const uploaded = await uploadImageAsset(req.file.path);
    return sendSuccess(res, uploaded, 'Image uploaded', 201);
  } catch (err) {
    next(err);
  }
}
