import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  BusinessSettings,
  Inventory,
  Product,
  StockMovement,
  StockTransfer,
  StockTransferItem,
} from '../models';
import { addStock, deductStockFEFO } from '../services/inventoryService';
import {
  createAndDispatchStockTransfer,
  receiveStockTransfer,
} from '../services/transferService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { ROLES } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';

export const adjustStockSchema = z.object({
  locationType: z.enum(['PLANT', 'SHOP']).optional(),
  plantId: z.string().nullable().optional(),
  shopId: z.string().nullable().optional(),
  productId: z.string().min(1),
  batchNumber: z.string().optional().default('GENERAL'),
  expiryDate: z.string().nullable().optional(),
  adjustmentType: z.enum(['IN', 'ADJUSTMENT_ADD', 'ADJUSTMENT_SUB', 'DAMAGE', 'EXPIRED']),
  quantity: z.coerce.number().positive(),
  costPrice: z.coerce.number().min(0).optional(),
  reason: z.string().min(2),
});

export const dispatchTransferSchema = z.object({
  fromPlantId: z.string().optional(),
  toShopId: z.string().min(1),
  notes: z.string().optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        batchNumber: z.string().optional(),
      })
    )
    .min(1),
});

export const receiveTransferSchema = z.object({
  notes: z.string().optional().default(''),
  items: z
    .array(
      z.object({
        transferItemId: z.string().min(1),
        receivedQuantity: z.coerce.number().min(0),
        damagedQuantity: z.coerce.number().min(0).default(0),
        shortageQuantity: z.coerce.number().min(0).default(0),
      })
    )
    .min(1),
});

export async function listInventory(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.locationType = 'PLANT';
      filter.plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.locationType = 'SHOP';
      filter.shopId = req.scope!.shopId;
    } else {
      if (req.query.locationType) filter.locationType = req.query.locationType;
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
    }
    if (req.query.productId) filter.productId = req.query.productId;

    const items = await Inventory.find(filter)
      .populate('productId', 'name sku unit minStock defaultSellingPrice purchasePrice categoryId')
      .populate('plantId', 'name code')
      .populate('shopId', 'name code')
      .sort({ expiryDate: 1, updatedAt: -1 })
      .lean();

    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
}

export async function listStockMovements(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.locationType = 'PLANT';
      filter.plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.locationType = 'SHOP';
      filter.shopId = req.scope!.shopId;
    } else {
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
    }
    if (req.query.productId) filter.productId = req.query.productId;

    const [rows, total] = await Promise.all([
      StockMovement.find(filter)
        .populate('productId', 'name sku unit')
        .populate('createdBy', 'name role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      StockMovement.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Stock movements fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function getInventoryAlerts(req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await BusinessSettings.findOne({ organizationId: req.scope!.organizationId }).lean();
    const alertDays = settings?.expiryAlertDays || 3;
    const expiryCutoff = new Date(Date.now() + alertDays * 86400000);

    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId, quantityOnHand: { $gt: 0 } };
    if (req.scope!.plantId) {
      filter.locationType = 'PLANT';
      filter.plantId = req.scope!.plantId;
    } else if (req.scope!.shopId) {
      filter.locationType = 'SHOP';
      filter.shopId = req.scope!.shopId;
    }

    const items = await Inventory.find(filter)
      .populate('productId', 'name sku unit minStock')
      .populate('plantId', 'name code')
      .populate('shopId', 'name code')
      .lean();

    const expiringSoon = items.filter((i) => i.expiryDate && new Date(i.expiryDate) <= expiryCutoff);
    const lowStock = items.filter((i) => {
      const prod = i.productId as unknown as { minStock?: number } | null;
      const threshold = prod?.minStock ?? settings?.lowStockThresholdDefault ?? 10;
      return i.quantityOnHand - i.quantityReserved <= threshold;
    });

    return sendSuccess(res, { expiringSoon, lowStock });
  } catch (err) {
    next(err);
  }
}

