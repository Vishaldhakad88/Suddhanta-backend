import bcrypt from 'bcryptjs';
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { isCloudinaryConfigured } from '../config/env';
import {
  AuditLog,
  BusinessSettings,
  Expense,
  GalaAccount,
  Inventory,
  Order,
  Plant,
  Sale,
  Shop,
  User,
} from '../models';
import { recordAuditLog } from '../services/auditService';
import { ensureLocationGalaAccounts } from '../services/galaService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { ROLES, UserRole } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';

export const createPlantSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(2).max(20),
  address: z.string().min(3),
  city: z.string().min(2),
  state: z.string().optional().default(''),
  pincode: z.string().optional().default(''),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal('')).default(''),
  capacityLitresPerDay: z.coerce.number().min(0).optional().default(5000),
  managerName: z.string().optional().default(''),
});

export const createShopSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(2).max(20),
  address: z.string().min(3),
  city: z.string().min(2),
  state: z.string().optional().default(''),
  pincode: z.string().optional().default(''),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal('')).default(''),
  linkedPlantId: z.string().nullable().optional().default(null),
  upiId: z.string().optional().default(''),
  deliveryChargeOverride: z.coerce.number().min(0).nullable().optional().default(null),
  minOrderAmountOverride: z.coerce.number().min(0).nullable().optional().default(null),
});

export const createStaffUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(8),
  password: z.string().min(6),
  role: z.enum([
    ROLES.SUPER_ADMIN,
    ROLES.PLANT_ADMIN,
    ROLES.PLANT_STAFF,
    ROLES.SHOP_ADMIN,
    ROLES.SHOP_STAFF,
    ROLES.DELIVERY_BOY,
  ]),
  plantId: z.string().nullable().optional().default(null),
  shopId: z.string().nullable().optional().default(null),
});

// ==================== PLANTS ====================
export async function listPlants(req: Request, res: Response, next: NextFunction) {
  try {
    const plants = await Plant.find({
      organizationId: req.scope!.organizationId,
      isDeleted: false,
    })
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, plants);
  } catch (err) {
    next(err);
  }
}

