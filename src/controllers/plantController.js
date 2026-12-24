"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.farmerPaymentSchema = exports.milkRatesSchema = exports.purchaseSchema = exports.updateProductionSchema = exports.productionSchema = exports.updateMilkCollectionSchema = exports.milkCollectionSchema = exports.supplierSchema = void 0;
exports.getPlantDashboard = getPlantDashboard;
exports.getMilkFatRates = getMilkFatRates;
exports.updateMilkFatRates = updateMilkFatRates;
exports.listSuppliers = listSuppliers;
exports.createSupplier = createSupplier;
exports.updateSupplier = updateSupplier;
exports.deleteSupplier = deleteSupplier;
exports.getFarmerLedger = getFarmerLedger;
exports.downloadFarmerLedgerPdf = downloadFarmerLedgerPdf;
exports.settleFarmerPayment = settleFarmerPayment;
exports.deleteFarmerPayment = deleteFarmerPayment;
exports.listMilkCollections = listMilkCollections;
exports.downloadMilkCollectionsPdf = downloadMilkCollectionsPdf;
exports.createMilkCollection = createMilkCollection;
exports.updateMilkCollection = updateMilkCollection;
exports.deleteMilkCollection = deleteMilkCollection;
exports.listProductions = listProductions;
exports.createProductionBatch = createProductionBatch;
exports.updateProductionBatch = updateProductionBatch;
exports.deleteProductionBatch = deleteProductionBatch;
exports.listPurchases = listPurchases;
exports.createPurchase = createPurchase;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const galaService_1 = require("../services/galaService");
const inventoryService_1 = require("../services/inventoryService");
const apiResponse_1 = require("../utils/apiResponse");
const pdfGenerator_1 = require("../utils/pdfGenerator");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
exports.supplierSchema = zod_1.z.object({
    farmerCode: zod_1.z.string().trim().optional(),
    name: zod_1.z.string().trim().min(2),
    phone: zod_1.z.string().trim().refine((v) => {
        const digits = v.replace(/\D/g, '');
        return digits.length >= 10 && digits.length <= 15;
    }, 'Enter a valid mobile number (at least 10 digits)'),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    address: zod_1.z.string().optional().default(''),
    supplierType: zod_1.z.enum(['FARMER', 'RAW_MATERIAL', 'PACKAGING', 'GENERAL']).default('FARMER'),
    defaultMilkRate: zod_1.z.coerce.number().min(0).optional().default(45),
    openingBalance: zod_1.z.coerce.number().min(0).optional().default(0),
    bankDetails: zod_1.z.string().optional().default(''),
    gstNumber: zod_1.z.string().optional().default(''),
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
});
exports.updateSupplierSchema = exports.supplierSchema
    .omit({ locationType: true, plantId: true, shopId: true })
    .extend({ isActive: zod_1.z.boolean().optional() })
    .partial();
exports.milkRatesSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    cowRatePerFat: zod_1.z.coerce.number().min(0),
    buffaloRatePerFat: zod_1.z.coerce.number().min(0),
    mixedRatePerFat: zod_1.z.coerce.number().min(0),
    looseMilkProductId: zod_1.z.string().nullable().optional(),
});
exports.farmerPaymentSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE']),
    notes: zod_1.z.string().optional().default(''),
    idempotencyKey: zod_1.z.string().optional(),
});
exports.milkCollectionSchema = zod_1.z.object({
    supplierId: zod_1.z.string().min(1),
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    milkProductId: zod_1.z.string().nullable().optional(),
    idempotencyKey: zod_1.z.string().optional(),
    shift: zod_1.z.enum(['MORNING', 'EVENING']).default('MORNING'),
    milkType: zod_1.z.enum(['COW', 'BUFFALO', 'MIXED']).default('COW'),
    quantityLitres: zod_1.z.coerce.number().positive(),
    fatPercent: zod_1.z.coerce.number().min(0).max(15),
    snfPercent: zod_1.z.coerce.number().min(0).max(15).optional().default(8.5),
    temperature: zod_1.z.coerce.number().optional().default(4.5),
    lactometerReading: zod_1.z.coerce.number().optional().default(28),
    qualityStatus: zod_1.z.enum(['ACCEPTED', 'REJECTED']).default('ACCEPTED'),
    ratePerFat: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    ratePerLitre: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    paymentMethod: zod_1.z.enum(['CASH', 'ONLINE', 'CREDIT']).default('CREDIT'),
    paidAmount: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    notes: zod_1.z.string().optional().default(''),
    collectionDate: zod_1.z.string().optional(),
});
exports.updateMilkCollectionSchema = exports.milkCollectionSchema
    .omit({ locationType: true, plantId: true, shopId: true })
    .partial();
