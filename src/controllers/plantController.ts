import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  Expense,
  GalaAccount,
  Inventory,
  MilkCollection,
  Payment,
  Product,
  Production,
  ProductionBatch,
  Purchase,
  PurchaseItem,
  Supplier,
} from '../models';
import { recordAuditLog } from '../services/auditService';
import { recordGalaTransaction } from '../services/galaService';
import { addStock, deductStockFEFO } from '../services/inventoryService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { GALA_TYPES, ROLES } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';

export const supplierSchema = z.object({
  name: z.string().min(2),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal('')).default(''),
  address: z.string().optional().default(''),
  supplierType: z.enum(['FARMER', 'RAW_MATERIAL', 'PACKAGING', 'GENERAL']).default('FARMER'),
  defaultMilkRate: z.coerce.number().min(0).optional().default(45),
  bankDetails: z.string().optional().default(''),
  gstNumber: z.string().optional().default(''),
  plantId: z.string().nullable().optional(),
});

export const milkCollectionSchema = z.object({
  supplierId: z.string().min(1),
  plantId: z.string().optional(),
  shift: z.enum(['MORNING', 'EVENING']).default('MORNING'),
  milkType: z.enum(['COW', 'BUFFALO', 'MIXED']).default('COW'),
  quantityLitres: z.coerce.number().positive(),
  fatPercent: z.coerce.number().min(0).max(15),
  snfPercent: z.coerce.number().min(0).max(15),
  temperature: z.coerce.number().optional().default(4.5),
  lactometerReading: z.coerce.number().optional().default(28),
  qualityStatus: z.enum(['ACCEPTED', 'REJECTED']).default('ACCEPTED'),
  ratePerLitre: z.coerce.number().min(0),
  paymentMethod: z.enum(['CASH', 'ONLINE', 'CREDIT']).default('CREDIT'),
  paidAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().optional().default(''),
});

export const productionSchema = z.object({
  plantId: z.string().optional(),
  productId: z.string().min(1),
  batchNumber: z.string().min(2).optional(),
  productionDate: z.string().optional(),
  expiryDate: z.string().optional(),
  inputMilkLitres: z.coerce.number().min(0).default(0),
  inputMaterials: z
    .array(
      z.object({
        productId: z.string().nullable().optional(),
        materialName: z.string().min(1),
        quantity: z.coerce.number().min(0),
        unit: z.string().default('Litre'),
        cost: z.coerce.number().min(0).default(0),
      })
    )
    .optional()
    .default([]),
  outputQuantity: z.coerce.number().positive(),
  wastageQuantity: z.coerce.number().min(0).default(0),
  productionCost: z.coerce.number().min(0).default(0),
  notes: z.string().optional().default(''),
});

export const purchaseSchema = z.object({
  locationType: z.enum(['PLANT', 'SHOP']).optional(),
  plantId: z.string().nullable().optional(),
  shopId: z.string().nullable().optional(),
  supplierId: z.string().min(1),
  invoiceNumber: z.string().min(1),
  purchaseDate: z.string().optional(),
  discountAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(['CASH', 'ONLINE', 'CREDIT']).default('CASH'),
  paidAmount: z.coerce.number().min(0).optional(),
  notes: z.string().optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        batchNumber: z.string().optional().default('GENERAL'),
        expiryDate: z.string().nullable().optional(),
        quantity: z.coerce.number().positive(),
        rate: z.coerce.number().min(0),
        taxRate: z.coerce.number().min(0).default(0),
        discountAmount: z.coerce.number().min(0).default(0),
      })
    )
    .min(1),
});

function resolvePlantId(req: Request): string {
  if (req.user!.role === ROLES.SUPER_ADMIN) {
    const pid = (req.body?.plantId || req.query?.plantId || req.params?.plantId) as string;
    if (!pid) throw new AppError('plantId is required', 400, 'PLANT_REQUIRED');
    return pid;
  }
  if (!req.scope!.plantId) throw new AppError('No plant assigned', 403, 'NO_PLANT_ASSIGNED');
  return req.scope!.plantId;
}