export async function createPlant(req: Request, res: Response, next: NextFunction) {
  try {
    const plant = await runInTransaction(async (session) => {
      const [created] = await Plant.create(
        [
          {
            ...req.body,
            code: req.body.code.toUpperCase().trim(),
            organizationId: req.scope!.organizationId,
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      await ensureLocationGalaAccounts(req.scope!.organizationId, 'PLANT', String(created._id), null, session);

      await recordAuditLog(
        {
          organizationId: req.scope!.organizationId,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          plantId: String(created._id),
          action: 'CREATE_PLANT',
          entityType: 'Plant',
          entityId: String(created._id),
          afterData: created,
        },
        session
      );

      return created;
    });

    return sendSuccess(res, plant, 'Plant created successfully', 201);
  } catch (err) {
    next(err);
  }
}

export async function updatePlant(req: Request, res: Response, next: NextFunction) {
  try {
    const plant = await Plant.findOneAndUpdate(
      { _id: req.params.id, organizationId: req.scope!.organizationId, isDeleted: false },
      { $set: req.body },
      { new: true }
    );
    if (!plant) return next(new AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
    return sendSuccess(res, plant, 'Plant updated');
  } catch (err) {
    next(err);
  }
}

// ==================== SHOPS ====================
export async function listShops(req: Request, res: Response, next: NextFunction) {
  try {
    const shops = await Shop.find({
      organizationId: req.scope!.organizationId,
      isDeleted: false,
    })
      .populate('linkedPlantId', 'name code')
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, shops);
  } catch (err) {
    next(err);
  }
}

export async function createShop(req: Request, res: Response, next: NextFunction) {
  try {
    const shop = await runInTransaction(async (session) => {
      const [created] = await Shop.create(
        [
          {
            ...req.body,
            code: req.body.code.toUpperCase().trim(),
            organizationId: req.scope!.organizationId,
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      await ensureLocationGalaAccounts(req.scope!.organizationId, 'SHOP', null, String(created._id), session);

      await recordAuditLog(
        {
          organizationId: req.scope!.organizationId,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          shopId: String(created._id),
          action: 'CREATE_SHOP',
          entityType: 'Shop',
          entityId: String(created._id),
          afterData: created,
        },
        session
      );

      return created;
    });

    return sendSuccess(res, shop, 'Shop created successfully', 201);
  } catch (err) {
    next(err);
  }
}

export async function updateShop(req: Request, res: Response, next: NextFunction) {
  try {
    const shop = await Shop.findOneAndUpdate(
      { _id: req.params.id, organizationId: req.scope!.organizationId, isDeleted: false },
      { $set: req.body },
      { new: true }
    );
    if (!shop) return next(new AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
    return sendSuccess(res, shop, 'Shop updated');
  } catch (err) {
    next(err);
  }
}

// ==================== USERS & STAFF ====================
export async function listUsers(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = {
      organizationId: req.scope!.organizationId,
      isDeleted: false,
    };

    if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.shopId = req.scope!.shopId;
      filter.role = { $in: [ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF, ROLES.DELIVERY_BOY] };
    } else if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.plantId = req.scope!.plantId;
      filter.role = { $in: [ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF] };
    } else {
      if (req.query.role) filter.role = req.query.role;
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
    }

    if (req.query.search) {
      const s = String(req.query.search);
      filter.$or = [{ name: new RegExp(s, 'i') }, { email: new RegExp(s, 'i') }, { phone: new RegExp(s, 'i') }];
    }

    const [users, total] = await Promise.all([
      User.find(filter)
        .populate('plantId', 'name code')
        .populate('shopId', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    return sendSuccess(res, users, 'Users fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createStaffUser(req: Request, res: Response, next: NextFunction) {
  try {
    const { name, email, phone, password, role } = req.body as {
      name: string;
      email: string;
      phone: string;
      password: string;
      role: UserRole;
      plantId: string | null;
      shopId: string | null;
    };
    let { plantId, shopId } = req.body as { plantId: string | null; shopId: string | null };

    // Scope enforcement for Shop Admin / Plant Admin creating their own staff
    if (req.user!.role === ROLES.SHOP_ADMIN) {
      if (!([ROLES.SHOP_STAFF, ROLES.DELIVERY_BOY] as UserRole[]).includes(role)) {
        return next(new AppError('Shop Admin can only create Shop Staff or Delivery Boy accounts', 403, 'FORBIDDEN'));
      }
      shopId = req.scope!.shopId;
      plantId = null;
    } else if (req.user!.role === ROLES.PLANT_ADMIN) {
      if (role !== ROLES.PLANT_STAFF) {
        return next(new AppError('Plant Admin can only create Plant Staff accounts', 403, 'FORBIDDEN'));
      }
      plantId = req.scope!.plantId;
      shopId = null;
    }

    if (([ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF] as UserRole[]).includes(role) && !plantId) {
      return next(new AppError('plantId is required for Plant roles', 400, 'PLANT_REQUIRED'));
    }
    if (([ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF] as UserRole[]).includes(role) && !shopId) {
      return next(new AppError('shopId is required for Shop roles', 400, 'SHOP_REQUIRED'));
    }

    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) {
      return next(new AppError('Email already exists', 409, 'EMAIL_EXISTS'));
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await User.create({
      organizationId: req.scope!.organizationId,
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: phone.trim(),
      passwordHash,
      role,
      plantId: plantId || null,
      shopId: shopId || null,
      createdBy: req.user!.id,
    });

    await recordAuditLog({
      organizationId: req.scope!.organizationId,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      plantId: plantId || null,
      shopId: shopId || null,
      action: 'CREATE_STAFF_USER',
      entityType: 'User',
      entityId: String(created._id),
      afterData: { name: created.name, email: created.email, role: created.role },
    });

    return sendSuccess(
      res,
      {
        id: created._id,
        name: created.name,
        email: created.email,
        phone: created.phone,
        role: created.role,
        plantId: created.plantId,
        shopId: created.shopId,
        isActive: created.isActive,
      },
      'User created successfully',
      201
    );
  } catch (err) {
    next(err);
  }
}

export async function toggleUserStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
      isDeleted: false,
    };
    if (req.user!.role === ROLES.SHOP_ADMIN) {
      filter.shopId = req.scope!.shopId;
    } else if (req.user!.role === ROLES.PLANT_ADMIN) {
      filter.plantId = req.scope!.plantId;
    }

    const target = await User.findOne(filter);
    if (!target) return next(new AppError('User not found', 404, 'USER_NOT_FOUND'));

    target.isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : !target.isActive;
    await target.save();

    await recordAuditLog({
      organizationId: req.scope!.organizationId,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'TOGGLE_USER_STATUS',
      entityType: 'User',
      entityId: String(target._id),
      afterData: { isActive: target.isActive },
    });

    return sendSuccess(res, { id: target._id, isActive: target.isActive }, 'User status updated');
  } catch (err) {
    next(err);
  }
}

// ==================== SETTINGS & AUDIT LOGS ====================
export async function getBusinessSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await BusinessSettings.findOne({ organizationId: req.scope!.organizationId }).lean();
    return sendSuccess(res, {
      ...(settings || {}),
      integrations: {
        cloudinaryConfigured: isCloudinaryConfigured(),
        paymentGatewayConfigured: false, // Razorpay/gateway pending future integration
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateBusinessSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await BusinessSettings.findOneAndUpdate(
      { organizationId: req.scope!.organizationId },
      { $set: req.body },
      { new: true, upsert: true }
    );

    await recordAuditLog({
      organizationId: req.scope!.organizationId,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'UPDATE_BUSINESS_SETTINGS',
      entityType: 'BusinessSettings',
      entityId: String(settings._id),
      afterData: req.body,
    });

    return sendSuccess(res, settings, 'Business settings updated');
  } catch (err) {
    next(err);
  }
}

export async function listAuditLogs(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.query.entityType) filter.entityType = req.query.entityType;
    if (req.query.action) filter.action = new RegExp(String(req.query.action), 'i');

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorUserId', 'name email role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return sendSuccess(res, logs, 'Audit logs fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

// ==================== SUPER ADMIN LOCATION INSPECTOR ====================
export async function inspectShopOverview(req: Request, res: Response, next: NextFunction) {
  try {
    const { shopId } = req.params;
    const shop = await Shop.findOne({ _id: shopId, organizationId: req.scope!.organizationId, isDeleted: false }).lean();
    if (!shop) return next(new AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));

    const [galas, recentSales, recentOrders, stockItems, staff, recentExpenses] = await Promise.all([
      GalaAccount.find({ shopId, locationType: 'SHOP' }).lean(),
      Sale.find({ shopId }).sort({ createdAt: -1 }).limit(15).lean(),
      Order.find({ assignedShopId: shopId }).sort({ createdAt: -1 }).limit(15).lean(),
      Inventory.find({ shopId, locationType: 'SHOP' }).populate('productId', 'name sku unit defaultSellingPrice').lean(),
      User.find({ shopId, isDeleted: false }).select('name email phone role isActive').lean(),
      Expense.find({ shopId, locationType: 'SHOP' }).sort({ expenseDate: -1 }).limit(10).lean(),
    ]);

    return sendSuccess(res, {
      shop,
      galas,
      recentSales,
      recentOrders,
      stockItems,
      staff,
      recentExpenses,
    });
  } catch (err) {
    next(err);
  }
}