exports.productionSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    milkProductId: zod_1.z.string().nullable().optional(),
    productId: zod_1.z.string().min(1),
    batchNumber: zod_1.z.string().min(2).optional(),
    productionDate: zod_1.z.string().optional(),
    expiryDate: zod_1.z.string().optional(),
    inputMilkLitres: zod_1.z.coerce.number().min(0).default(0),
    milkCostPerLitre: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    otherCost: zod_1.z.coerce.number().min(0).default(0),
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
    fatPercent: zod_1.z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), zod_1.z.coerce.number().min(0).max(100).nullable().optional()),
    snfPercent: zod_1.z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), zod_1.z.coerce.number().min(0).max(100).nullable().optional()),
    clrReading: zod_1.z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), zod_1.z.coerce.number().min(0).max(100).nullable().optional()),
    productionCost: zod_1.z.coerce.number().min(0).default(0),
    notes: zod_1.z.string().optional().default(''),
});
exports.updateProductionSchema = exports.productionSchema
    .omit({ locationType: true, plantId: true, shopId: true, inputMaterials: true, productionDate: true })
    .partial();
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
function resolveMilkLocation(req) {
    if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        if (!req.scope.plantId)
            throw new apiResponse_1.AppError('No plant assigned', 403, 'NO_PLANT_ASSIGNED');
        return { locationType: 'PLANT', plantId: req.scope.plantId, shopId: null };
    }
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        if (!req.scope.shopId)
            throw new apiResponse_1.AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
        return { locationType: 'SHOP', plantId: null, shopId: req.scope.shopId };
    }
    const reqLocType = req.body?.locationType || req.query?.locationType;
    const reqShopId = req.body?.shopId || req.query?.shopId || req.params?.shopId || null;
    const reqPlantId = req.body?.plantId || req.query?.plantId || req.params?.plantId || null;
    if (reqLocType === 'SHOP' || (reqShopId && reqLocType !== 'PLANT')) {
        if (!reqShopId)
            throw new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED');
        return { locationType: 'SHOP', plantId: null, shopId: String(reqShopId) };
    }
    if (reqPlantId) {
        return { locationType: 'PLANT', plantId: String(reqPlantId), shopId: null };
    }
    throw new apiResponse_1.AppError('plantId or shopId is required', 400, 'LOCATION_REQUIRED');
}
async function resolveLocationDocAndMilkProduct(orgId, loc, explicitProductId, session) {
    const locationDoc = loc.locationType === 'SHOP'
        ? await models_1.Shop.findOne({ _id: loc.shopId, organizationId: orgId, isDeleted: false }).session(session || null)
        : await models_1.Plant.findOne({ _id: loc.plantId, organizationId: orgId, isDeleted: false }).session(session || null);
    if (!locationDoc) {
        throw new apiResponse_1.AppError(`${loc.locationType === 'SHOP' ? 'Shop' : 'Plant'} not found`, 404, 'LOCATION_NOT_FOUND');
    }
    let milkProduct = null;
    const candidateId = explicitProductId || locationDoc.looseMilkProductId;
    if (candidateId) {
        milkProduct = await models_1.Product.findOne({ _id: candidateId, organizationId: orgId, isDeleted: false }).session(session || null);
    }
    if (!milkProduct) {
        milkProduct = await models_1.Product.findOne({
            organizationId: orgId,
            isDeleted: false,
            isActive: true,
            $or: [{ sectionTag: 'FRESH_MILK' }, { name: /^milk$/i }],
        })
            .sort({ createdAt: 1 })
            .session(session || null);
    }
    return { locationDoc, milkProduct };
}
async function getLocationAvailableMilkLitres(orgId, loc, looseMilkProductId, session, strictSingleProduct = false) {
    const milkProducts = await models_1.Product.find({
        organizationId: orgId,
        isDeleted: false,
        ...(strictSingleProduct && looseMilkProductId
            ? { _id: looseMilkProductId }
            : {
                $or: [
                    ...(looseMilkProductId ? [{ _id: looseMilkProductId }] : []),
                    { sectionTag: 'FRESH_MILK' },
                ],
            }),
    })
        .select('_id name sku unit defaultSellingPrice purchasePrice')
        .session(session || null)
        .lean();
    const milkProductIds = milkProducts.map((p) => p._id);
    if (!milkProductIds.length) {
        return { availableMilkLitres: 0, avgMilkRatePerLitre: 0, avgMilkFat: 0, avgRatePerFat: 0, milkCostSource: 'NONE', milkProducts };
    }
    const invFilter = {
        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
        locationType: loc.locationType,
        plantId: loc.plantId ? new mongoose_1.default.Types.ObjectId(loc.plantId) : null,
        shopId: loc.shopId ? new mongoose_1.default.Types.ObjectId(loc.shopId) : null,
        productId: { $in: milkProductIds },
        ...(strictSingleProduct ? { batchNumber: 'MILK-TANK' } : {}),
    };
    const mcMatch = {
        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
        qualityStatus: 'ACCEPTED',
        ...(loc.locationType === 'SHOP'
            ? { shopId: new mongoose_1.default.Types.ObjectId(loc.shopId) }
            : { plantId: new mongoose_1.default.Types.ObjectId(loc.plantId), shopId: null }),
    };
    const [rows, mcAgg] = await Promise.all([
        models_1.Inventory.find(invFilter).session(session || null).lean(),
        models_1.MilkCollection.aggregate([
            { $match: mcMatch },
            {
                $group: {
                    _id: null,
                    litres: { $sum: '$quantityLitres' },
                    amt: { $sum: '$totalAmount' },
                    fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } },
                },
            },
        ]).session(session || null),
    ]);
    let availableMilkLitres = 0;
    let weightedTankCost = 0;
    let costedQty = 0;
    for (const r of rows) {
        const avail = Math.max(0, (r.quantityOnHand || 0) - (r.quantityReserved || 0));
        availableMilkLitres += avail;
        if (avail > 0 && r.costPrice > 0) {
            weightedTankCost += avail * r.costPrice;
            costedQty += avail;
        }
    }
    availableMilkLitres = Number(availableMilkLitres.toFixed(2));
    const mcLitres = mcAgg[0]?.litres || 0;
    const mcAmt = mcAgg[0]?.amt || 0;
    const mcFatWeight = mcAgg[0]?.fatWeight || 0;
    const avgMilkFat = mcLitres > 0 ? Number((mcFatWeight / mcLitres).toFixed(2)) : 0;
    const avgRatePerFat = mcFatWeight > 0 ? Number((mcAmt / mcFatWeight).toFixed(2)) : 0;
    const farmerAvgRate = mcLitres > 0 && mcAmt > 0 ? Number((mcAmt / mcLitres).toFixed(2)) : 0;

    let avgMilkRatePerLitre = costedQty > 0 ? Number((weightedTankCost / costedQty).toFixed(2)) : 0;
    let milkCostSource = avgMilkRatePerLitre > 0 ? 'TANK_AVG' : 'CATALOG';
    if (avgMilkRatePerLitre <= 0) {
        if (farmerAvgRate > 0) {
            avgMilkRatePerLitre = farmerAvgRate;
            milkCostSource = 'FARMER_AVG';
        }
        else if (avgMilkFat > 0 && avgRatePerFat > 0) {
            avgMilkRatePerLitre = Number((avgMilkFat * avgRatePerFat).toFixed(2));
            milkCostSource = 'FAT_AVG';
        }
        else if (milkProducts[0]?.purchasePrice > 0) {
            avgMilkRatePerLitre = Number(milkProducts[0].purchasePrice);
            milkCostSource = 'CATALOG';
        }
    }
    return { availableMilkLitres, avgMilkRatePerLitre, avgMilkFat, avgRatePerFat, milkCostSource, milkProducts };
}
// ==================== PLANT DASHBOARD ====================
async function getPlantDashboard(req, res, next) {
    try {
        const plantId = resolvePlantId(req);
        const orgId = req.scope.organizationId;
        const todayIstStr = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
        const todayStart = new Date(`${todayIstStr}T00:00:00.000+05:30`);
        const [milkAllTime, milkToday, prodAllTime, prodToday, todayPurchases, inventoryAgg, expensesAgg, galas, tankInfo, supplierAgg, plantTotalOrders, plantPendingOrders, openOrdersCount, todayPlantCounterAgg, todayPlantOnlineAgg] = await Promise.all([
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: new mongoose_1.default.Types.ObjectId(orgId), plantId: new mongoose_1.default.Types.ObjectId(plantId), shopId: null, qualityStatus: 'ACCEPTED' } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
            ]),
            models_1.MilkCollection.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        plantId: new mongoose_1.default.Types.ObjectId(plantId),
                        shopId: null,
                        qualityStatus: 'ACCEPTED',
                        collectionDate: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, totalAmount: { $sum: '$totalAmount' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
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
            getLocationAvailableMilkLitres(orgId, { locationType: 'PLANT', plantId, shopId: null }, null),
            models_1.Supplier.aggregate([
                { $match: { organizationId: new mongoose_1.default.Types.ObjectId(orgId), plantId: new mongoose_1.default.Types.ObjectId(plantId), supplierType: 'FARMER', isDeleted: { $ne: true }, currentPayable: { $gt: 0 } } },
                { $group: { _id: null, totalDue: { $sum: '$currentPayable' } } },
            ]),
            models_1.Order.countDocuments({ organizationId: new mongoose_1.default.Types.ObjectId(orgId), assignedPlantId: new mongoose_1.default.Types.ObjectId(plantId) }),
            models_1.Order.countDocuments({
                organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                assignedPlantId: new mongoose_1.default.Types.ObjectId(plantId),
                orderStatus: { $in: [constants_1.ORDER_STATUS.ASSIGNED, constants_1.ORDER_STATUS.ACCEPTED, constants_1.ORDER_STATUS.PREPARING, constants_1.ORDER_STATUS.READY_FOR_PICKUP, constants_1.ORDER_STATUS.OUT_FOR_DELIVERY] },
            }),
            models_1.Order.countDocuments({
                organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                assignedShopId: null,
                assignedPlantId: null,
                orderStatus: { $in: [constants_1.ORDER_STATUS.PLACED, constants_1.ORDER_STATUS.REJECTED] },
            }),
            models_1.Sale.aggregate([
                { $match: { organizationId: new mongoose_1.default.Types.ObjectId(orgId), plantId: new mongoose_1.default.Types.ObjectId(plantId), status: 'COMPLETED', createdAt: { $gte: todayStart } } },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.Order.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        assignedPlantId: new mongoose_1.default.Types.ObjectId(plantId),
                        orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
                        $or: [
                            { paymentStatus: { $in: [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED] } },
                            { orderStatus: { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] } },
                        ],
                        createdAt: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
        ]);
        const collected = milkAllTime[0]?.totalLitres || 0;
        const todayCollected = milkToday[0]?.totalLitres || 0;
        const avgMilkFat = collected > 0 ? Number(((milkAllTime[0]?.fatWeight || 0) / collected).toFixed(2)) : 0;
        const todayAvgFat = todayCollected > 0 ? Number(((milkToday[0]?.fatWeight || 0) / todayCollected).toFixed(2)) : 0;
        const cashGala = galas.find((g) => g.accountType === constants_1.GALA_TYPES.CASH_GALA)?.currentBalance || 0;
        const onlineGala = galas.find((g) => g.accountType === constants_1.GALA_TYPES.ONLINE_GALA)?.currentBalance || 0;
        const todayCounterSales = todayPlantCounterAgg[0]?.total || 0;
        const todayOnlineSales = todayPlantOnlineAgg[0]?.total || 0;
        return (0, apiResponse_1.sendSuccess)(res, {
            totalMilkCollection: collected,
            todayMilkCollection: todayCollected,
            rawMilkStock: tankInfo.availableMilkLitres,
            avgMilkFat,
            todayAvgFat,
            farmerPendingDues: Number((supplierAgg[0]?.totalDue || 0).toFixed(2)),
            totalProductionQuantity: prodAllTime[0]?.totalOutput || 0,
            todayProductionQuantity: prodToday[0]?.totalOutput || 0,
            finishedProductStock: inventoryAgg[0]?.totalQty || 0,
            finishedStockValue: inventoryAgg[0]?.stockValue || 0,
            todayPurchase: todayPurchases[0]?.total || 0,
            totalExpenses: expensesAgg[0]?.total || 0,
            cashGala,
            onlineGala,
            todayCounterSales: Number(todayCounterSales.toFixed(2)),
            todayOnlineSales: Number(todayOnlineSales.toFixed(2)),
            todaysTotalSales: Number((todayCounterSales + todayOnlineSales).toFixed(2)),
            totalOrders: plantTotalOrders + openOrdersCount,
            pendingOrders: plantPendingOrders + openOrdersCount,
            myPendingOrders: plantPendingOrders,
            openOrdersCount,
        });
    }
    catch (err) {
        next(err);
    }
}
// ==================== MILK FAT RATES ====================
async function getMilkFatRates(req, res, next) {
    try {
        const loc = resolveMilkLocation(req);
        const { locationDoc, milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, null);
        const { availableMilkLitres, avgMilkRatePerLitre, avgMilkFat, avgRatePerFat, milkCostSource, milkProducts } = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, locationDoc.looseMilkProductId || milkProduct?._id);
        return (0, apiResponse_1.sendSuccess)(res, {
            locationType: loc.locationType,
            plantId: loc.plantId,
            shopId: loc.shopId,
            locationName: locationDoc.name,
            milkFatRates: {
                cowRatePerFat: locationDoc.milkFatRates?.cowRatePerFat ?? 7.5,
                buffaloRatePerFat: locationDoc.milkFatRates?.buffaloRatePerFat ?? 8.5,
                mixedRatePerFat: locationDoc.milkFatRates?.mixedRatePerFat ?? 8.0,
            },
            looseMilkProductId: locationDoc.looseMilkProductId || milkProduct?._id || null,
            availableMilkLitres,
            avgMilkRatePerLitre,
            avgMilkFat,
            avgRatePerFat: avgRatePerFat || locationDoc.milkFatRates?.mixedRatePerFat || 8.0,
            milkCostSource,
            milkProducts,
        });
    }
    catch (err) {
        next(err);
    }
}
async function updateMilkFatRates(req, res, next) {
    try {
        const loc = resolveMilkLocation(req);
        const { cowRatePerFat, buffaloRatePerFat, mixedRatePerFat, looseMilkProductId } = req.body;
        const update = {
            milkFatRates: {
                cowRatePerFat,
                buffaloRatePerFat,
                mixedRatePerFat,
            },
        };
        if (looseMilkProductId !== undefined) {
            update.looseMilkProductId = looseMilkProductId || null;
        }
        const updated = loc.locationType === 'SHOP'
            ? await models_1.Shop.findOneAndUpdate({ _id: loc.shopId, organizationId: req.scope.organizationId, isDeleted: false }, { $set: update }, { new: true })
            : await models_1.Plant.findOneAndUpdate({ _id: loc.plantId, organizationId: req.scope.organizationId, isDeleted: false }, { $set: update }, { new: true });
        if (!updated)
            return next(new apiResponse_1.AppError('Location not found', 404, 'LOCATION_NOT_FOUND'));
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: loc.plantId,
            shopId: loc.shopId,
            action: 'UPDATE_MILK_FAT_RATES',
            entityType: loc.locationType === 'SHOP' ? 'Shop' : 'Plant',
            entityId: String(updated._id),
            afterData: update.milkFatRates,
        });
        return (0, apiResponse_1.sendSuccess)(res, updated.milkFatRates, 'Milk fat rates updated');
    }
    catch (err) {
        next(err);
    }
}
// ==================== SUPPLIERS & FARMER LEDGER ====================
async function listSuppliers(req, res, next) {
    try {
        const filter = { organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
            filter.shopId = null;
        }
        else {
            if (req.query.plantId) {
                filter.plantId = req.query.plantId;
                filter.shopId = null;
            }
            if (req.query.shopId) {
                filter.shopId = req.query.shopId;
                filter.plantId = null;
            }
        }
        if (req.query.supplierType)
            filter.supplierType = req.query.supplierType;
        if (req.query.search) {
            const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ farmerCode: rx }, { name: rx }, { phone: rx }, { address: rx }];
        }
        const suppliers = await models_1.Supplier.find(filter).sort({ farmerCode: 1, name: 1 }).lean();
        const farmerIds = suppliers.filter((s) => s.supplierType === 'FARMER').map((s) => s._id);
        let collectionStats = [];
        let settlementStats = [];
        let purchaseStats = [];
        if (farmerIds.length) {
            [collectionStats, settlementStats, purchaseStats] = await Promise.all([
                models_1.MilkCollection.aggregate([
                    { $match: { supplierId: { $in: farmerIds }, qualityStatus: 'ACCEPTED' } },
                    {
                        $group: {
                            _id: '$supplierId',
                            totalLitres: { $sum: '$quantityLitres' },
                            totalEarned: { $sum: '$totalAmount' },
                            spotPaid: { $sum: '$paidAmount' },
                            entriesCount: { $sum: 1 },
                        },
                    },
                ]),
                models_1.Payment.aggregate([
                    { $match: { supplierId: { $in: farmerIds }, referenceType: 'FARMER_SETTLEMENT', status: 'COMPLETED' } },
                    { $group: { _id: '$supplierId', settledPaid: { $sum: '$amount' } } },
                ]),
                models_1.Purchase.aggregate([
                    { $match: { supplierId: { $in: farmerIds }, status: 'RECEIVED' } },
                    { $group: { _id: '$supplierId', total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
                ]),
            ]);
        }
        const colMap = new Map(collectionStats.map((r) => [String(r._id), r]));
        const setMap = new Map(settlementStats.map((r) => [String(r._id), r]));
        const purMap = new Map(purchaseStats.map((r) => [String(r._id), r]));
        const enriched = suppliers.map((s) => {
            const c = colMap.get(String(s._id));
            const st = setMap.get(String(s._id));
            const pr = purMap.get(String(s._id));
            const opening = Number(s.openingBalance || 0);
            const totalLitres = Number((c?.totalLitres || 0).toFixed(2));
            const totalEarned = Number((c?.totalEarned || 0).toFixed(2));
            const purchaseDue = Number(((pr?.total || 0) - (pr?.paid || 0)).toFixed(2));
            const totalPaid = Number(((c?.spotPaid || 0) + (st?.settledPaid || 0)).toFixed(2));
            const pendingBalance = Number((opening + totalEarned + purchaseDue - totalPaid).toFixed(2));
            const payableDue = Number(Math.max(0, pendingBalance).toFixed(2));
            const advanceGiven = Number(Math.max(0, -pendingBalance).toFixed(2));
            return {
                ...s,
                stats: {
                    totalLitres,
                    entriesCount: c?.entriesCount || 0,
                    totalEarned,
                    totalPaid,
                    pendingBalance,
                    payableDue,
                    advanceGiven,
                },
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enriched);
    }
    catch (err) {
        next(err);
    }
}
async function createSupplier(req, res, next) {
    try {
        let plantId = null;
        let shopId = null;
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            plantId = req.scope.plantId;
        }
        else {
            if (req.body.locationType === 'SHOP' || (req.body.shopId && req.body.locationType !== 'PLANT')) {
                shopId = req.body.shopId || null;
            }
            else {
                plantId = req.body.plantId || null;
            }
        }
        const opening = Number(req.body.openingBalance || 0);
        const normalizedPhone = (0, apiResponse_1.normalizePhone)(req.body.phone);
        const phoneRegex = (0, apiResponse_1.buildPhoneMatchRegex)(req.body.phone);
        const dupPhone = await models_1.Supplier.findOne({
            organizationId: req.scope.organizationId,
            isDeleted: { $ne: true },
            phone: phoneRegex,
        }).lean();
        if (dupPhone) {
            const label = dupPhone.supplierType === 'FARMER' ? 'farmer' : 'supplier';
            return next(new apiResponse_1.AppError(`A ${label} "${dupPhone.name}"${dupPhone.farmerCode ? ` (${dupPhone.farmerCode})` : ''} is already added with mobile number (${normalizedPhone}).`, 409, 'DUPLICATE_SUPPLIER_PHONE'));
        }
        let farmerCode = req.body.farmerCode ? String(req.body.farmerCode).trim().toUpperCase() : '';
        if (farmerCode) {
            const dup = await models_1.Supplier.findOne({ organizationId: req.scope.organizationId, isDeleted: { $ne: true }, farmerCode }).lean();
            if (dup) {
                return next(new apiResponse_1.AppError(`Farmer / Supplier ID "${farmerCode}" is already assigned to ${dup.name}`, 409, 'DUPLICATE_FARMER_CODE'));
            }
        }
        else if (req.body.supplierType === 'FARMER') {
            const existingCodes = await models_1.Supplier.find({
                organizationId: req.scope.organizationId,
                supplierType: 'FARMER',
                isDeleted: { $ne: true },
                farmerCode: /^\d+$/,
            })
                .select('farmerCode')
                .lean();
            let maxNum = 0;
            for (const row of existingCodes) {
                const n = Number(row.farmerCode || 0);
                if (Number.isFinite(n) && n > maxNum)
                    maxNum = n;
            }
            farmerCode = String(maxNum + 1);
        }
        else {
            const existingCodes = await models_1.Supplier.find({
                organizationId: req.scope.organizationId,
                farmerCode: /^SUP-\d+$/i,
            })
                .select('farmerCode')
                .lean();
            let maxNum = 0;
            for (const row of existingCodes) {
                const n = Number(String(row.farmerCode || '').split('-')[1] || 0);
                if (n > maxNum)
                    maxNum = n;
            }
            farmerCode = `SUP-${String(maxNum + 1).padStart(3, '0')}`;
        }
        const created = await models_1.Supplier.create({
            ...req.body,
            phone: normalizedPhone,
            farmerCode,
            organizationId: req.scope.organizationId,
            plantId,
            shopId,
            openingBalance: opening,
            currentPayable: opening,
            createdBy: req.user.id,
        });
        return (0, apiResponse_1.sendSuccess)(res, created, 'Supplier created', 201);
    }
    catch (err) {
        if (err && err.code === 11000) {
            return next(new apiResponse_1.AppError('A farmer or supplier is already registered with this mobile number or ID.', 409, 'DUPLICATE_SUPPLIER_PHONE'));
        }
        next(err);
    }
}
async function updateSupplier(req, res, next) {
    try {
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        const supplier = await models_1.Supplier.findOne(supplierFilter);
        if (!supplier)
            return next(new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND'));
        const allowed = ['farmerCode', 'name', 'phone', 'email', 'address', 'supplierType', 'defaultMilkRate', 'openingBalance', 'bankDetails', 'gstNumber', 'isActive'];
        const beforeData = { farmerCode: supplier.farmerCode, name: supplier.name, phone: supplier.phone, address: supplier.address, openingBalance: supplier.openingBalance };
        if (req.body.farmerCode !== undefined && String(req.body.farmerCode).trim()) {
            const nextCode = String(req.body.farmerCode).trim().toUpperCase();
            const dup = await models_1.Supplier.findOne({ organizationId: req.scope.organizationId, isDeleted: { $ne: true }, farmerCode: nextCode, _id: { $ne: supplier._id } }).lean();
            if (dup) {
                return next(new apiResponse_1.AppError(`Farmer / Supplier ID "${nextCode}" is already assigned to ${dup.name}`, 409, 'DUPLICATE_FARMER_CODE'));
            }
            req.body.farmerCode = nextCode;
        }
        if (req.body.phone !== undefined && String(req.body.phone).trim()) {
            const normalizedPhone = (0, apiResponse_1.normalizePhone)(req.body.phone);
            const phoneRegex = (0, apiResponse_1.buildPhoneMatchRegex)(req.body.phone);
            const dupPhone = await models_1.Supplier.findOne({ organizationId: req.scope.organizationId, isDeleted: { $ne: true }, phone: phoneRegex, _id: { $ne: supplier._id } }).lean();
            if (dupPhone) {
                const label = dupPhone.supplierType === 'FARMER' ? 'farmer' : 'supplier';
                return next(new apiResponse_1.AppError(`A ${label} "${dupPhone.name}"${dupPhone.farmerCode ? ` (${dupPhone.farmerCode})` : ''} is already added with mobile number (${normalizedPhone}).`, 409, 'DUPLICATE_SUPPLIER_PHONE'));
            }
            req.body.phone = normalizedPhone;
        }
        for (const field of allowed) {
            if (req.body[field] !== undefined) {
                if (field === 'farmerCode' && !String(req.body[field]).trim())
                    continue;
                supplier[field] = req.body[field];
            }
        }
        if (req.body.openingBalance !== undefined) {
            await syncSupplierPayable(supplier._id);
            const refreshed = await models_1.Supplier.findById(supplier._id).lean();
            if (refreshed)
                supplier.currentPayable = refreshed.currentPayable;
        }
        else {
            await supplier.save();
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: supplier.plantId ? String(supplier.plantId) : null,
            shopId: supplier.shopId ? String(supplier.shopId) : null,
            action: 'UPDATE_SUPPLIER',
            entityType: 'Supplier',
            entityId: String(supplier._id),
            beforeData,
            afterData: { name: supplier.name, phone: supplier.phone, address: supplier.address, openingBalance: supplier.openingBalance, isActive: supplier.isActive },
        });
        return (0, apiResponse_1.sendSuccess)(res, supplier, 'Farmer / Supplier updated');
    }
    catch (err) {
        if (err && err.code === 11000) {
            return next(new apiResponse_1.AppError('A farmer or supplier is already registered with this mobile number or ID.', 409, 'DUPLICATE_SUPPLIER_PHONE'));
        }
        next(err);
    }
}
async function getFarmerLedger(req, res, next) {
    try {
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        const supplier = await models_1.Supplier.findOne(supplierFilter).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND'));
        const [collections, payments, purchaseAgg] = await Promise.all([
            models_1.MilkCollection.find({ organizationId: req.scope.organizationId, supplierId: supplier._id })
                .sort({ collectionDate: -1 })
                .lean(),
            models_1.Payment.find({
                organizationId: req.scope.organizationId,
                supplierId: supplier._id,
                referenceType: { $in: ['MILK_PROCUREMENT', 'FARMER_SETTLEMENT'] },
            })
                .sort({ createdAt: -1 })
                .lean(),
            models_1.Purchase.aggregate([
                { $match: { supplierId: supplier._id, status: 'RECEIVED' } },
                { $group: { _id: null, total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
            ]),
        ]);
        const accepted = collections.filter((c) => c.qualityStatus === 'ACCEPTED');
        const totalLitres = Number(accepted.reduce((s, c) => s + (c.quantityLitres || 0), 0).toFixed(2));
        const totalEarned = Number(accepted.reduce((s, c) => s + (c.totalAmount || 0), 0).toFixed(2));
        const avgFat = accepted.length
            ? Number((accepted.reduce((s, c) => s + (c.fatPercent || 0) * (c.quantityLitres || 0), 0) / Math.max(0.01, totalLitres)).toFixed(2))
            : 0;
        const spotPaid = accepted.reduce((s, c) => s + (c.paidAmount || 0), 0);
        const settlementPaid = payments
            .filter((p) => p.referenceType === 'FARMER_SETTLEMENT' && p.status === 'COMPLETED')
            .reduce((s, p) => s + (p.amount || 0), 0);
        const totalPaid = Number((spotPaid + settlementPaid).toFixed(2));
        const openingBalance = Number(supplier.openingBalance || 0);
        const purchaseDue = Number(((purchaseAgg[0]?.total || 0) - (purchaseAgg[0]?.paid || 0)).toFixed(2));
        const pendingBalance = Number((openingBalance + totalEarned + purchaseDue - totalPaid).toFixed(2));
        const payableDue = Number(Math.max(0, pendingBalance).toFixed(2));
        const advanceGiven = Number(Math.max(0, -pendingBalance).toFixed(2));
        return (0, apiResponse_1.sendSuccess)(res, {
            supplier,
            summary: {
                totalLitres,
                acceptedEntries: accepted.length,
                avgFat,
                openingBalance,
                totalEarned,
                totalPaid,
                pendingBalance,
                payableDue,
                advanceGiven,
            },
            collections,
            payments,
        });
    }
    catch (err) {
        next(err);
    }
}
async function downloadFarmerLedgerPdf(req, res, next) {
    try {
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        const supplier = await models_1.Supplier.findOne(supplierFilter).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND'));

        const startDate = req.query.startDate ? String(req.query.startDate).slice(0, 10) : '';
        const endDate = req.query.endDate ? String(req.query.endDate).slice(0, 10) : '';
        const dateFilter = {};
        if (startDate) {
            const s = new Date(`${startDate}T00:00:00.000+05:30`);
            if (!Number.isNaN(s.getTime()))
                dateFilter.$gte = s;
        }
        if (endDate) {
            const e = new Date(`${endDate}T23:59:59.999+05:30`);
            if (!Number.isNaN(e.getTime()))
                dateFilter.$lte = e;
        }
        const hasDateFilter = Object.keys(dateFilter).length > 0;

        const [collections, allCollections, allPayments, purchaseAgg, orgDoc, locDoc] = await Promise.all([
            models_1.MilkCollection.find({
                organizationId: req.scope.organizationId,
                supplierId: supplier._id,
                ...(hasDateFilter ? { collectionDate: dateFilter } : {}),
            })
                .sort({ collectionDate: 1 })
                .lean(),
            models_1.MilkCollection.find({
                organizationId: req.scope.organizationId,
                supplierId: supplier._id,
                qualityStatus: 'ACCEPTED',
            })
                .select('totalAmount paidAmount')
                .lean(),
            models_1.Payment.find({
                organizationId: req.scope.organizationId,
                supplierId: supplier._id,
                referenceType: 'FARMER_SETTLEMENT',
                status: 'COMPLETED',
            })
                .select('amount')
                .lean(),
            models_1.Purchase.aggregate([
                { $match: { supplierId: supplier._id, status: 'RECEIVED' } },
                { $group: { _id: null, total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
            ]),
            models_1.Organization.findById(req.scope.organizationId).select('name').lean().catch(() => null),
            supplier.shopId
                ? models_1.Shop.findById(supplier.shopId).select('name').lean().catch(() => null)
                : supplier.plantId
                    ? models_1.Plant.findById(supplier.plantId).select('name').lean().catch(() => null)
                    : Promise.resolve(null),
        ]);

        const totalEarnedAll = allCollections.reduce((s, c) => s + Number(c.totalAmount || 0), 0);
        const spotPaidAll = allCollections.reduce((s, c) => s + Number(c.paidAmount || 0), 0);
        const settlementPaidAll = allPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
        const totalPaidAll = Number((spotPaidAll + settlementPaidAll).toFixed(2));
        const openingBalance = Number(supplier.openingBalance || 0);
        const purchaseDue = Number(((purchaseAgg[0]?.total || 0) - (purchaseAgg[0]?.paid || 0)).toFixed(2));
        const pendingBalance = Number((openingBalance + totalEarnedAll + purchaseDue - totalPaidAll).toFixed(2));

        const pdf = await (0, pdfGenerator_1.buildFarmerLedgerPdfBuffer)({
            orgName: orgDoc?.name ? String(orgDoc.name).toUpperCase() : 'SUDDHANTA MILK FOODS',
            locationName: locDoc?.name || '',
            farmer: supplier,
            collections,
            startDate: hasDateFilter && dateFilter.$gte ? startDate : '',
            endDate: hasDateFilter && dateFilter.$lte ? endDate : '',
            summary: {
                totalPaid: totalPaidAll,
                pendingBalance,
            },
            includeBalance: true,
        });
        const safeCode = String(supplier.farmerCode || supplier.phone || supplier._id).replace(/[^a-zA-Z0-9._-]/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="farmer-ledger-${safeCode}.pdf"`);
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
async function settleFarmerPayment(req, res, next) {
    try {
        const { amount, paymentMethod, notes, idempotencyKey } = req.body;
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (idempotencyKey) {
                const existingPay = await models_1.Payment.findOne({ organizationId: req.scope.organizationId, idempotencyKey }).session(session || null);
                if (existingPay)
                    return { payment: existingPay, duplicatePrevented: true };
            }
            const supplier = await models_1.Supplier.findOne(supplierFilter).session(session || null);
            if (!supplier)
                throw new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND');
            const locType = supplier.shopId ? 'SHOP' : 'PLANT';
            const locPlantId = supplier.shopId ? null : supplier.plantId;
            const locShopId = supplier.shopId || null;
            if (!locPlantId && !locShopId) {
                throw new apiResponse_1.AppError('Farmer is not assigned to a Plant or Shop', 400, 'LOCATION_REQUIRED');
            }
            const [acceptedAgg, settledAgg, purchaseAgg] = await Promise.all([
                models_1.MilkCollection.aggregate([
                    { $match: { supplierId: supplier._id, qualityStatus: 'ACCEPTED' } },
                    { $group: { _id: null, earned: { $sum: '$totalAmount' }, spotPaid: { $sum: '$paidAmount' } } },
                ]).session(session || null),
                models_1.Payment.aggregate([
                    { $match: { supplierId: supplier._id, referenceType: 'FARMER_SETTLEMENT', status: 'COMPLETED' } },
                    { $group: { _id: null, paid: { $sum: '$amount' } } },
                ]).session(session || null),
                models_1.Purchase.aggregate([
                    { $match: { supplierId: supplier._id, status: 'RECEIVED' } },
                    { $group: { _id: null, total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
                ]).session(session || null),
            ]);
            const purchaseDue = (purchaseAgg[0]?.total || 0) - (purchaseAgg[0]?.paid || 0);
            const pending = Number(((supplier.openingBalance || 0) + (acceptedAgg[0]?.earned || 0) + purchaseDue - ((acceptedAgg[0]?.spotPaid || 0) + (settledAgg[0]?.paid || 0))).toFixed(2));
            const nextBalance = Number((pending - amount).toFixed(2));
            const galaType = paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
            const defaultPayNote = nextBalance < 0
                ? (pending > 0
                    ? `Farmer settlement + Advance ₹${Math.abs(nextBalance).toFixed(2)} (${supplier.name})`
                    : `Advance paid to farmer (${supplier.name})`)
                : `Farmer milk settlement (${supplier.name})`;
            const [payment] = await models_1.Payment.create([
                {
                    organizationId: req.scope.organizationId,
                    locationType: locType,
                    plantId: locPlantId,
                    shopId: locShopId,
                    referenceType: 'FARMER_SETTLEMENT',
                    referenceId: supplier._id,
                    idempotencyKey: idempotencyKey || undefined,
                    supplierId: supplier._id,
                    paymentMethod: paymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
                    direction: 'OUT',
                    amount,
                    status: 'COMPLETED',
                    galaType,
                    notes: notes || defaultPayNote,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: req.scope.organizationId,
                locationType: locType,
                plantId: locPlantId ? String(locPlantId) : null,
                shopId: locShopId ? String(locShopId) : null,
                accountType: galaType,
                idempotencyKey: idempotencyKey ? `GALA:${idempotencyKey}` : undefined,
                transactionType: 'SUPPLIER_OUT',
                direction: 'OUT',
                amount,
                referenceType: 'FARMER_SETTLEMENT',
                referenceId: String(payment._id),
                reason: nextBalance < 0 ? `Farmer payout / advance: ${supplier.name} (${paymentMethod})` : `Farmer payout: ${supplier.name} (${paymentMethod})`,
                createdBy: req.user.id,
            }, session);
            supplier.currentPayable = nextBalance;
            await supplier.save(session ? { session } : undefined);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: locPlantId ? String(locPlantId) : null,
                shopId: locShopId ? String(locShopId) : null,
                action: 'FARMER_PAYMENT_SETTLED',
                entityType: 'Supplier',
                entityId: String(supplier._id),
                afterData: { farmer: supplier.name, amount, paymentMethod, remainingPayable: supplier.currentPayable },
            }, session);
            return { payment, remainingPayable: supplier.currentPayable, duplicatePrevented: false };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Farmer payment recorded and Gala updated', 201);
    }
    catch (err) {
        next(err);
    }
}
async function deleteSupplier(req, res, next) {
    try {
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        await (0, transaction_1.runInTransaction)(async (session) => {
            const supplier = await models_1.Supplier.findOne(supplierFilter).session(session || null);
            if (!supplier) {
                throw new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND');
            }
            const [acceptedAgg, settledAgg, purchaseAgg] = await Promise.all([
                models_1.MilkCollection.aggregate([
                    { $match: { supplierId: supplier._id, qualityStatus: 'ACCEPTED' } },
                    { $group: { _id: null, earned: { $sum: '$totalAmount' }, spotPaid: { $sum: '$paidAmount' } } },
                ]).session(session || null),
                models_1.Payment.aggregate([
                    { $match: { supplierId: supplier._id, referenceType: 'FARMER_SETTLEMENT', status: 'COMPLETED' } },
                    { $group: { _id: null, paid: { $sum: '$amount' } } },
                ]).session(session || null),
                models_1.Purchase.aggregate([
                    { $match: { supplierId: supplier._id, status: 'RECEIVED' } },
                    { $group: { _id: null, total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
                ]).session(session || null),
            ]);
            const purchaseDue = (purchaseAgg[0]?.total || 0) - (purchaseAgg[0]?.paid || 0);
            const pending = Number(((supplier.openingBalance || 0) + (acceptedAgg[0]?.earned || 0) + purchaseDue - ((acceptedAgg[0]?.spotPaid || 0) + (settledAgg[0]?.paid || 0))).toFixed(2));
            if (Math.abs(pending) > 0.01) {
                const label = pending > 0 ? `Pending Due ₹${pending}` : `Excess Paid ₹${Math.abs(pending)}`;
                throw new apiResponse_1.AppError(`This farmer still has a ${label} balance. Please settle or delete entries to bring the balance to ₹0 first.`, 400, 'NON_ZERO_BALANCE');
            }
            const [hasMilk, hasPurchase, hasPayments] = await Promise.all([
                models_1.MilkCollection.exists({ supplierId: supplier._id }).session(session || null),
                models_1.Purchase.exists({ supplierId: supplier._id }).session(session || null),
                models_1.Payment.exists({ supplierId: supplier._id }).session(session || null),
            ]);
            if (!hasMilk && !hasPurchase && !hasPayments) {
                await models_1.Supplier.deleteOne({ _id: supplier._id }, session ? { session } : undefined);
            }
            else {
                supplier.isDeleted = true;
                supplier.isActive = false;
                supplier.currentPayable = 0;
                await supplier.save(session ? { session } : undefined);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: supplier.plantId ? String(supplier.plantId) : null,
                shopId: supplier.shopId ? String(supplier.shopId) : null,
                action: 'DELETE_SUPPLIER',
                entityType: 'Supplier',
                entityId: String(supplier._id),
                beforeData: { farmerCode: supplier.farmerCode, name: supplier.name, phone: supplier.phone },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Farmer deleted from ledger');
    }
    catch (err) {
        next(err);
    }
}
async function deleteFarmerPayment(req, res, next) {
    try {
        const supplierFilter = { _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            supplierFilter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            supplierFilter.plantId = req.scope.plantId;
            supplierFilter.shopId = null;
        }
        await (0, transaction_1.runInTransaction)(async (session) => {
            const supplier = await models_1.Supplier.findOne(supplierFilter).session(session || null);
            if (!supplier) {
                throw new apiResponse_1.AppError('Farmer / Supplier not found', 404, 'SUPPLIER_NOT_FOUND');
            }
            const payment = await models_1.Payment.findOne({
                _id: req.params.paymentId,
                organizationId: req.scope.organizationId,
                supplierId: supplier._id,
                referenceType: 'FARMER_SETTLEMENT',
                status: 'COMPLETED',
            }).session(session || null);
            if (!payment) {
                throw new apiResponse_1.AppError('Farmer settlement payment not found', 404, 'PAYMENT_NOT_FOUND');
            }
            const locType = payment.locationType || (supplier.shopId ? 'SHOP' : 'PLANT');
            const locPlantId = locType === 'PLANT' ? (payment.plantId || supplier.plantId) : null;
            const locShopId = locType === 'SHOP' ? (payment.shopId || supplier.shopId) : null;
            const galaType = payment.galaType || (payment.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: req.scope.organizationId,
                locationType: locType,
                plantId: locPlantId ? String(locPlantId) : null,
                shopId: locShopId ? String(locShopId) : null,
                accountType: galaType,
                idempotencyKey: `REVERSAL:FARMER_PAY:${payment._id}`,
                transactionType: 'REVERSAL',
                direction: 'IN',
                amount: payment.amount,
                referenceType: 'FARMER_SETTLEMENT',
                referenceId: String(payment._id),
                reason: `Reversed deleted farmer payment (${supplier.name}): ₹${payment.amount}`,
                createdBy: req.user.id,
            }, session);
            await models_1.Payment.deleteOne({ _id: payment._id }, session ? { session } : undefined);
            await syncSupplierPayable(supplier._id, session);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: locPlantId ? String(locPlantId) : null,
                shopId: locShopId ? String(locShopId) : null,
                action: 'DELETE_FARMER_PAYMENT',
                entityType: 'Payment',
                entityId: String(payment._id),
                beforeData: { supplierId: String(supplier._id), amount: payment.amount, paymentMethod: payment.paymentMethod, notes: payment.notes },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Farmer payment deleted & Gala/balance updated');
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
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
            filter.shopId = null;
        }
        else {
            if (req.query.locationType)
                filter.locationType = req.query.locationType;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.supplierId)
            filter.supplierId = req.query.supplierId;
        if (req.query.search) {
            const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const matchingSuppliers = await models_1.Supplier.find({
                organizationId: req.scope.organizationId,
                $or: [{ farmerCode: rx }, { name: rx }, { phone: rx }, { address: rx }],
            })
                .select('_id')
                .lean();
            filter.supplierId = { $in: matchingSuppliers.map((s) => s._id) };
        }
        const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
        const todayKey = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
        const todayStart = new Date(`${todayKey}T00:00:00.000+05:30`);
        const todayEnd = new Date(`${todayKey}T23:59:59.999+05:30`);
        const todayFilter = { ...filter, collectionDate: { $gte: todayStart, $lte: todayEnd } };
        const [rows, total, todayDocs] = await Promise.all([
            models_1.MilkCollection.find(filter)
                .populate('supplierId', 'name phone farmerCode address')
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .sort({ collectionDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.MilkCollection.countDocuments(filter),
            models_1.MilkCollection.find(todayFilter)
                .select('quantityLitres fatPercent snfPercent totalAmount paidAmount qualityStatus')
                .lean(),
        ]);
        const todayAccepted = todayDocs.filter((d) => d.qualityStatus === 'ACCEPTED');
        const todayLitres = Number(todayAccepted.reduce((s, d) => s + Number(d.quantityLitres || 0), 0).toFixed(2));
        const todayAvgFat = todayLitres > 0
            ? Number((todayAccepted.reduce((s, d) => s + Number(d.fatPercent || 0) * Number(d.quantityLitres || 0), 0) / todayLitres).toFixed(2))
            : 0;
        const todayAvgSnf = todayLitres > 0
            ? Number((todayAccepted.reduce((s, d) => s + Number(d.snfPercent ?? 0) * Number(d.quantityLitres || 0), 0) / todayLitres).toFixed(2))
            : 0;
        const todayAmount = Number(todayAccepted.reduce((s, d) => s + Number(d.totalAmount || 0), 0).toFixed(2));
        const todayPaid = Number(todayAccepted.reduce((s, d) => s + Number(d.paidAmount || 0), 0).toFixed(2));
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Milk collections fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            todaySummary: {
                date: todayKey,
                totalEntries: todayDocs.length,
                acceptedEntries: todayAccepted.length,
                totalLitres: todayLitres,
                avgFat: todayAvgFat,
                avgSnf: todayAvgSnf,
                totalAmount: todayAmount,
                totalPaid: todayPaid,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
async function downloadMilkCollectionsPdf(req, res, next) {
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
            if (req.query.locationType)
                filter.locationType = req.query.locationType;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.supplierId)
            filter.supplierId = req.query.supplierId;
        if (req.query.search) {
            const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const matchingSuppliers = await models_1.Supplier.find({
                organizationId: req.scope.organizationId,
                $or: [{ farmerCode: rx }, { name: rx }, { phone: rx }, { address: rx }],
            })
                .select('_id')
                .lean();
            filter.supplierId = { $in: matchingSuppliers.map((s) => s._id) };
        }
        const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
        const todayKey = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
        let startDate = req.query.startDate ? String(req.query.startDate).slice(0, 10) : todayKey;
        let endDate = req.query.endDate ? String(req.query.endDate).slice(0, 10) : startDate;
        if (startDate && endDate && startDate > endDate) {
            const tmp = startDate;
            startDate = endDate;
            endDate = tmp;
        }
        const dateFilter = {};
        if (startDate) {
            const s = new Date(`${startDate}T00:00:00.000+05:30`);
            if (!Number.isNaN(s.getTime()))
                dateFilter.$gte = s;
        }
        if (endDate) {
            const e = new Date(`${endDate}T23:59:59.999+05:30`);
            if (!Number.isNaN(e.getTime()))
                dateFilter.$lte = e;
        }
        if (Object.keys(dateFilter).length > 0) {
            filter.collectionDate = dateFilter;
        }
        const reportMode = String(req.query.mode || 'FARMER_SUMMARY').toUpperCase();
        const paymentFilter = {
            organizationId: req.scope.organizationId,
            referenceType: 'FARMER_SETTLEMENT',
            status: 'COMPLETED',
            ...(Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {}),
            ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
        };
        if (filter.shopId) {
            paymentFilter.shopId = filter.shopId;
        }
        else if (filter.plantId) {
            paymentFilter.plantId = filter.plantId;
            paymentFilter.shopId = null;
        }
        const [collections, settlementPayments, orgDoc, locDoc] = await Promise.all([
            models_1.MilkCollection.find(filter)
                .populate('supplierId', 'name phone farmerCode')
                .sort({ collectionDate: -1, createdAt: 1 })
                .lean(),
            reportMode === 'FARMER_SUMMARY'
                ? models_1.Payment.find(paymentFilter)
                    .populate('supplierId', 'name phone farmerCode')
                    .select('supplierId amount createdAt')
                    .lean()
                : Promise.resolve([]),
            models_1.Organization.findById(req.scope.organizationId).select('name').lean().catch(() => null),
            filter.shopId
                ? models_1.Shop.findById(filter.shopId).select('name').lean().catch(() => null)
                : filter.plantId
                    ? models_1.Plant.findById(filter.plantId).select('name').lean().catch(() => null)
                    : Promise.resolve(null),
        ]);
        const periodLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
        const safePeriod = periodLabel.replace(/[^a-zA-Z0-9._-]/g, '-');
        if (reportMode === 'FARMER_SUMMARY') {
            const farmerMap = new Map();
            const getOrCreate = (sup) => {
                const sid = String(sup?._id || sup || 'UNKNOWN');
                let entry = farmerMap.get(sid);
                if (!entry) {
                    entry = {
                        supplierId: sid,
                        farmerCode: sup?.farmerCode || '',
                        name: sup?.name || 'Unknown Farmer',
                        phone: sup?.phone || '',
                        entriesCount: 0,
                        totalLitres: 0,
                        fatWeighted: 0,
                        snfWeighted: 0,
                        totalAmount: 0,
                        spotPaid: 0,
                        settlementPaid: 0,
                        totalPaid: 0,
                    };
                    farmerMap.set(sid, entry);
                }
                return entry;
            };
            for (const c of collections) {
                if (c.qualityStatus && c.qualityStatus !== 'ACCEPTED')
                    continue;
                const sup = c.supplierId && typeof c.supplierId === 'object' ? c.supplierId : null;
                const row = getOrCreate(sup);
                const qty = Number(c.quantityLitres || 0);
                row.entriesCount += 1;
                row.totalLitres += qty;
                row.fatWeighted += Number(c.fatPercent || 0) * qty;
                row.snfWeighted += Number(c.snfPercent ?? 0) * qty;
                row.totalAmount += Number(c.totalAmount || 0);
                row.spotPaid += Number(c.paidAmount || 0);
            }
            for (const p of settlementPayments) {
                const sup = p.supplierId && typeof p.supplierId === 'object' ? p.supplierId : null;
                const row = getOrCreate(sup);
                row.settlementPaid += Number(p.amount || 0);
            }
            const farmerSummaries = [...farmerMap.values()]
                .map((r) => {
                    const totalLitres = Number(r.totalLitres.toFixed(2));
                    const totalAmount = Number(r.totalAmount.toFixed(2));
                    const totalPaid = Number((r.spotPaid + r.settlementPaid).toFixed(2));
                    const avgFat = totalLitres > 0 ? Number((r.fatWeighted / totalLitres).toFixed(2)) : 0;
                    const avgSnf = totalLitres > 0 ? Number((r.snfWeighted / totalLitres).toFixed(2)) : 0;
                    return {
                        ...r,
                        totalLitres,
                        totalAmount,
                        totalPaid,
                        avgFat,
                        avgSnf,
                    };
                })
                .sort((a, b) => {
                    const ca = String(a.farmerCode || 'ZZZZZ');
                    const cb = String(b.farmerCode || 'ZZZZZ');
                    const cmp = ca.localeCompare(cb, undefined, { numeric: true, sensitivity: 'base' });
                    if (cmp !== 0)
                        return cmp;
                    return String(a.name || '').localeCompare(String(b.name || ''));
                });
            const pdf = await (0, pdfGenerator_1.buildFarmerMilkSummaryReportPdfBuffer)({
                orgName: orgDoc?.name ? String(orgDoc.name).toUpperCase() : 'SUDDHANTA DAIRY',
                locationName: locDoc?.name || '',
                periodLabel,
                farmerSummaries,
            });
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="milk-farmer-summary-${safePeriod}.pdf"`);
            return res.send(pdf);
        }
        const pdf = await (0, pdfGenerator_1.buildMilkCollectionReportPdfBuffer)({
            orgName: orgDoc?.name ? String(orgDoc.name).toUpperCase() : 'SUDDHANTA DAIRY',
            locationName: locDoc?.name || '',
            periodLabel,
            collections,
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="milk-collection-${safePeriod}.pdf"`);
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
function resolveAdminCollectionDate(rawDate, shift, actorRole, fallbackDate = new Date()) {
    const isAdmin = [constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.SHOP_ADMIN].includes(actorRole);
    if (!rawDate || !String(rawDate).trim() || !isAdmin) {
        return fallbackDate;
    }
    const raw = String(rawDate).trim();
    const todayIst = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    let parsed;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        if (raw === todayIst) {
            return fallbackDate;
        }
        const timePart = shift === 'EVENING' ? '18:00:00.000+05:30' : '08:00:00.000+05:30';
        parsed = new Date(`${raw}T${timePart}`);
    }
    else {
        parsed = new Date(raw);
    }
    if (Number.isNaN(parsed.getTime())) {
        throw new apiResponse_1.AppError('Invalid collectionDate format', 400, 'INVALID_COLLECTION_DATE');
    }
    const parsedIstDay = new Date(parsed.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
    if (parsedIstDay > todayIst) {
        throw new apiResponse_1.AppError('Future-dated milk collection entries are not allowed', 400, 'FUTURE_DATE_NOT_ALLOWED');
    }
    return parsed;
}
async function createMilkCollection(req, res, next) {
    try {
        const loc = resolveMilkLocation(req);
        const data = req.body;
        const resolvedCollectionDate = resolveAdminCollectionDate(data.collectionDate, data.shift, req.user.role, new Date());
        const supplierQuery = { _id: data.supplierId, organizationId: req.scope.organizationId, isDeleted: { $ne: true } };
        if (loc.locationType === 'SHOP') {
            supplierQuery.shopId = loc.shopId;
        }
        else {
            supplierQuery.plantId = loc.plantId;
            supplierQuery.shopId = null;
        }
        const supplier = await models_1.Supplier.findOne(supplierQuery).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Farmer / Supplier not found for this location', 404, 'SUPPLIER_NOT_FOUND'));
        let result;
        try {
            result = await (0, transaction_1.runInTransaction)(async (session) => {
                if (data.idempotencyKey) {
                    const existing = await models_1.MilkCollection.findOne({
                        organizationId: req.scope.organizationId,
                        idempotencyKey: data.idempotencyKey,
                    }).session(session || null);
                    if (existing) {
                        return { entry: existing, duplicatePrevented: true };
                    }
                }
                const recentDayStart = new Date(resolvedCollectionDate);
                recentDayStart.setUTCHours(0, 0, 0, 0);
                const recentDayEnd = new Date(recentDayStart.getTime() + 86400000);
                const recentDup = await models_1.MilkCollection.findOne({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    supplierId: data.supplierId,
                    shift: data.shift,
                    milkType: data.milkType,
                    quantityLitres: data.quantityLitres,
                    fatPercent: data.fatPercent,
                    collectionDate: { $gte: recentDayStart, $lt: recentDayEnd },
                    createdAt: { $gte: new Date(Date.now() - 15000) },
                }).session(session || null);
                if (recentDup) {
                    return { entry: recentDup, duplicatePrevented: true };
                }
                const { locationDoc, milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, data.milkProductId, session);
                const defaultFatRates = locationDoc.milkFatRates || { cowRatePerFat: 7.5, buffaloRatePerFat: 8.5, mixedRatePerFat: 8.0 };
                const defaultRatePerFat = data.milkType === 'BUFFALO'
                    ? defaultFatRates.buffaloRatePerFat
                    : data.milkType === 'MIXED'
                        ? defaultFatRates.mixedRatePerFat
                        : defaultFatRates.cowRatePerFat;
                const ratePerFat = data.ratePerFat !== undefined ? Number(data.ratePerFat) : Number(defaultRatePerFat || 0);
                const computedRatePerLitre = Number((data.fatPercent * ratePerFat).toFixed(2));
                const ratePerLitre = data.ratePerLitre !== undefined ? Number(data.ratePerLitre) : computedRatePerLitre;
                const totalAmount = data.qualityStatus === 'REJECTED' ? 0 : Number((data.quantityLitres * ratePerLitre).toFixed(2));
                const paidAmount = data.qualityStatus === 'REJECTED' || data.paymentMethod === 'CREDIT'
                    ? 0
                    : Math.min(totalAmount, data.paidAmount !== undefined ? data.paidAmount : totalAmount);
                const paymentStatus = totalAmount === 0 || paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
                const [created] = await models_1.MilkCollection.create([
                    {
                        ...data,
                        collectionDate: resolvedCollectionDate,
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        milkProductId: milkProduct?._id || null,
                        idempotencyKey: data.idempotencyKey || undefined,
                        ratePerFat,
                        ratePerLitre,
                        totalAmount,
                        paidAmount,
                        paymentStatus,
                        createdBy: req.user.id,
                    },
                ], session ? { session } : undefined);
                if (data.qualityStatus === 'ACCEPTED') {
                    if (milkProduct) {
                        await (0, inventoryService_1.addStock)({
                            organizationId: req.scope.organizationId,
                            locationType: loc.locationType,
                            plantId: loc.plantId,
                            shopId: loc.shopId,
                            productId: String(milkProduct._id),
                            batchNumber: 'MILK-TANK',
                            quantity: data.quantityLitres,
                            costPrice: ratePerLitre,
                            movementType: 'IN',
                            referenceType: 'MILK_PROCUREMENT',
                            referenceId: String(created._id),
                            reason: `Farmer milk: ${supplier.name} (${data.quantityLitres}L @ ${data.fatPercent}% Fat)`,
                            createdBy: req.user.id,
                        }, session);
                    }
                    const unpaidDelta = Number((totalAmount - paidAmount).toFixed(2));
                    if (unpaidDelta !== 0) {
                        await models_1.Supplier.updateOne({ _id: supplier._id }, { $inc: { currentPayable: unpaidDelta } }, session ? { session } : undefined);
                    }
                }
                if (paidAmount > 0 && data.paymentMethod !== 'CREDIT') {
                    const galaType = data.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                    await models_1.Payment.create([
                        {
                            organizationId: req.scope.organizationId,
                            locationType: loc.locationType,
                            plantId: loc.plantId,
                            shopId: loc.shopId,
                            referenceType: 'MILK_PROCUREMENT',
                            referenceId: created._id,
                            idempotencyKey: data.idempotencyKey ? `MILK_PAY:${data.idempotencyKey}` : undefined,
                            supplierId: data.supplierId,
                            paymentMethod: data.paymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
                            direction: 'OUT',
                            amount: paidAmount,
                            status: 'COMPLETED',
                            galaType,
                            notes: `Milk collection payment (${data.quantityLitres}L ${data.milkType} @ ${data.fatPercent}% Fat)`,
                            createdBy: req.user.id,
                        },
                    ], session ? { session } : undefined);
                    await (0, galaService_1.recordGalaTransaction)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        accountType: galaType,
                        idempotencyKey: data.idempotencyKey ? `GALA:MILK_PAY:${data.idempotencyKey}` : undefined,
                        transactionType: 'SUPPLIER_OUT',
                        direction: 'OUT',
                        amount: paidAmount,
                        referenceType: 'MILK_PROCUREMENT',
                        referenceId: String(created._id),
                        reason: `Milk collection: ${supplier.name}`,
                        createdBy: req.user.id,
                    }, session);
                }
                return { entry: created, duplicatePrevented: false };
            });
        }
        catch (dupErr) {
            if (dupErr?.code === 11000 && data.idempotencyKey) {
                const existing = await models_1.MilkCollection.findOne({
                    organizationId: req.scope.organizationId,
                    idempotencyKey: data.idempotencyKey,
                }).lean();
                if (existing) {
                    return (0, apiResponse_1.sendSuccess)(res, existing, 'Milk collection already recorded', 200);
                }
            }
            throw dupErr;
        }
        return (0, apiResponse_1.sendSuccess)(res, result.entry, result.duplicatePrevented ? 'Milk collection already recorded' : 'Milk collection recorded and tank stock updated', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function syncSupplierPayable(supplierId, session) {
    const supplier = await models_1.Supplier.findById(supplierId).session(session || null);
    if (!supplier)
        return;
    const [acceptedAgg, settledAgg, purchaseAgg] = await Promise.all([
        models_1.MilkCollection.aggregate([
            { $match: { supplierId: supplier._id, qualityStatus: 'ACCEPTED' } },
            { $group: { _id: null, earned: { $sum: '$totalAmount' }, spotPaid: { $sum: '$paidAmount' } } },
        ]).session(session || null),
        models_1.Payment.aggregate([
            { $match: { supplierId: supplier._id, referenceType: 'FARMER_SETTLEMENT', status: 'COMPLETED' } },
            { $group: { _id: null, paid: { $sum: '$amount' } } },
        ]).session(session || null),
        models_1.Purchase.aggregate([
            { $match: { supplierId: supplier._id, status: 'RECEIVED' } },
            { $group: { _id: null, total: { $sum: '$totalAmount' }, paid: { $sum: '$paidAmount' } } },
        ]).session(session || null),
    ]);
    const opening = Number(supplier.openingBalance || 0);
    const milkEarned = acceptedAgg[0]?.earned || 0;
    const milkSpotPaid = acceptedAgg[0]?.spotPaid || 0;
    const settlements = settledAgg[0]?.paid || 0;
    const purchaseDue = (purchaseAgg[0]?.total || 0) - (purchaseAgg[0]?.paid || 0);
    supplier.currentPayable = Number((opening + milkEarned + purchaseDue - milkSpotPaid - settlements).toFixed(2));
    await supplier.save(session ? { session } : undefined);
}
function buildScopedMilkCollectionFilter(req) {
    const filter = { _id: req.params.id, organizationId: req.scope.organizationId };
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        filter.shopId = req.scope.shopId;
    }
    else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        filter.plantId = req.scope.plantId;
        filter.shopId = null;
    }
    return filter;
}
async function updateMilkCollection(req, res, next) {
    try {
        const filter = buildScopedMilkCollectionFilter(req);
        const data = req.body;
        const updated = await (0, transaction_1.runInTransaction)(async (session) => {
            const oldEntry = await models_1.MilkCollection.findOne(filter).session(session || null);
            if (!oldEntry)
                throw new apiResponse_1.AppError('Milk collection entry not found', 404, 'MILK_ENTRY_NOT_FOUND');
            const loc = {
                locationType: oldEntry.locationType || (oldEntry.shopId ? 'SHOP' : 'PLANT'),
                plantId: oldEntry.plantId ? String(oldEntry.plantId) : null,
                shopId: oldEntry.shopId ? String(oldEntry.shopId) : null,
            };
            const targetSupplierId = data.supplierId || String(oldEntry.supplierId);
            const isReassigningSupplier = Boolean(data.supplierId && String(data.supplierId) !== String(oldEntry.supplierId));
            const supplierQuery = {
                _id: targetSupplierId,
                organizationId: req.scope.organizationId,
                ...(isReassigningSupplier ? { isDeleted: { $ne: true } } : {}),
                ...(loc.locationType === 'SHOP' ? { shopId: loc.shopId } : { plantId: loc.plantId, shopId: null }),
            };
            const targetSupplier = await models_1.Supplier.findOne(supplierQuery).session(session || null).lean();
            if (!targetSupplier)
                throw new apiResponse_1.AppError('Farmer / Supplier not found for this location', 404, 'SUPPLIER_NOT_FOUND');
            const { locationDoc, milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, data.milkProductId || (oldEntry.milkProductId ? String(oldEntry.milkProductId) : null), session);
            const nextMilkType = data.milkType || oldEntry.milkType;
            const nextQty = data.quantityLitres !== undefined ? Number(data.quantityLitres) : oldEntry.quantityLitres;
            const nextFat = data.fatPercent !== undefined ? Number(data.fatPercent) : oldEntry.fatPercent;
            const nextSnf = data.snfPercent !== undefined ? Number(data.snfPercent) : oldEntry.snfPercent;
            const nextQuality = data.qualityStatus || oldEntry.qualityStatus;
            const nextPaymentMethod = data.paymentMethod || oldEntry.paymentMethod;
            const defaultFatRates = locationDoc.milkFatRates || { cowRatePerFat: 7.5, buffaloRatePerFat: 8.5, mixedRatePerFat: 8.0 };
            const defaultRatePerFat = nextMilkType === 'BUFFALO'
                ? defaultFatRates.buffaloRatePerFat
                : nextMilkType === 'MIXED'
                    ? defaultFatRates.mixedRatePerFat
                    : defaultFatRates.cowRatePerFat;
            const nextRatePerFat = data.ratePerFat !== undefined
                ? Number(data.ratePerFat)
                : (data.milkType !== undefined && data.milkType !== oldEntry.milkType
                    ? Number(defaultRatePerFat ?? 0)
                    : Number(oldEntry.ratePerFat ?? defaultRatePerFat ?? 0));
            const computedRatePerLitre = Number((nextFat * nextRatePerFat).toFixed(2));
            const nextRatePerLitre = data.ratePerLitre !== undefined
                ? Number(data.ratePerLitre)
                : (data.fatPercent !== undefined || data.ratePerFat !== undefined || data.milkType !== undefined
                    ? computedRatePerLitre
                    : oldEntry.ratePerLitre);
            const nextTotalAmount = nextQuality === 'REJECTED' ? 0 : Number((nextQty * nextRatePerLitre).toFixed(2));
            const oldPaidFallback = oldEntry.qualityStatus === 'REJECTED'
                ? nextTotalAmount
                : (oldEntry.paidAmount !== undefined && oldEntry.paidAmount !== null ? oldEntry.paidAmount : nextTotalAmount);
            const nextPaidAmount = nextQuality === 'REJECTED' || nextPaymentMethod === 'CREDIT'
                ? 0
                : Math.min(nextTotalAmount, data.paidAmount !== undefined ? Number(data.paidAmount) : (oldEntry.paymentMethod === 'CREDIT' ? nextTotalAmount : Math.min(nextTotalAmount, oldPaidFallback)));
            const nextPaymentStatus = nextTotalAmount === 0 || nextPaidAmount >= nextTotalAmount ? 'PAID' : nextPaidAmount > 0 ? 'PARTIAL' : 'UNPAID';
            // 1. Reconcile Tank Inventory
            const oldAcceptedQty = oldEntry.qualityStatus === 'ACCEPTED' ? Number(oldEntry.quantityLitres || 0) : 0;
            const newAcceptedQty = nextQuality === 'ACCEPTED' ? nextQty : 0;
            const oldTankProductId = oldEntry.milkProductId ? String(oldEntry.milkProductId) : (milkProduct ? String(milkProduct._id) : null);
            const newTankProductId = milkProduct ? String(milkProduct._id) : oldTankProductId;
            if (oldAcceptedQty > 0 && newAcceptedQty > 0 && oldTankProductId && newTankProductId && oldTankProductId !== newTankProductId) {
                const oldStats = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, oldTankProductId, session, true);
                if (oldStats.availableMilkLitres < oldAcceptedQty - 1e-6) {
                    throw new apiResponse_1.AppError(`Cannot transfer ${oldAcceptedQty} L from the previous milk tank product (Available: ${oldStats.availableMilkLitres} L).`, 400, 'INSUFFICIENT_MILK_STOCK');
                }
                await (0, inventoryService_1.deductStockFEFO)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productId: oldTankProductId,
                    batchNumber: 'MILK-TANK',
                    quantity: oldAcceptedQty,
                    movementType: 'ADJUSTMENT',
                    referenceType: 'MILK_PROCUREMENT_EDIT',
                    referenceId: String(oldEntry._id),
                    reason: `Changed milk tank product (-${oldAcceptedQty}L)`,
                    createdBy: req.user.id,
                }, session);
                await (0, inventoryService_1.addStock)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productId: newTankProductId,
                    batchNumber: 'MILK-TANK',
                    quantity: newAcceptedQty,
                    costPrice: nextRatePerLitre,
                    movementType: 'IN',
                    referenceType: 'MILK_PROCUREMENT_EDIT',
                    referenceId: String(oldEntry._id),
                    reason: `Changed milk tank product (+${newAcceptedQty}L): ${targetSupplier.name}`,
                    createdBy: req.user.id,
                }, session);
            }
            else {
                const qtyDelta = Number((newAcceptedQty - oldAcceptedQty).toFixed(4));
                const deltaProductId = newAcceptedQty === 0 && oldAcceptedQty > 0 && oldTankProductId
                    ? oldTankProductId
                    : milkProduct
                        ? String(milkProduct._id)
                        : null;
                if (qtyDelta !== 0 && deltaProductId) {
                    if (qtyDelta > 0) {
                        await (0, inventoryService_1.addStock)({
                            organizationId: req.scope.organizationId,
                            locationType: loc.locationType,
                            plantId: loc.plantId,
                            shopId: loc.shopId,
                            productId: deltaProductId,
                            batchNumber: 'MILK-TANK',
                            quantity: qtyDelta,
                            costPrice: nextRatePerLitre,
                            movementType: 'IN',
                            referenceType: 'MILK_PROCUREMENT_EDIT',
                            referenceId: String(oldEntry._id),
                            reason: `Edited milk entry (+${qtyDelta}L): ${targetSupplier.name}`,
                            createdBy: req.user.id,
                        }, session);
                    }
                    else {
                        const needRemove = Math.abs(qtyDelta);
                        const tankStats = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, deltaProductId, session, true);
                        if (tankStats.availableMilkLitres < needRemove - 1e-6) {
                            throw new apiResponse_1.AppError(`Cannot reduce milk by ${needRemove} L because only ${tankStats.availableMilkLitres} L is currently available in the tank.`, 400, 'INSUFFICIENT_MILK_STOCK');
                        }
                        await (0, inventoryService_1.deductStockFEFO)({
                            organizationId: req.scope.organizationId,
                            locationType: loc.locationType,
                            plantId: loc.plantId,
                            shopId: loc.shopId,
                            productId: deltaProductId,
                            batchNumber: 'MILK-TANK',
                            quantity: needRemove,
                            movementType: 'ADJUSTMENT',
                            referenceType: 'MILK_PROCUREMENT_EDIT',
                            referenceId: String(oldEntry._id),
                            reason: `Edited milk entry (-${needRemove}L): ${targetSupplier.name}`,
                            createdBy: req.user.id,
                        }, session);
                    }
                }
            }
            // 2. Reconcile Gala & Payments if paidAmount or paymentMethod changed
            const oldPaid = oldEntry.qualityStatus === 'ACCEPTED' && oldEntry.paymentMethod !== 'CREDIT' ? Number(oldEntry.paidAmount || 0) : 0;
            const oldGala = oldEntry.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
            const newGala = nextPaymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
            if (oldPaid !== nextPaidAmount || (oldPaid > 0 && oldGala !== newGala)) {
                if (oldPaid > 0) {
                    await (0, galaService_1.recordGalaTransaction)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        accountType: oldGala,
                        transactionType: 'REVERSAL',
                        direction: 'IN',
                        amount: oldPaid,
                        referenceType: 'MILK_PROCUREMENT_EDIT',
                        referenceId: String(oldEntry._id),
                        reason: `Reversed milk payment on edit (${targetSupplier.name})`,
                        createdBy: req.user.id,
                    }, session);
                    await models_1.Payment.updateMany({ organizationId: req.scope.organizationId, referenceType: 'MILK_PROCUREMENT', referenceId: oldEntry._id, status: 'COMPLETED' }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
                }
                if (nextPaidAmount > 0 && nextPaymentMethod !== 'CREDIT') {
                    await models_1.Payment.create([
                        {
                            organizationId: req.scope.organizationId,
                            locationType: loc.locationType,
                            plantId: loc.plantId,
                            shopId: loc.shopId,
                            referenceType: 'MILK_PROCUREMENT',
                            referenceId: oldEntry._id,
                            supplierId: targetSupplier._id,
                            paymentMethod: nextPaymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
                            direction: 'OUT',
                            amount: nextPaidAmount,
                            status: 'COMPLETED',
                            galaType: newGala,
                            notes: `Edited milk collection payment (${nextQty}L ${nextMilkType} @ ${nextFat}% Fat)`,
                            createdBy: req.user.id,
                        },
                    ], session ? { session } : undefined);
                    await (0, galaService_1.recordGalaTransaction)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        accountType: newGala,
                        transactionType: 'SUPPLIER_OUT',
                        direction: 'OUT',
                        amount: nextPaidAmount,
                        referenceType: 'MILK_PROCUREMENT_EDIT',
                        referenceId: String(oldEntry._id),
                        reason: `Updated milk collection: ${targetSupplier.name}`,
                        createdBy: req.user.id,
                    }, session);
                }
            }
            else if (String(oldEntry.supplierId) !== String(targetSupplier._id) && nextPaidAmount > 0) {
                await models_1.Payment.updateMany({ organizationId: req.scope.organizationId, referenceType: 'MILK_PROCUREMENT', referenceId: oldEntry._id, status: 'COMPLETED' }, { $set: { supplierId: targetSupplier._id } }, session ? { session } : undefined);
            }
            const beforeData = {
                supplierId: oldEntry.supplierId,
                collectionDate: oldEntry.collectionDate,
                shift: oldEntry.shift,
                quantityLitres: oldEntry.quantityLitres,
                fatPercent: oldEntry.fatPercent,
                ratePerLitre: oldEntry.ratePerLitre,
                totalAmount: oldEntry.totalAmount,
                paidAmount: oldEntry.paidAmount,
                qualityStatus: oldEntry.qualityStatus,
            };
            const prevSupplierId = String(oldEntry.supplierId);
            oldEntry.supplierId = targetSupplier._id;
            oldEntry.milkProductId = milkProduct?._id || oldEntry.milkProductId;
            if (data.shift)
                oldEntry.shift = data.shift;
            if (data.collectionDate !== undefined) {
                oldEntry.collectionDate = resolveAdminCollectionDate(data.collectionDate, data.shift || oldEntry.shift, req.user.role, oldEntry.collectionDate);
            }
            oldEntry.milkType = nextMilkType;
            oldEntry.quantityLitres = nextQty;
            oldEntry.fatPercent = nextFat;
            oldEntry.snfPercent = nextSnf;
            oldEntry.qualityStatus = nextQuality;
            oldEntry.ratePerFat = nextRatePerFat;
            oldEntry.ratePerLitre = nextRatePerLitre;
            oldEntry.totalAmount = nextTotalAmount;
            oldEntry.paidAmount = nextPaidAmount;
            oldEntry.paymentMethod = nextPaymentMethod;
            oldEntry.paymentStatus = nextPaymentStatus;
            if (data.notes !== undefined)
                oldEntry.notes = data.notes;
            await oldEntry.save(session ? { session } : undefined);
            await syncSupplierPayable(targetSupplier._id, session);
            if (prevSupplierId !== String(targetSupplier._id)) {
                await syncSupplierPayable(prevSupplierId, session);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: 'UPDATE_MILK_COLLECTION',
                entityType: 'MilkCollection',
                entityId: String(oldEntry._id),
                beforeData,
                afterData: {
                    supplierId: oldEntry.supplierId,
                    collectionDate: oldEntry.collectionDate,
                    shift: oldEntry.shift,
                    quantityLitres: oldEntry.quantityLitres,
                    fatPercent: oldEntry.fatPercent,
                    ratePerLitre: oldEntry.ratePerLitre,
                    totalAmount: oldEntry.totalAmount,
                    paidAmount: oldEntry.paidAmount,
                    qualityStatus: oldEntry.qualityStatus,
                },
            }, session);
            return oldEntry;
        });
        return (0, apiResponse_1.sendSuccess)(res, updated, 'Milk collection updated & tank/ledger synced');
    }
    catch (err) {
        next(err);
    }
}
async function deleteMilkCollection(req, res, next) {
    try {
        const filter = buildScopedMilkCollectionFilter(req);
        await (0, transaction_1.runInTransaction)(async (session) => {
            const entry = await models_1.MilkCollection.findOne(filter).session(session || null);
            if (!entry)
                throw new apiResponse_1.AppError('Milk collection entry not found', 404, 'MILK_ENTRY_NOT_FOUND');
            const loc = {
                locationType: entry.locationType || (entry.shopId ? 'SHOP' : 'PLANT'),
                plantId: entry.plantId ? String(entry.plantId) : null,
                shopId: entry.shopId ? String(entry.shopId) : null,
            };
            const supplier = await models_1.Supplier.findById(entry.supplierId).session(session || null).lean();
            if (entry.qualityStatus === 'ACCEPTED') {
                const { milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, entry.milkProductId ? String(entry.milkProductId) : null, session);
                if (milkProduct) {
                    const tankStats = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, milkProduct._id, session, true);
                    if (tankStats.availableMilkLitres < entry.quantityLitres - 1e-6) {
                        throw new apiResponse_1.AppError(`Cannot delete this milk entry (${entry.quantityLitres} L) because its milk has already been used in production or sales (Available tank stock: ${tankStats.availableMilkLitres} L).`, 400, 'INSUFFICIENT_MILK_STOCK');
                    }
                    await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(milkProduct._id),
                        batchNumber: 'MILK-TANK',
                        quantity: entry.quantityLitres,
                        movementType: 'ADJUSTMENT',
                        referenceType: 'MILK_PROCUREMENT_DELETE',
                        referenceId: String(entry._id),
                        reason: `Deleted milk entry (${entry.quantityLitres}L): ${supplier?.name || ''}`,
                        createdBy: req.user.id,
                    }, session);
                }
            }
            if (entry.qualityStatus === 'ACCEPTED' && entry.paidAmount > 0 && entry.paymentMethod !== 'CREDIT') {
                const galaType = entry.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    accountType: galaType,
                    idempotencyKey: `REVERSAL:MILK:${entry._id}`,
                    transactionType: 'REVERSAL',
                    direction: 'IN',
                    amount: entry.paidAmount,
                    referenceType: 'MILK_PROCUREMENT_DELETE',
                    referenceId: String(entry._id),
                    reason: `Refund reversal for deleted milk entry (${supplier?.name || ''})`,
                    createdBy: req.user.id,
                }, session);
                await models_1.Payment.updateMany({ organizationId: req.scope.organizationId, referenceType: 'MILK_PROCUREMENT', referenceId: entry._id, status: 'COMPLETED' }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
            }
            await models_1.MilkCollection.deleteOne({ _id: entry._id }, session ? { session } : undefined);
            await syncSupplierPayable(entry.supplierId, session);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: 'DELETE_MILK_COLLECTION',
                entityType: 'MilkCollection',
                entityId: String(entry._id),
                beforeData: {
                    supplierId: entry.supplierId,
                    quantityLitres: entry.quantityLitres,
                    fatPercent: entry.fatPercent,
                    totalAmount: entry.totalAmount,
                    paidAmount: entry.paidAmount,
                },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Milk collection deleted and tank/ledger reversed');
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
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
            filter.shopId = null;
        }
        else {
            if (req.query.locationType)
                filter.locationType = req.query.locationType;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        const [rows, total] = await Promise.all([
            models_1.Production.find(filter)
                .populate('productId', 'name sku unit defaultSellingPrice shopPrices purchasePrice')
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .sort({ productionDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Production.countDocuments(filter),
        ]);
        const prodIds = rows.map((r) => r._id);
        const batchNumbers = [...new Set(rows.map((r) => r.batchNumber).filter(Boolean))];
        const [batches, batchSalesAgg, batchOrderMovements] = prodIds.length
            ? await Promise.all([
                models_1.ProductionBatch.find({ productionId: { $in: prodIds } })
                    .select('productionId initialQuantity remainingQuantity costPerUnit')
                    .lean(),
                models_1.SaleItem.aggregate([
                    {
                        $match: {
                            organizationId: new mongoose_1.default.Types.ObjectId(req.scope.organizationId),
                            batchNumber: { $in: batchNumbers },
                            ...(filter.shopId ? { shopId: new mongoose_1.default.Types.ObjectId(filter.shopId) } : {}),
                        },
                    },
                    { $lookup: { from: 'sales', localField: 'saleId', foreignField: '_id', as: 'sale' } },
                    { $unwind: '$sale' },
                    { $match: { 'sale.status': 'COMPLETED' } },
                    {
                        $group: {
                            _id: { productId: '$productId', batchNumber: '$batchNumber' },
                            soldQty: { $sum: '$quantity' },
                            soldRevenue: { $sum: '$totalAmount' },
                        },
                    },
                ]),
                models_1.StockMovement.find({
                    organizationId: req.scope.organizationId,
                    batchNumber: { $in: batchNumbers },
                    movementType: 'ORDER_COMMIT',
                    referenceType: 'ORDER',
                    quantityChange: { $lt: 0 },
                    ...(filter.shopId ? { shopId: filter.shopId } : {}),
                })
                    .select('productId batchNumber quantityChange referenceId')
                    .lean(),
            ])
            : [[], [], []];
        const batchMap = new Map(batches.map((b) => [String(b.productionId), b]));
        const saleByBatchMap = new Map();
        for (const s of batchSalesAgg) {
            const key = `${String(s._id.productId)}:${s._id.batchNumber}`;
            saleByBatchMap.set(key, {
                soldQty: Number(s.soldQty || 0),
                soldRevenue: Number(s.soldRevenue || 0),
                posSoldQty: Number(s.soldQty || 0),
                onlineSoldQty: 0,
            });
        }
        if (batchOrderMovements.length) {
            const orderIds = [...new Set(batchOrderMovements.map((m) => String(m.referenceId)).filter(Boolean))];
            const orderItems = orderIds.length
                ? await models_1.OrderItem.find({ orderId: { $in: orderIds } })
                    .select('orderId productId quantity unitPrice totalAmount')
                    .lean()
                : [];
            const orderUnitPriceMap = new Map();
            for (const oi of orderItems) {
                const key = `${String(oi.orderId)}:${String(oi.productId)}`;
                const prev = orderUnitPriceMap.get(key) || { qty: 0, amount: 0, unitPrice: Number(oi.unitPrice || 0) };
                prev.qty += Number(oi.quantity || 0);
                prev.amount += Number(oi.totalAmount || 0);
                if (!prev.unitPrice && oi.unitPrice)
                    prev.unitPrice = Number(oi.unitPrice);
                orderUnitPriceMap.set(key, prev);
            }
            for (const m of batchOrderMovements) {
                const qty = Math.abs(Number(m.quantityChange || 0));
                if (qty <= 0)
                    continue;
                const priceInfo = orderUnitPriceMap.get(`${String(m.referenceId)}:${String(m.productId)}`);
                const effectiveRate = priceInfo && priceInfo.qty > 0
                    ? priceInfo.amount / priceInfo.qty
                    : (priceInfo?.unitPrice || 0);
                const rev = qty * effectiveRate;
                const key = `${String(m.productId)}:${m.batchNumber}`;
                const cur = saleByBatchMap.get(key) || { soldQty: 0, soldRevenue: 0, posSoldQty: 0, onlineSoldQty: 0 };
                cur.soldQty += qty;
                cur.soldRevenue += rev;
                cur.onlineSoldQty += qty;
                saleByBatchMap.set(key, cur);
            }
        }
        const isPlantStaff = req.user.role === constants_1.ROLES.PLANT_STAFF;
        const isShopStaff = req.user.role === constants_1.ROLES.SHOP_STAFF;
        const enrichedRows = rows.map((r) => {
            const pDoc = r.productId;
            const shopRef = r.shopId?._id || r.shopId || null;
            const sellingPrice = pDoc && typeof pDoc === 'object'
                ? Number(((0, models_1.resolveProductPriceForShop)(pDoc, shopRef ? String(shopRef) : null) || r.expectedSellingPrice || 0).toFixed(2))
                : Number(r.expectedSellingPrice || 0);
            const outputQty = Number(r.outputQuantity || 0);
            const inputMilk = Number(r.inputMilkLitres || 0);
            const totalCost = Number((r.productionCost || 0).toFixed(2));
            const costPerUnit = r.costPerUnit > 0
                ? Number(r.costPerUnit.toFixed(2))
                : outputQty > 0
                    ? Number((totalCost / outputQty).toFixed(2))
                    : 0;
            const milkPerUnit = inputMilk > 0 && outputQty > 0 ? Number((inputMilk / outputQty).toFixed(2)) : 0;
            const bInfo = batchMap.get(String(r._id));
            const remainingQuantity = bInfo ? Number(bInfo.remainingQuantity.toFixed(2)) : outputQty;
            if (isPlantStaff) {
                const safeProd = pDoc && typeof pDoc === 'object'
                    ? { _id: pDoc._id, name: pDoc.name, sku: pDoc.sku, unit: pDoc.unit }
                    : pDoc;
                const { expectedSellingPrice: _esp, productionCost: _pc, costPerUnit: _cpu, milkCostPerLitre: _mcpl, milkCost: _mc, otherCost: _oc, inputMaterials: rawMats, ...safeRow } = r;
                const safeMats = Array.isArray(rawMats)
                    ? rawMats.map(({ cost: _c, ...rest }) => rest)
                    : [];
                return {
                    ...safeRow,
                    inputMaterials: safeMats,
                    productId: safeProd,
                    milkPerUnit,
                    remainingQuantity,
                };
            }
            const expectedProfitPerUnit = Number((sellingPrice - costPerUnit).toFixed(2));
            const expectedTotalProfit = Number(((sellingPrice - costPerUnit) * outputQty).toFixed(2));
            const expectedMarginPercent = sellingPrice > 0 ? Number((((sellingPrice - costPerUnit) / sellingPrice) * 100).toFixed(1)) : 0;
            const saleStats = pDoc && pDoc._id ? saleByBatchMap.get(`${String(pDoc._id)}:${r.batchNumber}`) : null;
            const soldQty = Number((saleStats?.soldQty || 0).toFixed(2));
            const soldRevenue = Number((saleStats?.soldRevenue || 0).toFixed(2));
            const posSoldQty = Number((saleStats?.posSoldQty || 0).toFixed(2));
            const onlineSoldQty = Number((saleStats?.onlineSoldQty || 0).toFixed(2));
            const soldCost = Number((soldQty * costPerUnit).toFixed(2));
            const actualProfit = Number((soldRevenue - soldCost).toFixed(2));
            if (isShopStaff) {
                const safeProd = pDoc && typeof pDoc === 'object'
                    ? { _id: pDoc._id, name: pDoc.name, sku: pDoc.sku, unit: pDoc.unit, defaultSellingPrice: pDoc.defaultSellingPrice, shopPrices: pDoc.shopPrices }
                    : pDoc;
                const { productionCost: _pc, costPerUnit: _cpu, milkCostPerLitre: _mcpl, milkCost: _mc, otherCost: _oc, inputMaterials: rawMats, ...safeRow } = r;
                const safeMats = Array.isArray(rawMats)
                    ? rawMats.map(({ cost: _c, ...rest }) => rest)
                    : [];
                return {
                    ...safeRow,
                    inputMaterials: safeMats,
                    productId: safeProd,
                    sellingPrice,
                    milkPerUnit,
                    remainingQuantity,
                    soldQty,
                    soldRevenue,
                };
            }
            return {
                ...r,
                sellingPrice,
                costPerUnit,
                milkPerUnit,
                expectedProfitPerUnit,
                expectedTotalProfit,
                expectedMarginPercent,
                remainingQuantity,
                soldQty,
                soldRevenue,
                posSoldQty,
                onlineSoldQty,
                soldCost,
                actualProfit,
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enrichedRows, 'Production records fetched', 200, {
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
        const loc = resolveMilkLocation(req);
        const data = req.body;
        const hasMaterials = Array.isArray(data.inputMaterials) && data.inputMaterials.some((m) => m.productId && m.quantity > 0);
        if ((data.inputMilkLitres || 0) <= 0 && !hasMaterials) {
            return next(new apiResponse_1.AppError('Production requires farmer milk (Input Milk Litres > 0) or raw materials', 400, 'MILK_REQUIRED'));
        }
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            const product = await models_1.Product.findOne({
                _id: data.productId,
                organizationId: req.scope.organizationId,
                isDeleted: false,
            }).session(session || null);
            if (!product)
                throw new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
            const prodDate = data.productionDate ? new Date(data.productionDate) : new Date();
            if (Number.isNaN(prodDate.getTime())) {
                throw new apiResponse_1.AppError('Invalid productionDate', 400, 'INVALID_DATE');
            }
            const expiryDate = data.expiryDate
                ? new Date(data.expiryDate)
                : new Date(prodDate.getTime() + (product.shelfLifeDays || 3) * 86400000);
            if (Number.isNaN(expiryDate.getTime())) {
                throw new apiResponse_1.AppError('Invalid expiryDate', 400, 'INVALID_DATE');
            }
            const cleanBatchInput = data.batchNumber ? String(data.batchNumber).trim() : '';
            const batchNumber = (cleanBatchInput || `${product.sku}-${prodDate.toISOString().slice(2, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`).toUpperCase();
            const dupBatch = await models_1.Production.findOne({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                plantId: loc.plantId,
                shopId: loc.shopId,
                batchNumber,
            }).session(session || null).lean();
            if (dupBatch) {
                throw new apiResponse_1.AppError(`Batch number "${batchNumber}" already exists at this location`, 409, 'DUPLICATE_BATCH');
            }
            const productionObjectId = new mongoose_1.default.Types.ObjectId();
            let usedMilkProductId = null;
            let resolvedMilkCostPerLitre = data.milkCostPerLitre !== undefined ? Number(data.milkCostPerLitre) : 0;
            if ((data.inputMilkLitres || 0) > 0) {
                const { milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, data.milkProductId, session);
                if (!milkProduct) {
                    throw new apiResponse_1.AppError('Loose Milk tank product not found in catalog', 404, 'MILK_PRODUCT_NOT_FOUND');
                }
                const tankStats = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, milkProduct._id, session, true);
                if (tankStats.availableMilkLitres <= 0) {
                    throw new apiResponse_1.AppError('No milk is currently available in the tank (0 L). Please record farmer milk procurement first.', 400, 'INSUFFICIENT_MILK_STOCK');
                }
                if (tankStats.availableMilkLitres < data.inputMilkLitres - 1e-6) {
                    throw new apiResponse_1.AppError(`Insufficient milk in tank! Available: ${tankStats.availableMilkLitres} L, Required: ${data.inputMilkLitres} L.`, 400, 'INSUFFICIENT_MILK_STOCK');
                }
                usedMilkProductId = milkProduct._id;
                const milkAllocs = await (0, inventoryService_1.deductStockFEFO)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productId: String(milkProduct._id),
                    batchNumber: 'MILK-TANK',
                    quantity: data.inputMilkLitres,
                    movementType: 'PRODUCTION_OUT',
                    referenceType: 'PRODUCTION',
                    referenceId: String(productionObjectId),
                    reason: `Farmer milk used for batch ${batchNumber} (${product.name})`,
                    createdBy: req.user.id,
                }, session);
                if (data.milkCostPerLitre === undefined) {
                    const allocQty = milkAllocs.reduce((s, a) => s + a.quantity, 0);
                    const allocCost = milkAllocs.reduce((s, a) => s + a.quantity * (a.costPrice || 0), 0);
                    if (allocQty > 0 && allocCost > 0) {
                        resolvedMilkCostPerLitre = Number((allocCost / allocQty).toFixed(2));
                    }
                    else {
                        resolvedMilkCostPerLitre = tankStats.avgMilkRatePerLitre || milkProduct.purchasePrice || 0;
                    }
                }
            }
            const milkCost = Number(((data.inputMilkLitres || 0) * resolvedMilkCostPerLitre).toFixed(2));
            const materialsCost = Number((data.inputMaterials || []).reduce((s, m) => s + Number(m.cost || 0), 0).toFixed(2));
            const otherCost = Number((data.otherCost || 0).toFixed(2));
            const computedBatchCost = Number((milkCost + otherCost + materialsCost).toFixed(2));
            const finalProductionCost = data.productionCost > 0
                ? Number(Number(data.productionCost).toFixed(2))
                : computedBatchCost;
            const costPerUnit = data.outputQuantity > 0
                ? Number((finalProductionCost / data.outputQuantity).toFixed(2))
                : product.purchasePrice;
            const expectedSellingPrice = loc.locationType === 'SHOP' && loc.shopId
                ? (0, models_1.resolveProductPriceForShop)(product, String(loc.shopId))
                : product.defaultSellingPrice;
            // Deduct any raw material inventory items specified with productId
            for (const mat of data.inputMaterials || []) {
                if (mat.productId && mat.quantity > 0) {
                    await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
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
            const fatPercent = data.fatPercent !== undefined && data.fatPercent !== null ? Number(Number(data.fatPercent).toFixed(2)) : null;
            const snfPercent = data.snfPercent !== undefined && data.snfPercent !== null ? Number(Number(data.snfPercent).toFixed(2)) : null;
            const clrReading = data.clrReading !== undefined && data.clrReading !== null ? Number(Number(data.clrReading).toFixed(2)) : null;
            const [production] = await models_1.Production.create([
                {
                    _id: productionObjectId,
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    batchNumber,
                    productId: product._id,
                    milkProductId: usedMilkProductId,
                    productionDate: prodDate,
                    expiryDate,
                    inputMilkLitres: data.inputMilkLitres || 0,
                    milkCostPerLitre: resolvedMilkCostPerLitre,
                    milkCost,
                    otherCost,
                    inputMaterials: data.inputMaterials || [],
                    outputQuantity: data.outputQuantity,
                    wastageQuantity: data.wastageQuantity || 0,
                    fatPercent,
                    snfPercent,
                    clrReading,
                    productionCost: finalProductionCost,
                    costPerUnit,
                    expectedSellingPrice,
                    status: 'COMPLETED',
                    notes: data.notes || '',
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            const [batch] = await models_1.ProductionBatch.create([
                {
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productionId: production._id,
                    productId: product._id,
                    batchNumber,
                    manufacturedDate: prodDate,
                    expiryDate,
                    initialQuantity: data.outputQuantity,
                    remainingQuantity: data.outputQuantity,
                    costPerUnit,
                    fatPercent,
                    snfPercent,
                    clrReading,
                    status: 'ACTIVE',
                },
            ], session ? { session } : undefined);
            await (0, inventoryService_1.addStock)({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                plantId: loc.plantId,
                shopId: loc.shopId,
                productId: String(product._id),
                batchNumber,
                manufacturedDate: prodDate,
                expiryDate,
                quantity: data.outputQuantity,
                costPrice: costPerUnit,
                movementType: 'PRODUCTION_IN',
                referenceType: 'PRODUCTION',
                referenceId: String(production._id),
                reason: `Production Batch ${batchNumber}`,
                createdBy: req.user.id,
            }, session);
            if (costPerUnit > 0) {
                await models_1.Product.updateOne({ _id: product._id, organizationId: req.scope.organizationId }, { $set: { purchasePrice: costPerUnit } }, session ? { session } : undefined);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: 'CREATE_PRODUCTION',
                entityType: 'Production',
                entityId: String(production._id),
                afterData: { locationType: loc.locationType, batchNumber, productId: product._id, inputMilkLitres: data.inputMilkLitres, outputQuantity: data.outputQuantity, fatPercent, snfPercent, clrReading },
            }, session);
            return { production, batch };
        });
        const isStaffCaller = req.user.role === constants_1.ROLES.PLANT_STAFF || req.user.role === constants_1.ROLES.SHOP_STAFF;
        if (isStaffCaller) {
            const pObj = result.production?.toObject ? result.production.toObject() : { ...result.production };
            const bObj = result.batch?.toObject ? result.batch.toObject() : { ...result.batch };
            const { expectedSellingPrice: _esp, productionCost: _pc, costPerUnit: _cpu, milkCostPerLitre: _mcpl, milkCost: _mc, otherCost: _oc, inputMaterials: rawMats, ...safeProd } = pObj;
            const { costPerUnit: _bcpu, ...safeBatch } = bObj;
            const safeMats = Array.isArray(rawMats) ? rawMats.map(({ cost: _c, ...rest }) => rest) : [];
            return (0, apiResponse_1.sendSuccess)(res, { production: { ...safeProd, inputMaterials: safeMats }, batch: safeBatch }, 'Production batch completed and stock added', 201);
        }
        return (0, apiResponse_1.sendSuccess)(res, result, 'Production batch completed and stock added', 201);
    }
    catch (err) {
        next(err);
    }
}
function buildScopedProductionFilter(req) {
    const filter = {
        _id: req.params.id,
        organizationId: req.scope.organizationId,
    };
    if (req.user.role === constants_1.ROLES.PLANT_ADMIN) {
        filter.plantId = req.scope.plantId;
        filter.shopId = null;
    }
    else if (req.user.role === constants_1.ROLES.SHOP_ADMIN) {
        filter.shopId = req.scope.shopId;
    }
    return filter;
}
async function updateProductionBatch(req, res, next) {
    try {
        const data = req.body;
        const filter = buildScopedProductionFilter(req);
        const updated = await (0, transaction_1.runInTransaction)(async (session) => {
            const prod = await models_1.Production.findOne(filter).session(session || null);
            if (!prod) {
                throw new apiResponse_1.AppError('Production batch not found', 404, 'PRODUCTION_NOT_FOUND');
            }
            const loc = {
                locationType: prod.locationType || (prod.shopId ? 'SHOP' : 'PLANT'),
                plantId: prod.plantId ? String(prod.plantId) : null,
                shopId: prod.shopId ? String(prod.shopId) : null,
            };
            const oldProductId = String(prod.productId);
            const oldBatchNumber = prod.batchNumber;
            const oldOutput = Number(prod.outputQuantity || 0);
            const oldMilkLitres = Number(prod.inputMilkLitres || 0);

            const nextProductId = data.productId ? String(data.productId) : oldProductId;
            const nextBatchNumber = data.batchNumber ? data.batchNumber.toUpperCase().trim() : oldBatchNumber;
            const nextOutput = data.outputQuantity !== undefined ? Number(data.outputQuantity) : oldOutput;
            const nextMilkLitres = data.inputMilkLitres !== undefined ? Number(data.inputMilkLitres) : oldMilkLitres;
            const nextWastage = data.wastageQuantity !== undefined ? Number(data.wastageQuantity) : Number(prod.wastageQuantity || 0);
            const nextOtherCost = data.otherCost !== undefined ? Number(Number(data.otherCost).toFixed(2)) : Number(prod.otherCost || 0);

            const nextProduct = await models_1.Product.findOne({
                _id: nextProductId,
                organizationId: req.scope.organizationId,
                isDeleted: false,
            }).session(session || null);
            if (!nextProduct) {
                throw new apiResponse_1.AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
            }
            if (nextMilkLitres <= 0 && (!Array.isArray(prod.inputMaterials) || prod.inputMaterials.length === 0)) {
                throw new apiResponse_1.AppError('Input milk litres must be greater than 0', 400, 'MILK_REQUIRED');
            }
            const nextExpiryDate = data.expiryDate ? new Date(data.expiryDate) : prod.expiryDate;
            if (!nextExpiryDate || Number.isNaN(nextExpiryDate.getTime())) {
                throw new apiResponse_1.AppError('Invalid expiryDate', 400, 'INVALID_DATE');
            }

            if (nextBatchNumber !== oldBatchNumber) {
                const dupBatch = await models_1.Production.findOne({
                    _id: { $ne: prod._id },
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    batchNumber: nextBatchNumber,
                }).session(session || null).lean();
                if (dupBatch) {
                    throw new apiResponse_1.AppError(`Batch number "${nextBatchNumber}" already exists at this location`, 409, 'DUPLICATE_BATCH');
                }
            }

            const existingBatch = await models_1.ProductionBatch.findOne({ productionId: prod._id }).session(session || null);
            const existingInv = await models_1.Inventory.findOne({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                plantId: loc.plantId,
                shopId: loc.shopId,
                productId: prod.productId,
                batchNumber: oldBatchNumber,
            }).session(session || null);

            const invOnHand = existingInv ? Number(existingInv.quantityOnHand || 0) : 0;
            const invReserved = existingInv ? Number(existingInv.quantityReserved || 0) : 0;
            const batchRemaining = existingBatch ? Number(existingBatch.remainingQuantity || 0) : invOnHand;
            const consumedQty = Math.max(0, Number((oldOutput - Math.min(invOnHand, batchRemaining)).toFixed(4)));

            const identityChanged = nextProductId !== oldProductId || nextBatchNumber !== oldBatchNumber;
            if (identityChanged && (consumedQty > 1e-4 || invReserved > 1e-4)) {
                throw new apiResponse_1.AppError(`Cannot change product or batch # for "${oldBatchNumber}" because some stock has already been sold, reserved, or transferred.`, 400, 'BATCH_IN_USE');
            }
            if (nextOutput < consumedQty + invReserved - 1e-4) {
                throw new apiResponse_1.AppError(`Output quantity cannot be less than already sold, reserved, or used quantity (${Number((consumedQty + invReserved).toFixed(2))} ${nextProduct.unit}).`, 400, 'OUTPUT_BELOW_CONSUMED');
            }

            // 1. Sync Farmer Milk Tank delta
            let usedMilkProductId = prod.milkProductId;
            let resolvedMilkRate = data.milkCostPerLitre !== undefined ? Number(data.milkCostPerLitre) : Number(prod.milkCostPerLitre || 0);
            const milkDelta = Number((nextMilkLitres - oldMilkLitres).toFixed(4));
            if (milkDelta !== 0 || (nextMilkLitres > 0 && !usedMilkProductId)) {
                const { milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, usedMilkProductId ? String(usedMilkProductId) : null, session);
                if (!milkProduct) {
                    throw new apiResponse_1.AppError('Loose Milk tank product not found in catalog', 404, 'MILK_PRODUCT_NOT_FOUND');
                }
                usedMilkProductId = milkProduct._id;
                if (milkDelta > 0) {
                    const tankStats = await getLocationAvailableMilkLitres(req.scope.organizationId, loc, milkProduct._id, session, true);
                    if (tankStats.availableMilkLitres < milkDelta - 1e-6) {
                        throw new apiResponse_1.AppError(`Insufficient milk in tank! Available: ${tankStats.availableMilkLitres} L, Additional required: ${milkDelta} L.`, 400, 'INSUFFICIENT_MILK_STOCK');
                    }
                    const milkAllocs = await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(milkProduct._id),
                        batchNumber: 'MILK-TANK',
                        quantity: milkDelta,
                        movementType: 'PRODUCTION_OUT',
                        referenceType: 'PRODUCTION_EDIT',
                        referenceId: String(prod._id),
                        reason: `Edited production batch ${nextBatchNumber} (+${milkDelta}L milk)`,
                        createdBy: req.user.id,
                    }, session);
                    if (data.milkCostPerLitre === undefined && resolvedMilkRate <= 0) {
                        const allocQty = milkAllocs.reduce((s, a) => s + a.quantity, 0);
                        const allocCost = milkAllocs.reduce((s, a) => s + a.quantity * (a.costPrice || 0), 0);
                        if (allocQty > 0 && allocCost > 0) {
                            resolvedMilkRate = Number((allocCost / allocQty).toFixed(2));
                        }
                        else {
                            resolvedMilkRate = tankStats.avgMilkRatePerLitre || milkProduct.purchasePrice || 0;
                        }
                    }
                }
                else if (milkDelta < 0) {
                    await (0, inventoryService_1.addStock)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(milkProduct._id),
                        batchNumber: 'MILK-TANK',
                        quantity: Math.abs(milkDelta),
                        costPrice: resolvedMilkRate,
                        movementType: 'ADJUSTMENT',
                        referenceType: 'PRODUCTION_EDIT',
                        referenceId: String(prod._id),
                        reason: `Edited production batch ${nextBatchNumber} (${milkDelta}L milk returned to tank)`,
                        createdBy: req.user.id,
                    }, session);
                }
            }

            const milkCost = Number((nextMilkLitres * resolvedMilkRate).toFixed(2));
            const materialsCost = Number((prod.inputMaterials || []).reduce((s, m) => s + Number(m.cost || 0), 0).toFixed(2));
            const computedBatchCost = Number((milkCost + nextOtherCost + materialsCost).toFixed(2));
            const finalProductionCost = data.productionCost !== undefined && data.productionCost > 0
                ? Number(Number(data.productionCost).toFixed(2))
                : computedBatchCost;
            const costPerUnit = nextOutput > 0 ? Number((finalProductionCost / nextOutput).toFixed(2)) : nextProduct.purchasePrice;
            const expectedSellingPrice = loc.locationType === 'SHOP' && loc.shopId
                ? (0, models_1.resolveProductPriceForShop)(nextProduct, String(loc.shopId))
                : nextProduct.defaultSellingPrice;

            const fatPercent = data.fatPercent !== undefined
                ? (data.fatPercent !== null ? Number(Number(data.fatPercent).toFixed(2)) : null)
                : (prod.fatPercent ?? null);
            const snfPercent = data.snfPercent !== undefined
                ? (data.snfPercent !== null ? Number(Number(data.snfPercent).toFixed(2)) : null)
                : (prod.snfPercent ?? null);
            const clrReading = data.clrReading !== undefined
                ? (data.clrReading !== null ? Number(Number(data.clrReading).toFixed(2)) : null)
                : (prod.clrReading ?? null);

            // 2. Sync Finished Stock Inventory & ProductionBatch
            const nextBatchRemaining = Math.max(0, Number((nextOutput - consumedQty).toFixed(4)));
            if (identityChanged) {
                if (oldOutput > 0 && invOnHand - invReserved >= oldOutput - 1e-6) {
                    await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: oldProductId,
                        batchNumber: oldBatchNumber,
                        quantity: oldOutput,
                        movementType: 'ADJUSTMENT',
                        referenceType: 'PRODUCTION_EDIT',
                        referenceId: String(prod._id),
                        reason: `Reassigned production batch ${oldBatchNumber} -> ${nextBatchNumber}`,
                        createdBy: req.user.id,
                    }, session);
                }
                await (0, inventoryService_1.addStock)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productId: String(nextProduct._id),
                    batchNumber: nextBatchNumber,
                    manufacturedDate: prod.productionDate,
                    expiryDate: nextExpiryDate,
                    quantity: nextOutput,
                    costPrice: costPerUnit,
                    movementType: 'PRODUCTION_IN',
                    referenceType: 'PRODUCTION_EDIT',
                    referenceId: String(prod._id),
                    reason: `Updated production batch ${nextBatchNumber}`,
                    createdBy: req.user.id,
                }, session);
            }
            else {
                const outputDelta = Number((nextOutput - oldOutput).toFixed(4));
                if (outputDelta > 0) {
                    await (0, inventoryService_1.addStock)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(nextProduct._id),
                        batchNumber: nextBatchNumber,
                        manufacturedDate: prod.productionDate,
                        expiryDate: nextExpiryDate,
                        quantity: outputDelta,
                        costPrice: costPerUnit,
                        movementType: 'PRODUCTION_IN',
                        referenceType: 'PRODUCTION_EDIT',
                        referenceId: String(prod._id),
                        reason: `Edited production batch ${nextBatchNumber} (+${outputDelta} output)`,
                        createdBy: req.user.id,
                    }, session);
                }
                else if (outputDelta < 0) {
                    await (0, inventoryService_1.deductStockFEFO)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(nextProduct._id),
                        batchNumber: nextBatchNumber,
                        quantity: Math.abs(outputDelta),
                        movementType: 'ADJUSTMENT',
                        referenceType: 'PRODUCTION_EDIT',
                        referenceId: String(prod._id),
                        reason: `Edited production batch ${nextBatchNumber} (${outputDelta} output)`,
                        createdBy: req.user.id,
                    }, session);
                }
                if (existingInv) {
                    await models_1.Inventory.updateOne(
                        { _id: existingInv._id },
                        { $set: { costPrice: costPerUnit, expiryDate: nextExpiryDate } },
                        session ? { session } : undefined
                    );
                }
            }

            if (existingBatch) {
                await models_1.ProductionBatch.updateOne(
                    { _id: existingBatch._id },
                    {
                        $set: {
                            productId: nextProduct._id,
                            batchNumber: nextBatchNumber,
                            expiryDate: nextExpiryDate,
                            initialQuantity: nextOutput,
                            remainingQuantity: nextBatchRemaining,
                            costPerUnit,
                            fatPercent,
                            snfPercent,
                            clrReading,
                            status: nextBatchRemaining > 0 ? 'ACTIVE' : 'DEPLETED',
                        },
                    },
                    session ? { session } : undefined
                );
            }

            if (costPerUnit > 0) {
                await models_1.Product.updateOne(
                    { _id: nextProduct._id, organizationId: req.scope.organizationId },
                    { $set: { purchasePrice: costPerUnit } },
                    session ? { session } : undefined
                );
            }

            const beforeData = {
                productId: prod.productId,
                batchNumber: prod.batchNumber,
                inputMilkLitres: prod.inputMilkLitres,
                milkCostPerLitre: prod.milkCostPerLitre,
                otherCost: prod.otherCost,
                outputQuantity: prod.outputQuantity,
                wastageQuantity: prod.wastageQuantity,
                fatPercent: prod.fatPercent,
                snfPercent: prod.snfPercent,
                clrReading: prod.clrReading,
                productionCost: prod.productionCost,
                expiryDate: prod.expiryDate,
            };

            prod.productId = nextProduct._id;
            prod.milkProductId = usedMilkProductId;
            prod.batchNumber = nextBatchNumber;
            prod.expiryDate = nextExpiryDate;
            prod.inputMilkLitres = nextMilkLitres;
            prod.milkCostPerLitre = resolvedMilkRate;
            prod.milkCost = milkCost;
            prod.otherCost = nextOtherCost;
            prod.outputQuantity = nextOutput;
            prod.wastageQuantity = nextWastage;
            prod.fatPercent = fatPercent;
            prod.snfPercent = snfPercent;
            prod.clrReading = clrReading;
            prod.productionCost = finalProductionCost;
            prod.costPerUnit = costPerUnit;
            prod.expectedSellingPrice = expectedSellingPrice;
            if (data.notes !== undefined) {
                prod.notes = data.notes;
            }
            await prod.save(session ? { session } : undefined);

            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: 'UPDATE_PRODUCTION',
                entityType: 'Production',
                entityId: String(prod._id),
                beforeData,
                afterData: {
                    productId: prod.productId,
                    batchNumber: prod.batchNumber,
                    inputMilkLitres: prod.inputMilkLitres,
                    outputQuantity: prod.outputQuantity,
                    fatPercent: prod.fatPercent,
                    snfPercent: prod.snfPercent,
                    clrReading: prod.clrReading,
                    productionCost: prod.productionCost,
                },
            }, session);

            return prod;
        });
        return (0, apiResponse_1.sendSuccess)(res, updated, 'Production batch updated & stock synced');
    }
    catch (err) {
        next(err);
    }
}
async function deleteProductionBatch(req, res, next) {
    try {
        const filter = buildScopedProductionFilter(req);
        await (0, transaction_1.runInTransaction)(async (session) => {
            const prod = await models_1.Production.findOne(filter).session(session || null);
            if (!prod) {
                throw new apiResponse_1.AppError('Production batch not found', 404, 'PRODUCTION_NOT_FOUND');
            }
            const loc = {
                locationType: prod.locationType || (prod.shopId ? 'SHOP' : 'PLANT'),
                plantId: prod.plantId ? String(prod.plantId) : null,
                shopId: prod.shopId ? String(prod.shopId) : null,
            };
            const product = await models_1.Product.findById(prod.productId).session(session || null).select('name unit').lean();
            const existingBatch = await models_1.ProductionBatch.findOne({ productionId: prod._id }).session(session || null);
            const existingInv = await models_1.Inventory.findOne({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                plantId: loc.plantId,
                shopId: loc.shopId,
                productId: prod.productId,
                batchNumber: prod.batchNumber,
            }).session(session || null);

            const producedQty = Number(prod.outputQuantity || 0);
            const invAvail = existingInv ? Math.max(0, Number((existingInv.quantityOnHand - existingInv.quantityReserved).toFixed(4))) : 0;
            const batchRem = existingBatch ? Number(existingBatch.remainingQuantity || 0) : invAvail;
            const safeRem = Math.min(invAvail, batchRem);
            if (safeRem < producedQty - 1e-4) {
                const usedQty = Number(Math.max(0, producedQty - safeRem).toFixed(2));
                throw new apiResponse_1.AppError(`Cannot delete batch "${prod.batchNumber}" because ${usedQty} ${product?.unit || 'units'} from this batch has already been sold, reserved, or transferred.`, 400, 'BATCH_IN_USE');
            }

            if (producedQty > 0 && existingInv) {
                await (0, inventoryService_1.deductStockFEFO)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    productId: String(prod.productId),
                    batchNumber: prod.batchNumber,
                    quantity: producedQty,
                    movementType: 'ADJUSTMENT',
                    referenceType: 'PRODUCTION_DELETE',
                    referenceId: String(prod._id),
                    reason: `Deleted production batch ${prod.batchNumber}`,
                    createdBy: req.user.id,
                }, session);
            }
            if (existingBatch) {
                await models_1.ProductionBatch.deleteOne({ _id: existingBatch._id }, session ? { session } : undefined);
            }

            if ((prod.inputMilkLitres || 0) > 0) {
                const { milkProduct } = await resolveLocationDocAndMilkProduct(req.scope.organizationId, loc, prod.milkProductId ? String(prod.milkProductId) : null, session);
                if (milkProduct) {
                    await (0, inventoryService_1.addStock)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(milkProduct._id),
                        batchNumber: 'MILK-TANK',
                        quantity: prod.inputMilkLitres,
                        costPrice: prod.milkCostPerLitre || 0,
                        movementType: 'ADJUSTMENT',
                        referenceType: 'PRODUCTION_DELETE',
                        referenceId: String(prod._id),
                        reason: `Restored farmer milk from deleted batch ${prod.batchNumber}`,
                        createdBy: req.user.id,
                    }, session);
                }
            }

            for (const mat of prod.inputMaterials || []) {
                if (mat.productId && mat.quantity > 0) {
                    await (0, inventoryService_1.addStock)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        productId: String(mat.productId),
                        quantity: mat.quantity,
                        costPrice: mat.quantity > 0 ? Number(((mat.cost || 0) / mat.quantity).toFixed(2)) : 0,
                        movementType: 'ADJUSTMENT',
                        referenceType: 'PRODUCTION_DELETE',
                        referenceId: String(prod._id),
                        reason: `Restored material from deleted batch ${prod.batchNumber}`,
                        createdBy: req.user.id,
                    }, session);
                }
            }

            await models_1.Production.deleteOne({ _id: prod._id }, session ? { session } : undefined);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: 'DELETE_PRODUCTION',
                entityType: 'Production',
                entityId: String(prod._id),
                beforeData: {
                    batchNumber: prod.batchNumber,
                    productId: prod.productId,
                    inputMilkLitres: prod.inputMilkLitres,
                    outputQuantity: prod.outputQuantity,
                    productionCost: prod.productionCost,
                },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Production batch deleted, finished stock reversed, and farmer milk restored to tank');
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
            if (locationType === 'SHOP') {
                const shopDoc = await models_1.Shop.findOne({ _id: shopId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
                if (!shopDoc)
                    return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
            }
            else {
                const plantDoc = await models_1.Plant.findOne({ _id: plantId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
                if (!plantDoc)
                    return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
            }
        }
        const supScopeFilter = {
            _id: data.supplierId,
            organizationId: req.scope.organizationId,
            isDeleted: { $ne: true },
            ...(locationType === 'SHOP' ? { shopId } : { plantId, shopId: null }),
        };
        const supplier = await models_1.Supplier.findOne(supScopeFilter).lean();
        if (!supplier)
            return next(new apiResponse_1.AppError('Supplier not found for this location', 404, 'SUPPLIER_NOT_FOUND'));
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
            const unpaidPurchaseDelta = Number((totalAmount - paidAmount).toFixed(2));
            if (unpaidPurchaseDelta > 0) {
                await models_1.Supplier.updateOne({ _id: supplier._id }, { $inc: { currentPayable: unpaidPurchaseDelta } }, session ? { session } : undefined);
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
