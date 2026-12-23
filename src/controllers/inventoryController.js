"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordShopTransferPaymentSchema = exports.recordTransferPaymentSchema = exports.receiveTransferSchema = exports.dispatchTransferSchema = exports.adjustStockSchema = void 0;
exports.recordShopTransferPaymentHandler = recordShopTransferPaymentHandler;
exports.listInventory = listInventory;
exports.listStockMovements = listStockMovements;
exports.getInventoryAlerts = getInventoryAlerts;
exports.adjustStock = adjustStock;
exports.listTransfers = listTransfers;
exports.dispatchTransfer = dispatchTransfer;
exports.receiveTransfer = receiveTransfer;
exports.recordTransferPaymentHandler = recordTransferPaymentHandler;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const inventoryService_1 = require("../services/inventoryService");
const transferService_1 = require("../services/transferService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
exports.adjustStockSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    productId: zod_1.z.string().min(1),
    batchNumber: zod_1.z.string().optional(),
    expiryDate: zod_1.z.string().nullable().optional(),
    adjustmentType: zod_1.z.enum(['IN', 'ADJUSTMENT_ADD', 'ADJUSTMENT_SUB', 'DAMAGE', 'EXPIRED']),
    quantity: zod_1.z.coerce.number().positive(),
    costPrice: zod_1.z.coerce.number().min(0).optional(),
    reason: zod_1.z.string().min(2),
});
exports.dispatchTransferSchema = zod_1.z.object({
    fromPlantId: zod_1.z.string().optional(),
    toShopId: zod_1.z.string().min(1),
    notes: zod_1.z.string().optional().default(''),
    paidAmount: zod_1.z.coerce.number().min(0).optional().default(0),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']).optional().default('CASH'),
    paymentNote: zod_1.z.string().optional().default(''),
    updateGala: zod_1.z.boolean().optional().default(false),
    idempotencyKey: zod_1.z.string().optional(),
    items: zod_1.z
        .array(zod_1.z.object({
        productId: zod_1.z.string().min(1),
        quantity: zod_1.z.coerce.number().positive(),
        unitRate: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
        batchNumber: zod_1.z.string().optional(),
    }))
        .min(1),
});
exports.recordTransferPaymentSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']).optional().default('CASH'),
    note: zod_1.z.string().optional().default(''),
    updateGala: zod_1.z.boolean().optional().default(false),
    idempotencyKey: zod_1.z.string().optional(),
});
exports.recordShopTransferPaymentSchema = zod_1.z.object({
    toShopId: zod_1.z.string().min(1),
    fromPlantId: zod_1.z.string().nullable().optional(),
    priorityTransferId: zod_1.z.string().nullable().optional(),
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']).optional().default('CASH'),
    note: zod_1.z.string().optional().default(''),
    updateGala: zod_1.z.boolean().optional().default(false),
    idempotencyKey: zod_1.z.string().optional(),
});
exports.receiveTransferSchema = zod_1.z.object({
    notes: zod_1.z.string().optional().default(''),
    items: zod_1.z
        .array(zod_1.z.object({
        transferItemId: zod_1.z.string().min(1),
        receivedQuantity: zod_1.z.coerce.number().min(0),
        damagedQuantity: zod_1.z.coerce.number().min(0).default(0),
        shortageQuantity: zod_1.z.coerce.number().min(0).default(0),
    }))
        .min(1),
});
async function listInventory(req, res, next) {
    try {
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.locationType = 'PLANT';
            filter.plantId = req.scope.plantId;
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.locationType = 'SHOP';
            filter.shopId = req.scope.shopId;
        }
        else {
            if (req.query.locationType)
                filter.locationType = req.query.locationType;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.productId)
            filter.productId = req.query.productId;
        const hideCost = [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_STAFF].includes(req.user.role);
        const productFields = hideCost
            ? 'name sku unit minStock defaultSellingPrice categoryId'
            : 'name sku unit minStock defaultSellingPrice purchasePrice categoryId';
        const items = await models_1.Inventory.find(filter)
            .populate('productId', productFields)
            .populate('plantId', 'name code')
            .populate('shopId', 'name code')
            .sort({ expiryDate: 1, updatedAt: -1 })
            .lean();
        const sanitizedItems = hideCost
            ? items.map(({ costPrice, ...rest }) => rest)
            : items;
        return (0, apiResponse_1.sendSuccess)(res, sanitizedItems);
    }
    catch (err) {
        next(err);
    }
}
async function listStockMovements(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.locationType = 'PLANT';
            filter.plantId = req.scope.plantId;
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.locationType = 'SHOP';
            filter.shopId = req.scope.shopId;
        }
        else {
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.productId)
            filter.productId = req.query.productId;
        const [rows, total] = await Promise.all([
            models_1.StockMovement.find(filter)
                .populate('productId', 'name sku unit')
                .populate('createdBy', 'name role')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.StockMovement.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Stock movements fetched', 200, {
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
async function getInventoryAlerts(req, res, next) {
    try {
        const settings = await models_1.BusinessSettings.findOne({ organizationId: req.scope.organizationId }).lean();
        const alertDays = settings?.expiryAlertDays || 3;
        const expiryCutoff = new Date(Date.now() + alertDays * 86400000);
        const filter = { organizationId: req.scope.organizationId, quantityOnHand: { $gte: 0 } };
        if (req.scope.plantId) {
            filter.locationType = 'PLANT';
            filter.plantId = req.scope.plantId;
        }
        else if (req.scope.shopId) {
            filter.locationType = 'SHOP';
            filter.shopId = req.scope.shopId;
        }
        const items = await models_1.Inventory.find(filter)
            .populate('productId', 'name sku unit minStock isActive isDeleted')
            .populate('plantId', 'name code')
            .populate('shopId', 'name code')
            .lean();
        const activeItems = items.filter((i) => i.productId && !i.productId.isDeleted && i.productId.isActive !== false);
        const expiringSoon = activeItems.filter((i) => i.quantityOnHand > 0 && i.expiryDate && new Date(i.expiryDate) <= expiryCutoff);
        const groupedByLocProd = new Map();
        for (const i of activeItems) {
            const locKey = `${i.locationType}:${i.plantId?._id || i.shopId?._id || 'ORG'}:${i.productId._id}`;
            const prev = groupedByLocProd.get(locKey);
            const avail = Math.max(0, (i.quantityOnHand || 0) - (i.quantityReserved || 0));
            if (prev) {
                prev.quantityOnHand += i.quantityOnHand || 0;
                prev.quantityReserved += i.quantityReserved || 0;
                prev.available += avail;
            }
            else {
                groupedByLocProd.set(locKey, {
                    ...i,
                    quantityOnHand: i.quantityOnHand || 0,
                    quantityReserved: i.quantityReserved || 0,
                    available: avail,
                });
            }
        }
        const lowStock = Array.from(groupedByLocProd.values()).filter((row) => {
            const threshold = row.productId?.minStock ?? settings?.lowStockThresholdDefault ?? 10;
            return row.available <= threshold;
        });
        return (0, apiResponse_1.sendSuccess)(res, { expiringSoon, lowStock });
    }
    catch (err) {
        next(err);
    }
}
async function adjustStock(req, res, next) {
    try {
        const data = req.body;
        let locationType = data.locationType || 'PLANT';
        let plantId = null;
        let shopId = null;
        if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            locationType = 'PLANT';
            plantId = req.scope.plantId;
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            locationType = 'SHOP';
            shopId = req.scope.shopId;
        }
        else {
            if (data.shopId) {
                locationType = 'SHOP';
                shopId = data.shopId;
                plantId = null;
            }
            else if (data.plantId) {
                locationType = 'PLANT';
                plantId = data.plantId;
                shopId = null;
            }
            if (!plantId && !shopId)
                return next(new apiResponse_1.AppError('plantId or shopId required', 400, 'LOCATION_REQUIRED'));
            if (locationType === 'SHOP') {
                const shopExists = await models_1.Shop.findOne({ _id: shopId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
                if (!shopExists)
                    return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
            }
            else {
                const plantExists = await models_1.Plant.findOne({ _id: plantId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
                if (!plantExists)
                    return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
            }
        }
        const product = await models_1.Product.findOne({
            _id: data.productId,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        }).lean();
        if (!product)
            return next(new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND'));
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (data.adjustmentType === 'IN' || data.adjustmentType === 'ADJUSTMENT_ADD') {
                return (0, inventoryService_1.addStock)({
                    organizationId: req.scope.organizationId,
                    locationType,
                    plantId,
                    shopId,
                    productId: data.productId,
                    batchNumber: data.batchNumber || 'GENERAL',
                    expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
                    quantity: data.quantity,
                    costPrice: data.costPrice ?? product.purchasePrice,
                    movementType: data.adjustmentType === 'IN' ? 'IN' : 'ADJUSTMENT',
                    referenceType: 'MANUAL_ADJUSTMENT',
                    reason: data.reason,
                    createdBy: req.user.id,
                }, session);
            }
            else {
                const movementType = data.adjustmentType === 'DAMAGE'
                    ? 'DAMAGE'
                    : data.adjustmentType === 'EXPIRED'
                        ? 'EXPIRED'
                        : 'ADJUSTMENT';
                return (0, inventoryService_1.deductStockFEFO)({
                    organizationId: req.scope.organizationId,
                    locationType,
                    plantId,
                    shopId,
                    productId: data.productId,
                    batchNumber: data.batchNumber,
                    quantity: data.quantity,
                    movementType,
                    referenceType: 'MANUAL_ADJUSTMENT',
                    reason: data.reason,
                    createdBy: req.user.id,
                }, session);
            }
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Stock adjusted successfully');
    }
    catch (err) {
        next(err);
    }
}
// ==================== STOCK TRANSFERS ====================
async function listTransfers(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.fromPlantId = new mongoose_1.default.Types.ObjectId(req.scope.plantId);
        }
        else if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.toShopId = new mongoose_1.default.Types.ObjectId(req.scope.shopId);
        }
        else {
            if (req.query.fromPlantId)
                filter.fromPlantId = new mongoose_1.default.Types.ObjectId(String(req.query.fromPlantId));
            if (req.query.toShopId)
                filter.toShopId = new mongoose_1.default.Types.ObjectId(String(req.query.toShopId));
        }
        const summaryFilter = { ...filter, organizationId: new mongoose_1.default.Types.ObjectId(req.scope.organizationId) };
        if (req.query.status)
            filter.status = req.query.status;
        if (req.query.paymentStatus)
            filter.paymentStatus = req.query.paymentStatus;
        const [transfers, total, summaryAgg, shopBalancesAgg] = await Promise.all([
            models_1.StockTransfer.find(filter)
                .populate('fromPlantId', 'name code')
                .populate('toShopId', 'name code')
                .populate('dispatchedBy', 'name')
                .populate('receivedBy', 'name')
                .populate('payments.recordedBy', 'name role')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.StockTransfer.countDocuments(filter),
            models_1.StockTransfer.aggregate([
                { $match: summaryFilter },
                {
                    $group: {
                        _id: null,
                        totalTransfers: { $sum: 1 },
                        totalAmount: { $sum: { $ifNull: ['$totalAmount', 0] } },
                        totalPaid: { $sum: { $ifNull: ['$paidAmount', 0] } },
                        totalPending: { $sum: { $ifNull: ['$pendingAmount', 0] } },
                    },
                },
            ]),
            models_1.StockTransfer.aggregate([
                { $match: summaryFilter },
                {
                    $group: {
                        _id: { toShopId: '$toShopId', fromPlantId: '$fromPlantId' },
                        challanCount: { $sum: 1 },
                        totalAmount: { $sum: { $ifNull: ['$totalAmount', 0] } },
                        totalPaid: { $sum: { $ifNull: ['$paidAmount', 0] } },
                        totalPending: { $sum: { $ifNull: ['$pendingAmount', 0] } },
                    },
                },
                { $lookup: { from: 'shops', localField: '_id.toShopId', foreignField: '_id', as: 'shop' } },
                { $unwind: { path: '$shop', preserveNullAndEmptyArrays: true } },
                { $lookup: { from: 'plants', localField: '_id.fromPlantId', foreignField: '_id', as: 'plant' } },
                { $unwind: { path: '$plant', preserveNullAndEmptyArrays: true } },
                {
                    $project: {
                        shopId: '$_id.toShopId',
                        plantId: '$_id.fromPlantId',
                        shopName: { $ifNull: ['$shop.name', 'Shop'] },
                        shopCode: { $ifNull: ['$shop.code', ''] },
                        plantName: { $ifNull: ['$plant.name', 'Plant'] },
                        challanCount: 1,
                        totalAmount: { $round: ['$totalAmount', 2] },
                        totalPaid: { $round: ['$totalPaid', 2] },
                        totalPending: { $round: ['$totalPending', 2] },
                    },
                },
                { $sort: { totalPending: -1, totalAmount: -1 } },
            ]),
        ]);
        const hideUnitCost = [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_STAFF].includes(req.user.role);
        const transferIds = transfers.map((t) => t._id);
        const items = await models_1.StockTransferItem.find({ stockTransferId: { $in: transferIds } })
            .select(hideUnitCost ? '-unitCost' : undefined)
            .populate('productId', 'name sku unit')
            .lean();
        const enriched = transfers.map((t) => ({
            ...t,
            totalAmount: Number((t.totalAmount || 0).toFixed(2)),
            paidAmount: Number((t.paidAmount || 0).toFixed(2)),
            pendingAmount: Number((t.pendingAmount || 0).toFixed(2)),
            paymentStatus: t.paymentStatus || ((t.totalAmount || 0) <= 0 ? 'PAID' : 'UNPAID'),
            items: items.filter((i) => String(i.stockTransferId) === String(t._id)),
        }));
        const sumRow = summaryAgg[0] || { totalTransfers: 0, totalAmount: 0, totalPaid: 0, totalPending: 0 };
        return (0, apiResponse_1.sendSuccess)(res, enriched, 'Transfers fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            summary: {
                totalTransfers: sumRow.totalTransfers || 0,
                totalAmount: Number((sumRow.totalAmount || 0).toFixed(2)),
                totalPaid: Number((sumRow.totalPaid || 0).toFixed(2)),
                totalPending: Number((sumRow.totalPending || 0).toFixed(2)),
            },
            shopBalances: shopBalancesAgg,
        });
    }
    catch (err) {
        next(err);
    }
}
async function dispatchTransfer(req, res, next) {
    try {
        const fromPlantId = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.body.fromPlantId : req.scope.plantId;
        if (!fromPlantId)
            return next(new apiResponse_1.AppError('fromPlantId is required', 400, 'PLANT_REQUIRED'));
        const result = await (0, transferService_1.createAndDispatchStockTransfer)({
            organizationId: req.scope.organizationId,
            fromPlantId,
            toShopId: req.body.toShopId,
            userId: req.user.id,
            userRole: req.user.role,
            notes: req.body.notes,
            paidAmount: req.body.paidAmount,
            paymentMethod: req.body.paymentMethod,
            paymentNote: req.body.paymentNote,
            updateGala: req.body.updateGala,
            idempotencyKey: req.body.idempotencyKey,
            items: req.body.items,
        });
        const hideUnitCost = [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_STAFF].includes(req.user.role);
        const safeResult = hideUnitCost && result?.items
            ? {
                ...result,
                items: result.items.map((it) => {
                    const obj = typeof it.toObject === 'function' ? it.toObject() : { ...it };
                    delete obj.unitCost;
                    return obj;
                }),
            }
            : result;
        return (0, apiResponse_1.sendSuccess)(res, safeResult, 'Stock transfer dispatched', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function receiveTransfer(req, res, next) {
    try {
        let shopId = req.scope.shopId;
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            const tr = await models_1.StockTransfer.findById(req.params.id).lean();
            if (!tr)
                return next(new apiResponse_1.AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND'));
            shopId = String(tr.toShopId);
        }
        if (!shopId)
            return next(new apiResponse_1.AppError('shopId required', 400, 'SHOP_REQUIRED'));
        const result = await (0, transferService_1.receiveStockTransfer)({
            organizationId: req.scope.organizationId,
            transferId: String(req.params.id),
            shopId,
            userId: req.user.id,
            userRole: req.user.role,
            notes: req.body.notes,
            items: req.body.items,
        });
        const hideUnitCost = [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.PLANT_STAFF].includes(req.user.role);
        const safeResult = hideUnitCost && result?.items
            ? {
                ...result,
                items: result.items.map((it) => {
                    const obj = typeof it.toObject === 'function' ? it.toObject() : { ...it };
                    delete obj.unitCost;
                    return obj;
                }),
            }
            : result;
        return (0, apiResponse_1.sendSuccess)(res, safeResult, 'Stock transfer received and shop inventory updated');
    }
    catch (err) {
        next(err);
    }
}
async function recordTransferPaymentHandler(req, res, next) {
    try {
        const result = await (0, transferService_1.recordTransferPayment)({
            organizationId: req.scope.organizationId,
            transferId: String(req.params.id),
            plantId: req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF ? req.scope.plantId : null,
            shopId: req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF ? req.scope.shopId : null,
            userId: req.user.id,
            userRole: req.user.role,
            amount: req.body.amount,
            paymentMethod: req.body.paymentMethod,
            note: req.body.note,
            updateGala: req.body.updateGala,
            idempotencyKey: req.body.idempotencyKey,
        });
        return (0, apiResponse_1.sendSuccess)(res, result.transfer, result.duplicatePrevented ? 'Payment already recorded' : 'Transfer payment recorded');
    }
    catch (err) {
        next(err);
    }
}
async function recordShopTransferPaymentHandler(req, res, next) {
    try {
        const isPlantRole = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF;
        const isShopRole = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF;
        const toShopId = isShopRole ? String(req.scope.shopId) : String(req.body.toShopId);
        const fromPlantId = isPlantRole ? String(req.scope.plantId) : (req.body.fromPlantId ? String(req.body.fromPlantId) : null);
        const result = await (0, transferService_1.recordShopTransferPayment)({
            organizationId: req.scope.organizationId,
            fromPlantId,
            toShopId,
            priorityTransferId: req.body.priorityTransferId || null,
            userId: req.user.id,
            userRole: req.user.role,
            amount: req.body.amount,
            paymentMethod: req.body.paymentMethod,
            note: req.body.note,
            updateGala: req.body.updateGala,
            idempotencyKey: req.body.idempotencyKey,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, result.duplicatePrevented
            ? 'Payment already recorded'
            : `Settled ₹${result.totalApplied.toFixed(2)} across ${result.settledTransfers.length} transfer(s)`);
    }
    catch (err) {
        next(err);
    }
}