export async function adjustStock(req: Request, res: Response, next: NextFunction) {
  try {
    const data = req.body;
    let locationType: 'PLANT' | 'SHOP' = data.locationType || 'PLANT';
    let plantId: string | null = null;
    let shopId: string | null = null;

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      locationType = 'PLANT';
      plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      locationType = 'SHOP';
      shopId = req.scope!.shopId;
    } else {
      plantId = data.plantId || null;
      shopId = data.shopId || null;
      locationType = shopId ? 'SHOP' : 'PLANT';
      if (!plantId && !shopId) return next(new AppError('plantId or shopId required', 400, 'LOCATION_REQUIRED'));
    }

    const product = await Product.findById(data.productId).lean();
    if (!product) return next(new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));

    const result = await runInTransaction(async (session) => {
      if (data.adjustmentType === 'IN' || data.adjustmentType === 'ADJUSTMENT_ADD') {
        return addStock(
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            productId: data.productId,
            batchNumber: data.batchNumber,
            expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
            quantity: data.quantity,
            costPrice: data.costPrice ?? product.purchasePrice,
            movementType: data.adjustmentType === 'IN' ? 'IN' : 'ADJUSTMENT',
            referenceType: 'MANUAL_ADJUSTMENT',
            reason: data.reason,
            createdBy: req.user!.id,
          },
          session
        );
      } else {
        const movementType =
          data.adjustmentType === 'DAMAGE'
            ? 'DAMAGE'
            : data.adjustmentType === 'EXPIRED'
            ? 'EXPIRED'
            : 'ADJUSTMENT';
        return deductStockFEFO(
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            productId: data.productId,
            batchNumber: data.batchNumber === 'GENERAL' ? undefined : data.batchNumber,
            quantity: data.quantity,
            movementType,
            referenceType: 'MANUAL_ADJUSTMENT',
            reason: data.reason,
            createdBy: req.user!.id,
          },
          session
        );
      }
    });

    return sendSuccess(res, result, 'Stock adjusted successfully');
  } catch (err) {
    next(err);
  }
}

// ==================== STOCK TRANSFERS ====================
export async function listTransfers(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.fromPlantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.toShopId = req.scope!.shopId;
    } else {
      if (req.query.fromPlantId) filter.fromPlantId = req.query.fromPlantId;
      if (req.query.toShopId) filter.toShopId = req.query.toShopId;
    }
    if (req.query.status) filter.status = req.query.status;

    const [transfers, total] = await Promise.all([
      StockTransfer.find(filter)
        .populate('fromPlantId', 'name code')
        .populate('toShopId', 'name code')
        .populate('dispatchedBy', 'name')
        .populate('receivedBy', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      StockTransfer.countDocuments(filter),
    ]);

    const transferIds = transfers.map((t) => t._id);
    const items = await StockTransferItem.find({ stockTransferId: { $in: transferIds } })
      .populate('productId', 'name sku unit')
      .lean();

    const enriched = transfers.map((t) => ({
      ...t,
      items: items.filter((i) => String(i.stockTransferId) === String(t._id)),
    }));

    return sendSuccess(res, enriched, 'Transfers fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function dispatchTransfer(req: Request, res: Response, next: NextFunction) {
  try {
    const fromPlantId =
      req.user!.role === ROLES.SUPER_ADMIN ? req.body.fromPlantId : req.scope!.plantId;
    if (!fromPlantId) return next(new AppError('fromPlantId is required', 400, 'PLANT_REQUIRED'));

    const result = await createAndDispatchStockTransfer({
      organizationId: req.scope!.organizationId,
      fromPlantId,
      toShopId: req.body.toShopId,
      userId: req.user!.id,
      userRole: req.user!.role,
      notes: req.body.notes,
      items: req.body.items,
    });

    return sendSuccess(res, result, 'Stock transfer dispatched', 201);
  } catch (err) {
    next(err);
  }
}

export async function receiveTransfer(req: Request, res: Response, next: NextFunction) {
  try {
    let shopId = req.scope!.shopId;
    if (req.user!.role === ROLES.SUPER_ADMIN) {
      const tr = await StockTransfer.findById(req.params.id).lean();
      if (!tr) return next(new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND'));
      shopId = String(tr.toShopId);
    }
    if (!shopId) return next(new AppError('shopId required', 400, 'SHOP_REQUIRED'));

    const result = await receiveStockTransfer({
      organizationId: req.scope!.organizationId,
      transferId: String(req.params.id),
      shopId,
      userId: req.user!.id,
      userRole: req.user!.role,
      notes: req.body.notes,
      items: req.body.items,
    });

    return sendSuccess(res, result, 'Stock transfer received and shop inventory updated');
  } catch (err) {
    next(err);
  }
}