// ==================== PLANT DASHBOARD ====================
export async function getPlantDashboard(req: Request, res: Response, next: NextFunction) {
  try {
    const plantId = resolvePlantId(req);
    const orgId = req.scope!.organizationId;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      milkAllTime,
      milkToday,
      prodAllTime,
      prodToday,
      todayPurchases,
      inventoryAgg,
      expensesAgg,
      galas,
    ] = await Promise.all([
      MilkCollection.aggregate([
        { $match: { organizationId: new mongoose.Types.ObjectId(orgId), plantId: new mongoose.Types.ObjectId(plantId), qualityStatus: 'ACCEPTED' } },
        { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' } } },
      ]),
      MilkCollection.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            plantId: new mongoose.Types.ObjectId(plantId),
            qualityStatus: 'ACCEPTED',
            collectionDate: { $gte: todayStart },
          },
        },
        { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' } } },
      ]),
      Production.aggregate([
        { $match: { organizationId: new mongoose.Types.ObjectId(orgId), plantId: new mongoose.Types.ObjectId(plantId), status: 'COMPLETED' } },
        { $group: { _id: null, totalMilkUsed: { $sum: '$inputMilkLitres' }, totalOutput: { $sum: '$outputQuantity' } } },
      ]),
      Production.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            plantId: new mongoose.Types.ObjectId(plantId),
            status: 'COMPLETED',
            productionDate: { $gte: todayStart },
          },
        },
        { $group: { _id: null, totalOutput: { $sum: '$outputQuantity' } } },
      ]),
      Purchase.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            plantId: new mongoose.Types.ObjectId(plantId),
            purchaseDate: { $gte: todayStart },
          },
        },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Inventory.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            locationType: 'PLANT',
            plantId: new mongoose.Types.ObjectId(plantId),
          },
        },
        { $group: { _id: null, totalQty: { $sum: '$quantityOnHand' }, stockValue: { $sum: { $multiply: ['$quantityOnHand', '$costPrice'] } } } },
      ]),
      Expense.aggregate([
        {
          $match: {
            organizationId: new mongoose.Types.ObjectId(orgId),
            locationType: 'PLANT',
            plantId: new mongoose.Types.ObjectId(plantId),
            status: 'RECORDED',
          },
        },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      GalaAccount.find({ organizationId: orgId, locationType: 'PLANT', plantId }).lean(),
    ]);

    const collected = milkAllTime[0]?.totalLitres || 0;
    const milkUsed = prodAllTime[0]?.totalMilkUsed || 0;
    const cashGala = galas.find((g) => g.accountType === GALA_TYPES.CASH_GALA)?.currentBalance || 0;
    const onlineGala = galas.find((g) => g.accountType === GALA_TYPES.ONLINE_GALA)?.currentBalance || 0;

    return sendSuccess(res, {
      totalMilkCollection: collected,
      todayMilkCollection: milkToday[0]?.totalLitres || 0,
      rawMilkStock: Math.max(0, Number((collected - milkUsed).toFixed(2))),
      totalProductionQuantity: prodAllTime[0]?.totalOutput || 0,
      todayProductionQuantity: prodToday[0]?.totalOutput || 0,
      finishedProductStock: inventoryAgg[0]?.totalQty || 0,
      finishedStockValue: inventoryAgg[0]?.stockValue || 0,
      todayPurchase: todayPurchases[0]?.total || 0,
      totalExpenses: expensesAgg[0]?.total || 0,
      cashGala,
      onlineGala,
    });
  } catch (err) {
    next(err);
  }
}

// ==================== SUPPLIERS ====================
export async function listSuppliers(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.scope!.plantId) {
      filter.$or = [{ plantId: req.scope!.plantId }, { plantId: null }];
    } else if (req.query.plantId) {
      filter.plantId = req.query.plantId;
    }
    if (req.query.supplierType) filter.supplierType = req.query.supplierType;

    const suppliers = await Supplier.find(filter).sort({ name: 1 }).lean();
    return sendSuccess(res, suppliers);
  } catch (err) {
    next(err);
  }
}

