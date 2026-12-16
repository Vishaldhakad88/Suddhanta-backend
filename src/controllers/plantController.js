"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.purchaseSchema = exports.productionSchema = exports.milkCollectionSchema = exports.supplierSchema = void 0;
exports.getPlantDashboard = getPlantDashboard;
exports.listSuppliers = listSuppliers;
exports.createSupplier = createSupplier;
exports.listMilkCollections = listMilkCollections;
exports.createMilkCollection = createMilkCollection;
exports.listProductions = listProductions;
exports.createProductionBatch = createProductionBatch;
exports.listPurchases = listPurchases;
exports.createPurchase = createPurchase;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const galaService_1 = require("../services/galaService");
const inventoryService_1 = require("../services/inventoryService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
exports.supplierSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    phone: zod_1.z.string().min(8),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    address: zod_1.z.string().optional().default(''),
    supplierType: zod_1.z.enum(['FARMER', 'RAW_MATERIAL', 'PACKAGING', 'GENERAL']).default('FARMER'),
    defaultMilkRate: zod_1.z.coerce.number().min(0).optional().default(45),
    bankDetails: zod_1.z.string().optional().default(''),
    gstNumber: zod_1.z.string().optional().default(''),
    plantId: zod_1.z.string().nullable().optional(),
});
exports.milkCollectionSchema = zod_1.z.object({
    supplierId: zod_1.z.string().min(1),
    plantId: zod_1.z.string().optional(),
    shift: zod_1.z.enum(['MORNING', 'EVENING']).default('MORNING'),
    milkType: zod_1.z.enum(['COW', 'BUFFALO', 'MIXED']).default('COW'),
    quantityLitres: zod_1.z.coerce.number().positive(),
    fatPercent: zod_1.z.coerce.number().min(0).max(15),
    snfPercent: zod_1.z.coerce.number().min(0).max(15),
    temperature: zod_1.z.coerce.number().optional().default(4.5),
    lactometerReading: zod_1.z.coerce.number().optional().default(28),
    qualityStatus: zod_1.z.enum(['ACCEPTED', 'REJECTED']).default('ACCEPTED'),
    ratePerLitre: zod_1.z.coerce.number().min(0),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE', 'CREDIT']).default('CREDIT'),
    paidAmount: zod_1.z.coerce.number().min(0).optional(),
    notes: zod_1.z.string().optional().default(''),
});
exports.productionSchema = zod_1.z.object({
    plantId: zod_1.z.string().optional(),
    productId: zod_1.z.string().min(1),
    batchNumber: zod_1.z.string().min(2).optional(),
    productionDate: zod_1.z.string().optional(),
    expiryDate: zod_1.z.string().optional(),
    inputMilkLitres: zod_1.z.coerce.number().min(0).default(0),
    inputMaterials: zod_1.z
        .array(zod_1.z.object({
        productId: zod_1.z.string().nullable().optional(),
        materialName: zod_1.z.string().min(1),
        quantity: zod_1.z.coerce.number().min(0),
        unit: zod_1.z.string().default('Litre'),
        cost: zod_1.z.coerce.number().min(0).default(0),
    }))
        .optional()
        .default([]),
    outputQuantity: zod_1.z.coerce.number().positive(),
    wastageQuantity: zod_1.z.coerce.number().min(0).default(0),
    productionCost: zod_1.z.coerce.number().min(0).default(0),
    notes: zod_1.z.string().optional().default(''),
});
exports.purchaseSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    supplierId: zod_1.z.string().min(1),
    invoiceNumber: zod_1.z.string().min(1),
    purchaseDate: zod_1.z.string().optional(),
    discountAmount: zod_1.z.coerce.number().min(0).default(0),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE', 'CREDIT']).default('CASH'),
    paidAmount: zod_1.z.coerce.number().min(0).optional(),
    notes: zod_1.z.string().optional().default(''),
    items: zod_1.z
        .array(zod_1.z.object({
        productId: zod_1.z.string().min(1),
        batchNumber: zod_1.z.string().optional().default('GENERAL'),
        expiryDate: zod_1.z.string().nullable().optional(),
        quantity: zod_1.z.coerce.number().positive(),
        rate: zod_1.z.coerce.number().min(0),
        taxRate: zod_1.z.coerce.number().min(0).default(0),
        discountAmount: zod_1.z.coerce.number().min(0).default(0),
    }))
        .min(1),
});
function resolvePlantId(req) {
    if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
        const pid = (req.body?.plantId || req.query?.plantId || req.params?.plantId);
        if (!pid)
            throw new apiResponse_1.AppError('plantId is required', 400, 'PLANT_REQUIRED');
        return pid;
    }
    if (!req.scope.plantId)
        throw new apiResponse_1.AppError('No plant assigned', 403, 'NO_PLANT_ASSIGNED');
    return req.scope.plantId;
}
// ==================== PLANT DASHBOARD ====================
async function getPlantDashboard(req, res, next) {
    try {
        const plantId = resolvePlantId(req);
        const orgId = req.scope.organizationId;
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const [milkAllTime, milkToday, prodAllTime, prodToday, todayPurchases, inventoryAgg, expensesAgg, galas,] = await Promise.all([
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: new mongoose_1.default.Types.ObjectId(orgId), plantId: new mongoose_1.default.Types.ObjectId(plantId), qualityStatus: 'ACCEPTED' } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' } } },
            ]),
            models_1.MilkCollection.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                        qualityStatus: 'ACCEPTED',
                        collectionDate: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' } } },
            ]),
            models_1.Production.aggregate([
                { $match: { organizationId: new mongoose_1.default.Types.ObjectId(orgId), plantId: new mongoose_1.default.Types.ObjectId(plantId), status: 'COMPLETED' } },
                { $group: { _id: null, totalMilkUsed: { $sum: '$inputMilkLitres' }, totalOutput: { $sum: '$outputQuantity' } } },
            ]),
            models_1.Production.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                        status: 'COMPLETED',
                        productionDate: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, totalOutput: { $sum: '$outputQuantity' } } },
            ]),
            models_1.Purchase.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                        purchaseDate: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.Inventory.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        locationType: 'PLANT',
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                    },
                },
                { $group: { _id: null, totalQty: { $sum: '$quantityOnHand' }, stockValue: { $sum: { $multiply: ['$quantityOnHand', '$costPrice'] } } } },
            ]),
            models_1.Expense.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        locationType: 'PLANT',
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                        status: 'RECORDED',
                    },
                },
                { $group: { _id: null, total: { $sum: '$amount' } } },
            ]),
            models_1.GalaAccount.find({ organizationId: orgId, locationType: 'PLANT', plantId }).lean(),
        ]);
        const collected = milkAllTime[0]?.totalLitres || 0;
        const milkUsed = prodAllTime[0]?.totalMilkUsed || 0;
        const cashGala = galas.find((g) => g.accountType === constants_1.GALA_TYPES.CASH_GALA)?.currentBalance || 0;
        const onlineGala = galas.find((g) => g.accountType === constants_1.GALA_TYPES.ONLINE_GALA)?.currentBalance || 0;
        return (0, apiResponse_1.sendSuccess)(res, {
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
    }
    catch (err) {
        next(err);
    }
}
// ==================== SUPPLIERS ====================
async function listSuppliers(req, res, next) {
    try {
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
            filter.shopId = null;
        }
        else {
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.supplierType)
            filter.supplierType = req.query.supplierType;
        const suppliers = await models_1.Supplier.find(filter).sort({ name: 1 }).lean();
        return (0, apiResponse_1.sendSuccess)(res, suppliers);
    }
    catch (err) {
        next(err);
    }
}
async function createSupplier(req, res, next) {
    try {
        const plantId = req.user.role === constants_1.ROLES.SUPER_ADMIN
            ? req.body.plantId || null
            : req.scope.plantId || null;
        const created = await models_1.Supplier.create({
            ...req.body,
            organizationId: req.scope.organizationId,
            plantId,
            shopId: req.scope.shopId || null,
            createdBy: req.user.id,
        });
        return (0, apiResponse_1.sendSuccess)(res, created, 'Supplier created', 201);
    }
    catch (err) {
        next(err);
    }
}
// ==================== MILK PROCUREMENT ====================
async function listMilkCollections(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.scope.plantId)
            filter.plantId = req.scope.plantId;
        else if (req.query.plantId)
            filter.plantId = req.query.plantId;
        const [rows, total] = await Promise.all([
            models_1.MilkCollection.find(filter)
                .populate('supplierId', 'name phone')
                .populate('plantId', 'name code')
                .sort({ collectionDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.MilkCollection.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Milk collections fetched', 200, {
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
async function createMilkCollection(req, res, next) {
    try {
        const plantId = resolvePlantId(req);
        const data = req.body;
        const supplier = await models_1.Supplier.findOne({ _id: data.supplierId, organizationId: req.scope.organizationId }).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Supplier not found', 404, 'SUPPLIER_NOT_FOUND'));
        const totalAmount = data.qualityStatus === 'REJECTED' ? 0 : Number((data.quantityLitres * data.ratePerLitre).toFixed(2));
        const paidAmount = data.paymentMethod === 'CREDIT'
            ? 0
            : Math.min(totalAmount, data.paidAmount !== undefined ? data.paidAmount : totalAmount);
        const paymentStatus = totalAmount === 0 || paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
        const entry = await (0, transaction_1.runInTransaction)(async (session) => {
            const [created] = await models_1.MilkCollection.create([
                {
                    ...data,
                    organizationId: req.scope.organizationId,
                    plantId,
                    totalAmount,
                    paidAmount,
                    paymentStatus,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            if (paidAmount > 0 && data.paymentMethod !== 'CREDIT') {
                const galaType = data.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                await models_1.Payment.create([
                    {
                        organizationId: req.scope.organizationId,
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
                        createdBy: req.user.id,
                    },
                ], session ? { session } : undefined);
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType: 'PLANT',
                    plantId,
                    accountType: galaType,
                    transactionType: 'SUPPLIER_OUT',
                    direction: 'OUT',
                    amount: paidAmount,
                    referenceType: 'MILK_PROCUREMENT',
                    referenceId: String(created._id),
                    reason: `Milk collection payment`,
                    createdBy: req.user.id,
                }, session);
            }
            return created;
        });
        return (0, apiResponse_1.sendSuccess)(res, entry, 'Milk collection recorded', 201);
    }
    catch (err) {
        next(err);
    }
}
// ==================== PRODUCTION ====================
async function listProductions(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.scope.plantId)
            filter.plantId = req.scope.plantId;
        else if (req.query.plantId)
            filter.plantId = req.query.plantId;
        const [rows, total] = await Promise.all([
            models_1.Production.find(filter)
                .populate('productId', 'name sku unit')
                .populate('plantId', 'name code')
                .sort({ productionDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Production.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Production records fetched', 200, {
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
async function createProductionBatch(req, res, next) {
    try {
        const plantId = resolvePlantId(req);
        const data = req.body;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            const product = await models_1.Product.findOne({
                _id: data.productId,
                organizationId: req.scope.organizationId,
                isDeleted: false,
            }).session(session || null);
            if (!product)
                throw new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
            const prodDate = data.productionDate ? new Date(data.productionDate) : new Date();
            const expiryDate = data.expiryDate
                ? new Date(data.expiryDate)
                : new Date(prodDate.getTime() + (product.shelfLifeDays || 3) * 86400000);
            const batchNumber = (data.batchNumber || `${product.sku}-${prodDate.toISOString().slice(2, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`).toUpperCase();
            if ((data.inputMilkLitres || 0) > 0) {
                const plantObjectId = new mongoose_1.default.Types.ObjectId(plantId);
                const [milkAgg, usedAgg] = await Promise.all([
                    models_1.MilkCollection.aggregate([
                        { $match: { plantId: plantObjectId, qualityStatus: 'ACCEPTED' } },
                        { $group: { _id: null, total: { $sum: '$quantityLitres' } } },
                    ]).session(session || null),
                    models_1.Production.aggregate([
                        { $match: { plantId: plantObjectId } },
                        { $group: { _id: null, total: { $sum: '$inputMilkLitres' } } },
                    ]).session(session || null),
                ]);
                const rawMilkAvailable = Number(((milkAgg[0]?.total || 0) - (usedAgg[0]?.total || 0)).toFixed(4));
                if (rawMilkAvailable < data.inputMilkLitres - 1e-6) {
                    throw new apiResponse_1.AppError(`Insufficient raw milk stock at plant. Available: ${Math.max(0, rawMilkAvailable)} L, Required: ${data.inputMilkLitres} L`, 400, 'INSUFFICIENT_RAW_MILK');
                }
            }
            const productionObjectId = new mongoose_1.default.Types.ObjectId();
            const costPerUnit = data.outputQuantity > 0
                ? Number(((data.productionCost || 0) / data.outputQuantity).toFixed(2))
                : product.purchasePrice;
            // Deduct any raw material inventory items specified with productId
            for (const mat of data.inputMaterials || []) {
                if (mat.productId && mat.quantity > 0) {
                    await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: 'PLANT',
                        plantId,
                        productId: mat.productId,
                        quantity: mat.quantity,
                        movementType: 'PRODUCTION_OUT',
                        referenceType: 'PRODUCTION',
                        referenceId: String(productionObjectId),
                        reason: `Used in production batch ${batchNumber}`,
                        createdBy: req.user.id,
                    }, session);
                }
            }
            const [production] = await models_1.Production.create([
                {
                    _id: productionObjectId,
                    organizationId: req.scope.organizationId,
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
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            const [batch] = await models_1.ProductionBatch.create([
                {
                    organizationId: req.scope.organizationId,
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
            ], session ? { session } : undefined);
            await (0, inventoryService_1.addStock)({
                organizationId: req.scope.organizationId,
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
                createdBy: req.user.id,
            }, session);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId,
                action: 'CREATE_PRODUCTION',
                entityType: 'Production',
                entityId: String(production._id),
                afterData: { batchNumber, productId: product._id, outputQuantity: data.outputQuantity },
            }, session);
            return { production, batch };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Production batch completed and stock added', 201);
    }
    catch (err) {
        next(err);
    }
}
// ==================== PURCHASES ====================
async function listPurchases(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.scope.plantId)
            filter.plantId = req.scope.plantId;
        if (req.scope.shopId)
            filter.shopId = req.scope.shopId;
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        const [rows, total] = await Promise.all([
            models_1.Purchase.find(filter)
                .populate('supplierId', 'name phone')
                .sort({ purchaseDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Purchase.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Purchases fetched', 200, {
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
async function createPurchase(req, res, next) {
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
                return next(new apiResponse_1.AppError('plantId or shopId is required', 400, 'LOCATION_REQUIRED'));
        }
        const supplier = await models_1.Supplier.findOne({ _id: data.supplierId, organizationId: req.scope.organizationId }).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Supplier not found', 404, 'SUPPLIER_NOT_FOUND'));
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            let subtotal = 0;
            let taxAmount = 0;
            const preparedItems = [];
            for (const line of data.items) {
                const prod = await models_1.Product.findOne({ _id: line.productId, organizationId: req.scope.organizationId, isDeleted: false }).session(session || null);
                if (!prod)
                    throw new apiResponse_1.AppError(`Product not found: ${line.productId}`, 404, 'PRODUCT_NOT_FOUND');
                const lineDiscount = line.discountAmount || 0;
                const lineSub = Math.max(0, line.quantity * line.rate - lineDiscount);
                const lineTax = Number(((lineSub * (line.taxRate || 0)) / 100).toFixed(2));
                const lineTotal = Number((lineSub + lineTax).toFixed(2));
                subtotal += lineSub;
                taxAmount += lineTax;
                preparedItems.push({
                    productId: prod._id,
                    batchNumber: (line.batchNumber || 'GENERAL').toUpperCase(),
                    expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
                    quantity: line.quantity,
                    rate: line.rate,
                    taxRate: line.taxRate || 0,
                    taxAmount: lineTax,
                    discountAmount: lineDiscount,
                    totalAmount: lineTotal,
                });
            }
            const totalAmount = Math.max(0, Number((subtotal - (data.discountAmount || 0) + taxAmount).toFixed(2)));
            const paidAmount = data.paymentMethod === 'CREDIT' ? 0 : Math.min(totalAmount, data.paidAmount ?? totalAmount);
            const paymentStatus = paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
            const [purchase] = await models_1.Purchase.create([
                {
                    organizationId: req.scope.organizationId,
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
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            const items = await models_1.PurchaseItem.insertMany(preparedItems.map((i) => ({ ...i, organizationId: req.scope.organizationId, purchaseId: purchase._id })), { session: session || undefined });
            for (const item of preparedItems) {
                await (0, inventoryService_1.addStock)({
                    organizationId: req.scope.organizationId,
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
                    createdBy: req.user.id,
                }, session);
            }
            if (paidAmount > 0 && data.paymentMethod !== 'CREDIT') {
                const galaType = data.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                await models_1.Payment.create([
                    {
                        organizationId: req.scope.organizationId,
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
                        createdBy: req.user.id,
                    },
                ], session ? { session } : undefined);
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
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
                    createdBy: req.user.id,
                }, session);
            }
            return { purchase, items };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Purchase recorded and stock updated', 201);
    }
    catch (err) {
        next(err);
    }
}