export async function createSupplier(req: Request, res: Response, next: NextFunction) {
  try {
    const plantId =
      req.user!.role === ROLES.SUPER_ADMIN
        ? req.body.plantId || null
        : req.scope!.plantId || null;

    const created = await Supplier.create({
      ...req.body,
      organizationId: req.scope!.organizationId,
      plantId,
      shopId: req.scope!.shopId || null,
      createdBy: req.user!.id,
    });
    return sendSuccess(res, created, 'Supplier created', 201);
  } catch (err) {
    next(err);
  }
}

// ==================== MILK PROCUREMENT ====================
export async function listMilkCollections(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.scope!.plantId) filter.plantId = req.scope!.plantId;
    else if (req.query.plantId) filter.plantId = req.query.plantId;

    const [rows, total] = await Promise.all([
      MilkCollection.find(filter)
        .populate('supplierId', 'name phone')
        .populate('plantId', 'name code')
        .sort({ collectionDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      MilkCollection.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Milk collections fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createMilkCollection(req: Request, res: Response, next: NextFunction) {
  try {
    const plantId = resolvePlantId(req);
    const data = req.body;
    const totalAmount =
      data.qualityStatus === 'REJECTED' ? 0 : Number((data.quantityLitres * data.ratePerLitre).toFixed(2));
    const paidAmount = data.paymentMethod === 'CREDIT' ? 0 : Math.min(totalAmount, data.paidAmount || totalAmount);
    const paymentStatus =
      totalAmount === 0 || paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

    const entry = await runInTransaction(async (session) => {
      const [created] = await MilkCollection.create(
        [
          {
            ...data,
            organizationId: req.scope!.organizationId,
            plantId,
            totalAmount,
            paidAmount,
            paymentStatus,
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      if (paidAmount > 0 && data.paymentMethod !== 'CREDIT') {
        const galaType = data.paymentMethod === 'CASH' ? GALA_TYPES.CASH_GALA : GALA_TYPES.ONLINE_GALA;
        await Payment.create(
          [
            {
              organizationId: req.scope!.organizationId,
              locationType: 'PLANT',
              plantId,
              referenceType: 'MILK_PROCUREMENT',
              referenceId: created._id,
              supplierId: data.supplierId,
              paymentMethod: data.paymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
              direction: 'OUT',
              amount: paidAmount,
              status: 'COMPLETED',
              galaType,
              notes: `Milk collection payment (${data.quantityLitres}L ${data.milkType})`,
              createdBy: req.user!.id,
            },
          ],
          session ? { session } : undefined
        );

        await recordGalaTransaction(
          {
            organizationId: req.scope!.organizationId,
            locationType: 'PLANT',
            plantId,
            accountType: galaType,
            transactionType: 'SUPPLIER_OUT',
            direction: 'OUT',
            amount: paidAmount,
            referenceType: 'MILK_PROCUREMENT',
            referenceId: String(created._id),
            reason: `Milk collection payment`,
            createdBy: req.user!.id,
          },
          session
        );
      }

      return created;
    });

    return sendSuccess(res, entry, 'Milk collection recorded', 201);
  } catch (err) {
    next(err);
  }
}

// ==================== PRODUCTION ====================
export async function listProductions(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.scope!.plantId) filter.plantId = req.scope!.plantId;
    else if (req.query.plantId) filter.plantId = req.query.plantId;

    const [rows, total] = await Promise.all([
      Production.find(filter)
        .populate('productId', 'name sku unit')
        .populate('plantId', 'name code')
        .sort({ productionDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Production.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Production records fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createProductionBatch(req: Request, res: Response, next: NextFunction) {
  try {
    const plantId = resolvePlantId(req);
    const data = req.body;

    const result = await runInTransaction(async (session) => {
      const product = await Product.findOne({
        _id: data.productId,
        organizationId: req.scope!.organizationId,
        isDeleted: false,
      }).session(session || null);
      if (!product) throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');

      const prodDate = data.productionDate ? new Date(data.productionDate) : new Date();
      const expiryDate = data.expiryDate
        ? new Date(data.expiryDate)
        : new Date(prodDate.getTime() + (product.shelfLifeDays || 3) * 86400000);
      const batchNumber = (
        data.batchNumber || `${product.sku}-${prodDate.toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`
      ).toUpperCase();

      const costPerUnit =
        data.outputQuantity > 0
          ? Number(((data.productionCost || 0) / data.outputQuantity).toFixed(2))
          : product.purchasePrice;

      // Deduct any raw material inventory items specified with productId
      for (const mat of data.inputMaterials || []) {
        if (mat.productId && mat.quantity > 0) {
          await deductStockFEFO(
            {
              organizationId: req.scope!.organizationId,
              locationType: 'PLANT',
              plantId,
              productId: mat.productId,
              quantity: mat.quantity,
              movementType: 'PRODUCTION_OUT',
              referenceType: 'PRODUCTION',
              reason: `Used in production batch ${batchNumber}`,
              createdBy: req.user!.id,
            },
            session
          );
        }
      }

      const [production] = await Production.create(
        [
          {
            organizationId: req.scope!.organizationId,
            plantId,
            batchNumber,
            productId: product._id,
            productionDate: prodDate,
            expiryDate,
            inputMilkLitres: data.inputMilkLitres || 0,
            inputMaterials: data.inputMaterials || [],
            outputQuantity: data.outputQuantity,
            wastageQuantity: data.wastageQuantity || 0,
            productionCost: data.productionCost || 0,
            costPerUnit: costPerUnit || product.purchasePrice,
            status: 'COMPLETED',
            notes: data.notes || '',
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      const [batch] = await ProductionBatch.create(
        [
          {
            organizationId: req.scope!.organizationId,
            plantId,
            productionId: production._id,
            productId: product._id,
            batchNumber,
            manufacturedDate: prodDate,
            expiryDate,
            initialQuantity: data.outputQuantity,
            remainingQuantity: data.outputQuantity,
            costPerUnit: costPerUnit || product.purchasePrice,
            status: 'ACTIVE',
          },
        ],
        session ? { session } : undefined
      );

      await addStock(
        {
          organizationId: req.scope!.organizationId,
          locationType: 'PLANT',
          plantId,
          productId: String(product._id),
          batchNumber,
          manufacturedDate: prodDate,
          expiryDate,
          quantity: data.outputQuantity,
          costPrice: costPerUnit || product.purchasePrice,
          movementType: 'PRODUCTION_IN',
          referenceType: 'PRODUCTION',
          referenceId: String(production._id),
          reason: `Production Batch ${batchNumber}`,
          createdBy: req.user!.id,
        },
        session
      );

      await recordAuditLog(
        {
          organizationId: req.scope!.organizationId,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          plantId,
          action: 'CREATE_PRODUCTION',
          entityType: 'Production',
          entityId: String(production._id),
          afterData: { batchNumber, productId: product._id, outputQuantity: data.outputQuantity },
        },
        session
      );

      return { production, batch };
    });

    return sendSuccess(res, result, 'Production batch completed and stock added', 201);
  } catch (err) {
    next(err);
  }
}

// ==================== PURCHASES ====================
export async function listPurchases(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };
    if (req.scope!.plantId) filter.plantId = req.scope!.plantId;
    if (req.scope!.shopId) filter.shopId = req.scope!.shopId;
    if (req.user!.role === ROLES.SUPER_ADMIN) {
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
    }

    const [rows, total] = await Promise.all([
      Purchase.find(filter)
        .populate('supplierId', 'name phone')
        .sort({ purchaseDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Purchase.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Purchases fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createPurchase(req: Request, res: Response, next: NextFunction) {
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
      if (!plantId && !shopId) return next(new AppError('plantId or shopId is required', 400, 'LOCATION_REQUIRED'));
    }

    const result = await runInTransaction(async (session) => {
      let subtotal = 0;
      let taxAmount = 0;
      const preparedItems: Array<{
        productId: mongoose.Types.ObjectId;
        batchNumber: string;
        expiryDate: Date | null;
        quantity: number;
        rate: number;
        taxRate: number;
        taxAmount: number;
        discountAmount: number;
        totalAmount: number;
      }> = [];

      for (const line of data.items) {
        const lineSub = line.quantity * line.rate - (line.discountAmount || 0);
        const lineTax = Number(((lineSub * (line.taxRate || 0)) / 100).toFixed(2));
        const lineTotal = Number((lineSub + lineTax).toFixed(2));
        subtotal += line.quantity * line.rate;
        taxAmount += lineTax;

        preparedItems.push({
          productId: new mongoose.Types.ObjectId(line.productId),
          batchNumber: (line.batchNumber || 'GENERAL').toUpperCase(),
          expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
          quantity: line.quantity,
          rate: line.rate,
          taxRate: line.taxRate || 0,
          taxAmount: lineTax,
          discountAmount: line.discountAmount || 0,
          totalAmount: lineTotal,
        });
      }

      const totalAmount = Math.max(0, Number((subtotal - (data.discountAmount || 0) + taxAmount).toFixed(2)));
      const paidAmount =
        data.paymentMethod === 'CREDIT' ? 0 : Math.min(totalAmount, data.paidAmount ?? totalAmount);
      const paymentStatus = paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

      const [purchase] = await Purchase.create(
        [
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            supplierId: data.supplierId,
            invoiceNumber: data.invoiceNumber,
            purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : new Date(),
            subtotal,
            taxAmount,
            discountAmount: data.discountAmount || 0,
            totalAmount,
            paidAmount,
            paymentMethod: data.paymentMethod,
            paymentStatus,
            notes: data.notes || '',
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      const items = await PurchaseItem.insertMany(
        preparedItems.map((i) => ({ ...i, organizationId: req.scope!.organizationId, purchaseId: purchase._id })),
        { session: session || undefined }
      );

      for (const item of preparedItems) {
        await addStock(
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            productId: String(item.productId),
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            quantity: item.quantity,
            costPrice: item.rate,
            movementType: 'PURCHASE_IN',
            referenceType: 'PURCHASE',
            referenceId: String(purchase._id),
            reason: `Purchase Invoice ${data.invoiceNumber}`,
            createdBy: req.user!.id,
          },
          session
        );
      }

      if (paidAmount > 0 && data.paymentMethod !== 'CREDIT') {
        const galaType = data.paymentMethod === 'CASH' ? GALA_TYPES.CASH_GALA : GALA_TYPES.ONLINE_GALA;
        await Payment.create(
          [
            {
              organizationId: req.scope!.organizationId,
              locationType,
              plantId,
              shopId,
              referenceType: 'PURCHASE',
              referenceId: purchase._id,
              supplierId: data.supplierId,
              paymentMethod: data.paymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
              direction: 'OUT',
              amount: paidAmount,
              status: 'COMPLETED',
              galaType,
              notes: `Purchase Invoice ${data.invoiceNumber}`,
              createdBy: req.user!.id,
            },
          ],
          session ? { session } : undefined
        );

        await recordGalaTransaction(
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            accountType: galaType,
            transactionType: 'PURCHASE_OUT',
            direction: 'OUT',
            amount: paidAmount,
            referenceType: 'PURCHASE',
            referenceId: String(purchase._id),
            reason: `Purchase Invoice ${data.invoiceNumber}`,
            createdBy: req.user!.id,
          },
          session
        );
      }

      return { purchase, items };
    });

    return sendSuccess(res, result, 'Purchase recorded and stock updated', 201);
  } catch (err) {
    next(err);
  }
}
