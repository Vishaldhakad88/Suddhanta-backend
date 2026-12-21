"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSuperAdminDashboard = getSuperAdminDashboard;
exports.getShopDashboard = getShopDashboard;
exports.getComprehensiveReport = getComprehensiveReport;
exports.exportReportFile = exportReportFile;
exports.getProductProfitabilityReport = getProductProfitabilityReport;
const exceljs_1 = __importDefault(require("exceljs"));
const mongoose_1 = __importDefault(require("mongoose"));
const pdfkit_1 = __importDefault(require("pdfkit"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
function getDateRange(query) {
    const todayIstStr = toIstDateKey(new Date());
    const endStr = query.endDate ? String(query.endDate).slice(0, 10) : todayIstStr;
    const end = new Date(`${endStr}T23:59:59.999+05:30`);
    if (Number.isNaN(end.getTime())) {
        throw new apiResponse_1.AppError('Invalid endDate', 400, 'INVALID_DATE_RANGE');
    }
    const defaultStartStr = toIstDateKey(new Date(end.getTime() - 29 * 86400000));
    const startStr = query.startDate ? String(query.startDate).slice(0, 10) : defaultStartStr;
    const start = new Date(`${startStr}T00:00:00.000+05:30`);
    if (Number.isNaN(start.getTime())) {
        throw new apiResponse_1.AppError('Invalid startDate', 400, 'INVALID_DATE_RANGE');
    }
    return { start, end };
}
function toIstDateKey(date) {
    return new Date(date.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
}
async function getSuperAdminDashboard(req, res, next) {
    try {
        const orgId = new mongoose_1.default.Types.ObjectId(req.scope.organizationId);
        const nowIstOffset = 5.5 * 3600000;
        const istTodayStr = toIstDateKey(new Date());
        const todayStart = new Date(`${istTodayStr}T00:00:00.000+05:30`);
        const last14Start = new Date(todayStart.getTime() - 13 * 86400000);
        const paidOrCompletedOrderMatch = {
            organizationId: orgId,
            orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
            $or: [
                { paymentStatus: { $in: [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED] } },
                { orderStatus: { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] } },
            ],
        };
        const [totalPlants, totalShops, totalStaff, totalCustomers, todayCounterAgg, todayOnlineAgg, galaAccounts, customersWithBalance, expensesAgg, purchasesAgg, productionAgg, stockAgg, dailyCounterTrend, dailyOnlineTrend, shopSalesAgg, topProductsAgg, expenseCatAgg, unassignedOrdersCount, milkAllAgg, milkTodayAgg, freshMilkProducts] = await Promise.all([
            models_1.Plant.countDocuments({ organizationId: orgId, isDeleted: false }),
            models_1.Shop.countDocuments({ organizationId: orgId, isDeleted: false }),
            models_1.User.countDocuments({
                organizationId: orgId,
                isDeleted: false,
                role: { $in: [constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF, constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY] },
            }),
            models_1.Customer.countDocuments({ organizationId: orgId }),
            models_1.Sale.aggregate([
                { $match: { organizationId: orgId, status: 'COMPLETED', createdAt: { $gte: todayStart } } },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.Order.aggregate([
                {
                    $match: {
                        ...paidOrCompletedOrderMatch,
                        createdAt: { $gte: todayStart },
                    },
                },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.GalaAccount.find({ organizationId: orgId }).lean(),
            models_1.Customer.aggregate([
                { $match: { organizationId: orgId } },
                { $project: { allAccounts: { $concatArrays: [{ $ifNull: ['$shopAccounts', []] }, { $ifNull: ['$plantAccounts', []] }] } } },
                { $unwind: { path: '$allAccounts', preserveNullAndEmptyArrays: false } },
                { $group: { _id: null, totalOutstanding: { $sum: { $cond: [{ $gt: ['$allAccounts.currentOutstanding', 0] }, '$allAccounts.currentOutstanding', 0] } } } },
            ]),
            models_1.Expense.aggregate([
                { $match: { organizationId: orgId, status: 'RECORDED' } },
                { $group: { _id: null, total: { $sum: '$amount' } } },
            ]),
            models_1.Purchase.aggregate([
                { $match: { organizationId: orgId, status: 'RECEIVED' } },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.Production.aggregate([
                { $match: { organizationId: orgId, status: 'COMPLETED' } },
                { $group: { _id: null, total: { $sum: '$outputQuantity' } } },
            ]),
            models_1.Inventory.aggregate([
                { $match: { organizationId: orgId } },
                { $group: { _id: null, totalQty: { $sum: { $subtract: ['$quantityOnHand', '$quantityReserved'] } } } },
            ]),
            models_1.Sale.aggregate([
                { $match: { organizationId: orgId, status: 'COMPLETED', createdAt: { $gte: last14Start } } },
                {
                    $group: {
                        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } },
                        amount: { $sum: '$totalAmount' },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            models_1.Order.aggregate([
                {
                    $match: {
                        ...paidOrCompletedOrderMatch,
                        createdAt: { $gte: last14Start },
                    },
                },
                {
                    $group: {
                        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } },
                        amount: { $sum: '$totalAmount' },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            models_1.Sale.aggregate([
                { $match: { organizationId: orgId, status: 'COMPLETED' } },
                { $group: { _id: { shopId: '$shopId', plantId: '$plantId' }, counterSales: { $sum: '$totalAmount' } } },
                { $lookup: { from: 'shops', localField: '_id.shopId', foreignField: '_id', as: 'shop' } },
                { $unwind: { path: '$shop', preserveNullAndEmptyArrays: true } },
                { $lookup: { from: 'plants', localField: '_id.plantId', foreignField: '_id', as: 'plant' } },
                { $unwind: { path: '$plant', preserveNullAndEmptyArrays: true } },
                { $project: { shopName: { $ifNull: ['$shop.name', { $ifNull: ['$plant.name', 'Unknown Location'] }] }, counterSales: 1 } },
            ]),
            models_1.SaleItem.aggregate([
                { $match: { organizationId: orgId } },
                { $lookup: { from: 'sales', localField: 'saleId', foreignField: '_id', as: 'sale' } },
                { $unwind: '$sale' },
                { $match: { 'sale.status': 'COMPLETED' } },
                { $group: { _id: '$productName', revenue: { $sum: '$totalAmount' }, qty: { $sum: '$quantity' } } },
                { $sort: { revenue: -1 } },
                { $limit: 8 },
            ]),
            models_1.Expense.aggregate([
                { $match: { organizationId: orgId, status: 'RECORDED' } },
                { $group: { _id: '$category', total: { $sum: '$amount' } } },
            ]),
            models_1.Order.countDocuments({
                organizationId: orgId,
                assignedShopId: null,
                assignedPlantId: null,
                orderStatus: { $in: [constants_1.ORDER_STATUS.PLACED, constants_1.ORDER_STATUS.REJECTED] },
            }),
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: orgId, qualityStatus: 'ACCEPTED' } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
            ]),
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: orgId, qualityStatus: 'ACCEPTED', collectionDate: { $gte: todayStart } } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
            ]),
            models_1.Product.find({ organizationId: orgId, isDeleted: false, sectionTag: 'FRESH_MILK' }).select('_id').lean(),
        ]);
        const freshMilkIds = freshMilkProducts.map((p) => p._id);
        const milkTankAgg = freshMilkIds.length
            ? await models_1.Inventory.aggregate([
                { $match: { organizationId: orgId, productId: { $in: freshMilkIds } } },
                { $group: { _id: null, available: { $sum: { $subtract: ['$quantityOnHand', '$quantityReserved'] } } } },
            ])
            : [];
        const allMilkLitres = milkAllAgg[0]?.totalLitres || 0;
        const todayMilkLitres = milkTodayAgg[0]?.totalLitres || 0;
        const avgMilkFat = allMilkLitres > 0 ? Number(((milkAllAgg[0]?.fatWeight || 0) / allMilkLitres).toFixed(2)) : 0;
        const todayAvgFat = todayMilkLitres > 0 ? Number(((milkTodayAgg[0]?.fatWeight || 0) / todayMilkLitres).toFixed(2)) : 0;
        const cashCollection = galaAccounts
            .filter((g) => g.accountType === constants_1.GALA_TYPES.CASH_GALA)
            .reduce((s, g) => s + g.currentBalance, 0);
        const onlineCollection = galaAccounts
            .filter((g) => g.accountType === constants_1.GALA_TYPES.ONLINE_GALA)
            .reduce((s, g) => s + g.currentBalance, 0);
        const todayCounterSales = todayCounterAgg[0]?.total || 0;
        const todayOnlineSales = todayOnlineAgg[0]?.total || 0;
        // Merge 14-day sales chart
        const dateMap = new Map();
        for (let i = 13; i >= 0; i--) {
            const d = toIstDateKey(new Date(Date.now() - i * 86400000));
            dateMap.set(d, { date: d, counterSales: 0, onlineSales: 0, total: 0 });
        }
        for (const row of dailyCounterTrend) {
            const entry = dateMap.get(row._id);
            if (entry) {
                entry.counterSales = row.amount;
                entry.total += row.amount;
            }
        }
        for (const row of dailyOnlineTrend) {
            const entry = dateMap.get(row._id);
            if (entry) {
                entry.onlineSales = row.amount;
                entry.total += row.amount;
            }
        }
        return (0, apiResponse_1.sendSuccess)(res, {
            kpis: {
                totalPlants,
                totalShops,
                totalStaff,
                totalCustomers,
                todaysTotalSales: Number((todayCounterSales + todayOnlineSales).toFixed(2)),
                counterSales: todayCounterSales,
                onlineSales: todayOnlineSales,
                cashCollection: Number(cashCollection.toFixed(2)),
                onlineCollection: Number(onlineCollection.toFixed(2)),
                outstandingCustomerBalance: customersWithBalance[0]?.totalOutstanding || 0,
                totalExpenses: expensesAgg[0]?.total || 0,
                totalPurchase: purchasesAgg[0]?.total || 0,
                totalProduction: productionAgg[0]?.total || 0,
                availableStock: Math.max(0, Number((stockAgg[0]?.totalQty || 0).toFixed(2))),
                rawMilkStock: Number(Math.max(0, milkTankAgg[0]?.available || 0).toFixed(2)),
                todayMilkCollection: Number(todayMilkLitres.toFixed(2)),
                avgMilkFat,
                todayAvgFat,
                unassignedOrdersCount,
            },
            charts: {
                dailySales: Array.from(dateMap.values()),
                shopWiseSales: shopSalesAgg,
                productWiseSales: topProductsAgg.map((p) => ({ name: p._id, revenue: p.revenue, qty: p.qty })),
                expenseAnalysis: expenseCatAgg.map((e) => ({ category: e._id, total: e.total })),
                collectionSplit: [
                    { name: 'Cash Gala', value: Number(cashCollection.toFixed(2)) },
                    { name: 'Online Gala', value: Number(onlineCollection.toFixed(2)) },
                ],
            },
        });
    }
    catch (err) {
        next(err);
    }
}
async function getShopDashboard(req, res, next) {
    try {
        const shopIdStr = req.user.role === constants_1.ROLES.SUPER_ADMIN ? req.query.shopId : req.scope.shopId;
        if (!shopIdStr)
            return next(new apiResponse_1.AppError('shopId required', 400, 'SHOP_REQUIRED'));
        if (!mongoose_1.default.Types.ObjectId.isValid(String(shopIdStr)))
            return next(new apiResponse_1.AppError('Invalid shopId', 400, 'INVALID_ID'));
        const shopId = new mongoose_1.default.Types.ObjectId(shopIdStr);
        const orgId = new mongoose_1.default.Types.ObjectId(req.scope.organizationId);
        const todayStart = new Date(`${toIstDateKey(new Date())}T00:00:00.000+05:30`);
        const [todayCounterAgg, todayOnlineAgg, galas, stockAgg, totalOrders, pendingOrders, openOrdersCount, completedOrders, expensesAgg, outstandingAgg, todayExpensesAgg, shopMilkTodayAgg, shopMilkAllAgg, freshMilkProducts, farmerDuesAgg, todayCounterItems, todayOnlineItems,] = await Promise.all([
            models_1.Sale.aggregate([
                { $match: { organizationId: orgId, shopId, status: 'COMPLETED', createdAt: { $gte: todayStart } } },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } },
            ]),
            models_1.Order.aggregate([
                {
                    $match: {
                        organizationId: orgId,
                        assignedShopId: shopId,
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
            models_1.GalaAccount.find({ organizationId: orgId, locationType: 'SHOP', shopId }).lean(),
            models_1.Inventory.aggregate([
                { $match: { organizationId: orgId, locationType: 'SHOP', shopId } },
                {
                    $group: {
                        _id: null,
                        totalQty: { $sum: { $subtract: ['$quantityOnHand', '$quantityReserved'] } },
                    },
                },
            ]),
            models_1.Order.countDocuments({ organizationId: orgId, assignedShopId: shopId }),
            models_1.Order.countDocuments({
                organizationId: orgId,
                assignedShopId: shopId,
                orderStatus: { $in: [constants_1.ORDER_STATUS.ASSIGNED, constants_1.ORDER_STATUS.ACCEPTED, constants_1.ORDER_STATUS.PREPARING, constants_1.ORDER_STATUS.READY_FOR_PICKUP, constants_1.ORDER_STATUS.OUT_FOR_DELIVERY] },
            }),
            models_1.Order.countDocuments({
                organizationId: orgId,
                assignedShopId: null,
                assignedPlantId: null,
                orderStatus: { $in: [constants_1.ORDER_STATUS.PLACED, constants_1.ORDER_STATUS.REJECTED] },
            }),
            models_1.Order.countDocuments({
                organizationId: orgId,
                assignedShopId: shopId,
                orderStatus: { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] },
            }),
            models_1.Expense.aggregate([
                { $match: { organizationId: orgId, locationType: 'SHOP', shopId, status: 'RECORDED' } },
                { $group: { _id: null, total: { $sum: '$amount' } } },
            ]),
            models_1.Customer.aggregate([
                { $match: { organizationId: orgId } },
                { $unwind: '$shopAccounts' },
                { $match: { 'shopAccounts.shopId': shopId } },
                { $group: { _id: null, total: { $sum: { $cond: [{ $gt: ['$shopAccounts.currentOutstanding', 0] }, '$shopAccounts.currentOutstanding', 0] } } } },
            ]),
            models_1.Expense.aggregate([
                { $match: { organizationId: orgId, locationType: 'SHOP', shopId, status: 'RECORDED', expenseDate: { $gte: todayStart } } },
                { $group: { _id: null, total: { $sum: '$amount' } } },
            ]),
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: orgId, shopId, qualityStatus: 'ACCEPTED', collectionDate: { $gte: todayStart } } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
            ]),
            models_1.MilkCollection.aggregate([
                { $match: { organizationId: orgId, shopId, qualityStatus: 'ACCEPTED' } },
                { $group: { _id: null, totalLitres: { $sum: '$quantityLitres' }, fatWeight: { $sum: { $multiply: ['$fatPercent', '$quantityLitres'] } } } },
            ]),
            models_1.Product.find({ organizationId: orgId, isDeleted: false, sectionTag: 'FRESH_MILK' }).select('_id').lean(),
            models_1.Supplier.aggregate([
                { $match: { organizationId: orgId, shopId, supplierType: 'FARMER' } },
                { $group: { _id: null, totalDue: { $sum: '$currentPayable' } } },
            ]),
            models_1.SaleItem.aggregate([
                { $match: { organizationId: orgId, shopId, createdAt: { $gte: todayStart } } },
                { $lookup: { from: 'sales', localField: 'saleId', foreignField: '_id', as: 'sale' } },
                { $unwind: '$sale' },
                { $match: { 'sale.status': 'COMPLETED' } },
                { $project: { productId: 1, batchNumber: 1, quantity: 1, totalAmount: 1 } },
            ]),
            models_1.OrderItem.aggregate([
                { $match: { organizationId: orgId, createdAt: { $gte: todayStart } } },
                { $lookup: { from: 'orders', localField: 'orderId', foreignField: '_id', as: 'order' } },
                { $unwind: '$order' },
                {
                    $match: {
                        'order.assignedShopId': shopId,
                        'order.orderStatus': { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
                        $or: [
                            { 'order.paymentStatus': { $in: [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED] } },
                            { 'order.orderStatus': { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] } },
                        ],
                    },
                },
                { $project: { productId: 1, quantity: 1, totalAmount: 1 } },
            ]),
        ]);
        const freshMilkIds = freshMilkProducts.map((p) => p._id);
        const shopMilkTankAgg = freshMilkIds.length
            ? await models_1.Inventory.aggregate([
                { $match: { organizationId: orgId, locationType: 'SHOP', shopId, productId: { $in: freshMilkIds } } },
                { $group: { _id: null, available: { $sum: { $subtract: ['$quantityOnHand', '$quantityReserved'] } } } },
            ])
            : [];
        const counterSales = todayCounterAgg[0]?.total || 0;
        const onlineSales = todayOnlineAgg[0]?.total || 0;
        const cashCollection = galas.find((g) => g.accountType === constants_1.GALA_TYPES.CASH_GALA)?.currentBalance || 0;
        const onlineCollection = galas.find((g) => g.accountType === constants_1.GALA_TYPES.ONLINE_GALA)?.currentBalance || 0;
        const todayExp = todayExpensesAgg[0]?.total || 0;
        const todayMilkLitres = shopMilkTodayAgg[0]?.totalLitres || 0;
        const allShopMilkLitres = shopMilkAllAgg[0]?.totalLitres || 0;
        const avgMilkFat = allShopMilkLitres > 0 ? Number(((shopMilkAllAgg[0]?.fatWeight || 0) / allShopMilkLitres).toFixed(2)) : 0;
        const todayAvgFat = todayMilkLitres > 0 ? Number(((shopMilkTodayAgg[0]?.fatWeight || 0) / todayMilkLitres).toFixed(2)) : 0;
        // Gross Profit = Today's Sold Product Revenue - Sold Product Cost (Making/Batch/Purchase Cost)
        const soldItemsAll = [...todayCounterItems, ...todayOnlineItems];
        let dailyGrossRevenue = 0;
        let dailyGrossCost = 0;
        if (soldItemsAll.length > 0) {
            const soldProductIds = [...new Set(soldItemsAll.map((i) => String(i.productId)))].map((id) => new mongoose_1.default.Types.ObjectId(id));
            const soldBatchNumbers = [...new Set(soldItemsAll.map((i) => i.batchNumber).filter(Boolean))];
            const [prodDocs, prodBatches, shopInvs, latestProds] = await Promise.all([
                models_1.Product.find({ _id: { $in: soldProductIds } }).select('_id purchasePrice').lean(),
                soldBatchNumbers.length
                    ? models_1.ProductionBatch.find({
                        organizationId: orgId,
                        productId: { $in: soldProductIds },
                        batchNumber: { $in: soldBatchNumbers },
                    }).select('productId batchNumber costPerUnit').lean()
                    : [],
                models_1.Inventory.find({
                    organizationId: orgId,
                    locationType: 'SHOP',
                    shopId,
                    productId: { $in: soldProductIds },
                }).select('productId batchNumber costPrice').lean(),
                models_1.Production.aggregate([
                    { $match: { organizationId: orgId, productId: { $in: soldProductIds }, status: 'COMPLETED', costPerUnit: { $gt: 0 } } },
                    { $sort: { productionDate: -1, createdAt: -1 } },
                    { $group: { _id: '$productId', costPerUnit: { $first: '$costPerUnit' } } },
                ]),
            ]);
            const prodCostMap = new Map(prodDocs.map((p) => [String(p._id), Number(p.purchasePrice || 0)]));
            const batchCostMap = new Map(prodBatches.map((b) => [`${String(b.productId)}:${b.batchNumber}`, Number(b.costPerUnit || 0)]));
            const invCostMap = new Map(shopInvs.map((inv) => [`${String(inv.productId)}:${inv.batchNumber}`, Number(inv.costPrice || 0)]));
            const latestProdCostMap = new Map(latestProds.map((p) => [String(p._id), Number(p.costPerUnit || 0)]));
            for (const item of soldItemsAll) {
                const pid = String(item.productId);
                const key = item.batchNumber ? `${pid}:${item.batchNumber}` : '';
                const unitCost = (key && batchCostMap.get(key)) ||
                    (key && invCostMap.get(key)) ||
                    latestProdCostMap.get(pid) ||
                    prodCostMap.get(pid) ||
                    0;
                dailyGrossRevenue += Number(item.totalAmount || 0);
                dailyGrossCost += Number(item.quantity || 0) * unitCost;
            }
        }
        const dailyGrossProfit = Number((dailyGrossRevenue - dailyGrossCost).toFixed(2));
        return (0, apiResponse_1.sendSuccess)(res, {
            todaysTotalSales: Number((counterSales + onlineSales).toFixed(2)),
            counterSales,
            onlineSales,
            cashCollection,
            onlineCollection,
            availableStock: stockAgg[0]?.totalQty || 0,
            todayMilkCollection: Number(todayMilkLitres.toFixed(2)),
            rawMilkStock: Number(Math.max(0, shopMilkTankAgg[0]?.available || 0).toFixed(2)),
            avgMilkFat,
            todayAvgFat,
            farmerPendingDues: Number((farmerDuesAgg[0]?.totalDue || 0).toFixed(2)),
            totalOrders: totalOrders + openOrdersCount,
            pendingOrders: pendingOrders + openOrdersCount,
            myPendingOrders: pendingOrders,
            openOrdersCount,
            completedOrders,
            totalExpenses: expensesAgg[0]?.total || 0,
            todayExpenses: todayExp,
            customerOutstanding: outstandingAgg[0]?.total || 0,
            dailyGrossRevenue: Number(dailyGrossRevenue.toFixed(2)),
            dailyGrossCost: Number(dailyGrossCost.toFixed(2)),
            dailyProfitSummary: dailyGrossProfit,
        });
    }
    catch (err) {
        next(err);
    }
}
async function getComprehensiveReport(req, res, next) {
    try {
        const orgId = new mongoose_1.default.Types.ObjectId(req.scope.organizationId);
        const { start, end } = getDateRange(req.query);
        const shopId = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF
            ? new mongoose_1.default.Types.ObjectId(req.scope.shopId)
            : req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.shopId
                ? new mongoose_1.default.Types.ObjectId(String(req.query.shopId))
                : null;
        const plantId = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF
            ? new mongoose_1.default.Types.ObjectId(req.scope.plantId)
            : req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.plantId
                ? new mongoose_1.default.Types.ObjectId(String(req.query.plantId))
                : null;
        const saleFilter = {
            organizationId: orgId,
            status: 'COMPLETED',
            createdAt: { $gte: start, $lte: end },
        };
        const orderFilter = {
            organizationId: orgId,
            orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
            createdAt: { $gte: start, $lte: end },
        };
        const expenseFilter = {
            organizationId: orgId,
            status: 'RECORDED',
            expenseDate: { $gte: start, $lte: end },
        };
        const purchaseFilter = {
            organizationId: orgId,
            status: 'RECEIVED',
            purchaseDate: { $gte: start, $lte: end },
        };
        const milkFilter = {
            organizationId: orgId,
            qualityStatus: 'ACCEPTED',
            collectionDate: { $gte: start, $lte: end },
        };
        const saleItemFilter = {
            organizationId: orgId,
            createdAt: { $gte: start, $lte: end },
        };
        const deliveryFilter = {
            organizationId: orgId,
            createdAt: { $gte: start, $lte: end },
        };
        if (shopId) {
            saleFilter.shopId = shopId;
            orderFilter.assignedShopId = shopId;
            expenseFilter.shopId = shopId;
            purchaseFilter.shopId = shopId;
            milkFilter.shopId = shopId;
            saleItemFilter.shopId = shopId;
            deliveryFilter.shopId = shopId;
        }
        else if (plantId) {
            saleFilter.plantId = plantId;
            orderFilter.assignedPlantId = plantId;
            expenseFilter.plantId = plantId;
            purchaseFilter.plantId = plantId;
            milkFilter.plantId = plantId;
            milkFilter.shopId = null;
            saleItemFilter.plantId = plantId;
            deliveryFilter.plantId = plantId;
        }
        const [salesAgg, ordersAgg, expensesAgg, purchasesAgg, milkProcurementAgg, productSales, deliveriesAgg] = await Promise.all([
            models_1.Sale.aggregate([
                { $match: saleFilter },
                {
                    $group: {
                        _id: null,
                        count: { $sum: 1 },
                        revenue: { $sum: '$totalAmount' },
                        cash: { $sum: '$cashPaidAmount' },
                        online: { $sum: '$onlinePaidAmount' },
                        credit: { $sum: '$creditAmount' },
                    },
                },
            ]),
            models_1.Order.aggregate([
                { $match: orderFilter },
                {
                    $group: {
                        _id: null,
                        count: { $sum: 1 },
                        revenue: { $sum: '$totalAmount' },
                        paidRevenue: {
                            $sum: {
                                $cond: [
                                    {
                                        $or: [
                                            { $in: ['$paymentStatus', [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED]] },
                                            { $in: ['$orderStatus', [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED]] },
                                        ],
                                    },
                                    '$totalAmount',
                                    0,
                                ],
                            },
                        },
                    },
                },
            ]),
            models_1.Expense.aggregate([
                { $match: expenseFilter },
                { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
            ]),
            models_1.Purchase.aggregate([
                { $match: purchaseFilter },
                { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
            ]),
            models_1.MilkCollection.aggregate([
                { $match: milkFilter },
                { $group: { _id: null, total: { $sum: '$totalAmount' }, litres: { $sum: '$quantityLitres' } } },
            ]),
            models_1.SaleItem.aggregate([
                { $match: saleItemFilter },
                { $lookup: { from: 'sales', localField: 'saleId', foreignField: '_id', as: 'sale' } },
                { $unwind: '$sale' },
                { $match: { 'sale.status': 'COMPLETED' } },
                { $group: { _id: '$productName', quantity: { $sum: '$quantity' }, total: { $sum: '$totalAmount' } } },
                { $sort: { total: -1 } },
            ]),
            models_1.DeliveryAssignment.aggregate([
                { $match: deliveryFilter },
                { $group: { _id: '$status', count: { $sum: 1 }, codCollected: { $sum: '$codAmountCollected' } } },
            ]),
        ]);
        const counterRevenue = salesAgg[0]?.revenue || 0;
        const onlineRevenue = ordersAgg[0]?.paidRevenue || 0;
        const totalExpenses = expensesAgg.reduce((s, e) => s + e.total, 0);
        const totalPurchases = purchasesAgg[0]?.total || 0;
        const totalMilkProcurement = Number((milkProcurementAgg[0]?.total || 0).toFixed(2));
        const netProfit = Number((counterRevenue + onlineRevenue - totalExpenses - totalPurchases - totalMilkProcurement).toFixed(2));
        return (0, apiResponse_1.sendSuccess)(res, {
            period: { start, end },
            salesSummary: {
                counterBills: salesAgg[0]?.count || 0,
                counterRevenue,
                cashCollected: salesAgg[0]?.cash || 0,
                onlineCollected: salesAgg[0]?.online || 0,
                creditGiven: salesAgg[0]?.credit || 0,
                onlineOrdersCount: ordersAgg[0]?.count || 0,
                onlineRevenue,
                totalRevenue: Number((counterRevenue + onlineRevenue).toFixed(2)),
            },
            profitLoss: {
                totalRevenue: Number((counterRevenue + onlineRevenue).toFixed(2)),
                totalPurchases: Number((totalPurchases + totalMilkProcurement).toFixed(2)),
                totalMilkProcurement,
                totalExpenses,
                netProfit,
            },
            expensesByCategory: expensesAgg,
            productWiseSales: productSales,
            deliverySummary: deliveriesAgg,
        });
    }
    catch (err) {
        next(err);
    }
}
async function exportReportFile(req, res, next) {
    try {
        const format = String(req.query.format || 'xlsx').toLowerCase();
        const orgId = new mongoose_1.default.Types.ObjectId(req.scope.organizationId);
        const { start, end } = getDateRange(req.query);
        const filter = {
            organizationId: orgId,
            status: 'COMPLETED',
            createdAt: { $gte: start, $lte: end },
        };
        const orderExportFilter = {
            organizationId: orgId,
            orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
            $or: [
                { paymentStatus: { $in: [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED] } },
                { orderStatus: { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] } },
            ],
            createdAt: { $gte: start, $lte: end },
        };
        const exportShopId = req.scope.shopId || (req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.shopId ? String(req.query.shopId) : null);
        const exportPlantId = req.scope.plantId || (req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.plantId ? String(req.query.plantId) : null);
        if (exportShopId) {
            filter.shopId = new mongoose_1.default.Types.ObjectId(exportShopId);
            orderExportFilter.assignedShopId = new mongoose_1.default.Types.ObjectId(exportShopId);
        }
        else if (exportPlantId) {
            filter.plantId = new mongoose_1.default.Types.ObjectId(exportPlantId);
            orderExportFilter.assignedPlantId = new mongoose_1.default.Types.ObjectId(exportPlantId);
        }
        const [sales, onlineOrders] = await Promise.all([
            models_1.Sale.find(filter).populate('shopId', 'name code').populate('plantId', 'name code').sort({ createdAt: -1 }).lean(),
            models_1.Order.find(orderExportFilter).populate('assignedShopId', 'name code').populate('assignedPlantId', 'name code').populate('customerId', 'name').sort({ createdAt: -1 }).lean(),
        ]);
        const rowsToExport = [
            ...sales.map((s) => ({
                createdAt: s.createdAt,
                ref: s.invoiceNumber,
                channel: 'COUNTER',
                shopName: s.shopId?.name || s.plantId?.name || '-',
                customerName: s.customerName,
                method: s.paymentMethod,
                total: s.totalAmount,
                paid: s.paidAmount,
                credit: s.creditAmount,
            })),
            ...onlineOrders.map((o) => ({
                createdAt: o.createdAt,
                ref: o.orderNumber,
                channel: 'ONLINE',
                shopName: o.assignedShopId?.name || o.assignedPlantId?.name || 'Unassigned',
                customerName: o.customerId?.name || 'Online Customer',
                method: `${o.paymentMethod} (${o.paymentStatus})`,
                total: o.totalAmount,
                paid: ['PAID', 'VERIFIED'].includes(o.paymentStatus) ? o.totalAmount : 0,
                credit: 0,
            })),
        ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        if (format === 'pdf') {
            const pdfBuffer = await new Promise((resolve, reject) => {
                const doc = new pdfkit_1.default({ size: 'A4', margin: 40 });
                const chunks = [];
                doc.on('data', (c) => chunks.push(c));
                doc.on('end', () => resolve(Buffer.concat(chunks)));
                doc.on('error', reject);
                doc.fillColor('#166534').fontSize(16).font('Helvetica-Bold').text('SUDDHANTA DAIRY — SALES REPORT (COUNTER + ONLINE)');
                doc.fillColor('#1F2937').fontSize(9).font('Helvetica').text(`Period: ${start.toLocaleDateString('en-IN')} to ${end.toLocaleDateString('en-IN')}`);
                doc.moveDown(1);
                for (const row of rowsToExport) {
                    doc.text(`${new Date(row.createdAt).toLocaleDateString('en-IN')} | [${row.channel}] ${row.ref} | ${row.shopName} | ${row.customerName} | ${row.method} | Rs.${row.total.toFixed(2)}`);
                }
                doc.end();
            });
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', 'attachment; filename=suddhanta-sales-report.pdf');
            return res.send(pdfBuffer);
        }
        const workbook = new exceljs_1.default.Workbook();
        const sheet = workbook.addWorksheet('Sales Report');
        sheet.columns = [
            { header: 'Date', key: 'date', width: 20 },
            { header: 'Channel', key: 'channel', width: 12 },
            { header: 'Invoice / Order #', key: 'invoiceNumber', width: 22 },
            { header: 'Shop', key: 'shop', width: 22 },
            { header: 'Customer', key: 'customer', width: 24 },
            { header: 'Payment Method', key: 'method', width: 22 },
            { header: 'Total (INR)', key: 'total', width: 15 },
            { header: 'Paid (INR)', key: 'paid', width: 15 },
            { header: 'Credit (INR)', key: 'credit', width: 15 },
        ];
        for (const row of rowsToExport) {
            sheet.addRow({
                date: new Date(row.createdAt).toLocaleString('en-IN'),
                channel: row.channel,
                invoiceNumber: row.ref,
                shop: row.shopName,
                customer: row.customerName,
                method: row.method,
                total: row.total,
                paid: row.paid,
                credit: row.credit,
            });
        }
        const buf = await workbook.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename=suddhanta-sales-report.xlsx');
        return res.send(Buffer.from(buf));
    }
    catch (err) {
        next(err);
    }
}
async function getProductProfitabilityReport(req, res, next) {
    try {
        const orgId = new mongoose_1.default.Types.ObjectId(req.scope.organizationId);
        const { start, end } = getDateRange(req.query);
        const shopId = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF
            ? new mongoose_1.default.Types.ObjectId(req.scope.shopId)
            : req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.shopId
                ? new mongoose_1.default.Types.ObjectId(String(req.query.shopId))
                : null;
        const plantId = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF
            ? new mongoose_1.default.Types.ObjectId(req.scope.plantId)
            : req.user.role === constants_1.ROLES.SUPER_ADMIN && req.query.plantId
                ? new mongoose_1.default.Types.ObjectId(String(req.query.plantId))
                : null;
        let plantLinkedShopIds = null;
        if (plantId && !shopId) {
            const linkedShops = await models_1.Shop.find({ organizationId: orgId, linkedPlantId: plantId, isDeleted: false }).select('_id').lean();
            plantLinkedShopIds = linkedShops.map((s) => s._id);
        }
        const salesShopScope = shopId
            ? { shopId }
            : plantId
                ? {
                    $or: [
                        { plantId },
                        ...(plantLinkedShopIds?.length ? [{ shopId: { $in: plantLinkedShopIds } }] : []),
                    ],
                }
                : {};
        const orderShopScope = shopId
            ? { 'order.assignedShopId': shopId }
            : plantId
                ? {
                    $or: [
                        { 'order.assignedPlantId': plantId },
                        ...(plantLinkedShopIds?.length ? [{ 'order.assignedShopId': { $in: plantLinkedShopIds } }] : []),
                    ],
                }
                : {};
        const [catalogProducts, prodAgg, counterAgg, onlineAgg] = await Promise.all([
            models_1.Product.find({ organizationId: orgId, isDeleted: false })
                .select('name sku unit purchasePrice defaultSellingPrice shopPrices')
                .lean(),
            models_1.Production.aggregate([
                {
                    $match: {
                        organizationId: orgId,
                        ...(shopId ? { shopId } : {}),
                        ...(plantId ? { plantId, shopId: null } : {}),
                        status: 'COMPLETED',
                        productionDate: { $gte: start, $lte: end },
                    },
                },
                {
                    $group: {
                        _id: '$productId',
                        milkUsedLitres: { $sum: '$inputMilkLitres' },
                        producedQty: { $sum: '$outputQuantity' },
                        wastageQty: { $sum: '$wastageQuantity' },
                        productionCost: { $sum: '$productionCost' },
                    },
                },
            ]),
            models_1.SaleItem.aggregate([
                {
                    $match: {
                        organizationId: orgId,
                        ...salesShopScope,
                        createdAt: { $gte: start, $lte: end },
                    },
                },
                {
                    $lookup: {
                        from: 'sales',
                        localField: 'saleId',
                        foreignField: '_id',
                        as: 'sale',
                    },
                },
                { $unwind: '$sale' },
                { $match: { 'sale.status': 'COMPLETED' } },
                {
                    $group: {
                        _id: '$productId',
                        counterQty: { $sum: '$quantity' },
                        counterRevenue: { $sum: '$totalAmount' },
                    },
                },
            ]),
            models_1.OrderItem.aggregate([
                {
                    $match: {
                        organizationId: orgId,
                        createdAt: { $gte: start, $lte: end },
                    },
                },
                {
                    $lookup: {
                        from: 'orders',
                        localField: 'orderId',
                        foreignField: '_id',
                        as: 'order',
                    },
                },
                { $unwind: '$order' },
                {
                    $match: {
                        'order.orderStatus': { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
                        $or: [
                            { 'order.paymentStatus': { $in: [constants_1.ORDER_PAYMENT_STATUS.PAID, constants_1.ORDER_PAYMENT_STATUS.VERIFIED] } },
                            { 'order.orderStatus': { $in: [constants_1.ORDER_STATUS.DELIVERED, constants_1.ORDER_STATUS.COMPLETED] } },
                        ],
                        ...orderShopScope,
                    },
                },
                {
                    $group: {
                        _id: '$productId',
                        onlineQty: { $sum: '$quantity' },
                        onlineRevenue: { $sum: '$totalAmount' },
                    },
                },
            ]),
        ]);
        const prodMap = new Map(prodAgg.map((r) => [String(r._id), r]));
        const counterMap = new Map(counterAgg.map((r) => [String(r._id), r]));
        const onlineMap = new Map(onlineAgg.map((r) => [String(r._id), r]));
        const rows = catalogProducts
            .map((p) => {
            const pid = String(p._id);
            const pr = prodMap.get(pid);
            const cs = counterMap.get(pid);
            const os = onlineMap.get(pid);
            const milkUsedLitres = Number((pr?.milkUsedLitres || 0).toFixed(2));
            const producedQty = Number((pr?.producedQty || 0).toFixed(2));
            const wastageQty = Number((pr?.wastageQty || 0).toFixed(2));
            const totalProductionCost = Number((pr?.productionCost || 0).toFixed(2));
            const counterQty = Number((cs?.counterQty || 0).toFixed(2));
            const counterRevenue = Number((cs?.counterRevenue || 0).toFixed(2));
            const onlineQty = Number((os?.onlineQty || 0).toFixed(2));
            const onlineRevenue = Number((os?.onlineRevenue || 0).toFixed(2));
            const totalSoldQty = Number((counterQty + onlineQty).toFixed(2));
            const totalRevenue = Number((counterRevenue + onlineRevenue).toFixed(2));
            const hasProductionCost = producedQty > 0 && totalProductionCost > 0;
            const unitCost = hasProductionCost
                ? Number((totalProductionCost / producedQty).toFixed(2))
                : p.purchasePrice;
            const costSource = hasProductionCost ? 'PRODUCTION' : 'CATALOG';
            const totalCostOfSold = Number((totalSoldQty * unitCost).toFixed(2));
            const grossProfit = Number((totalRevenue - totalCostOfSold).toFixed(2));
            const marginPercent = totalRevenue > 0 ? Number(((grossProfit / totalRevenue) * 100).toFixed(1)) : 0;
            const sellingPrice = shopId
                ? (0, models_1.resolveProductPriceForShop)(p, String(shopId))
                : p.defaultSellingPrice;
            const yieldMilkPerUnit = milkUsedLitres > 0 && producedQty > 0 ? Number((milkUsedLitres / producedQty).toFixed(2)) : null;
            const expectedProfitPerUnit = Number((sellingPrice - unitCost).toFixed(2));
            const expectedMarginPercent = sellingPrice > 0 ? Number((((sellingPrice - unitCost) / sellingPrice) * 100).toFixed(1)) : 0;
            const profitPerUnitSold = totalSoldQty > 0 ? Number((grossProfit / totalSoldQty).toFixed(2)) : null;
            const soldMilkEquiv = milkUsedLitres > 0 && producedQty > 0 && totalSoldQty > 0
                ? (milkUsedLitres / producedQty) * totalSoldQty
                : milkUsedLitres;
            const revenuePerLitreMilk = soldMilkEquiv > 0 ? Number((totalRevenue / soldMilkEquiv).toFixed(2)) : null;
            const profitPerLitreMilk = soldMilkEquiv > 0 ? Number((grossProfit / soldMilkEquiv).toFixed(2)) : null;
            return {
                productId: pid,
                name: p.name,
                sku: p.sku,
                unit: p.unit,
                sellingPrice,
                unitCost,
                costSource,
                milkUsedLitres,
                producedQty,
                wastageQty,
                yieldMilkPerUnit,
                totalProductionCost,
                expectedProfitPerUnit,
                expectedMarginPercent,
                profitPerUnitSold,
                counterQty,
                onlineQty,
                totalSoldQty,
                counterRevenue,
                onlineRevenue,
                totalRevenue,
                totalCostOfSold,
                grossProfit,
                marginPercent,
                revenuePerLitreMilk,
                profitPerLitreMilk,
            };
        })
            .filter((r) => r.producedQty > 0 || r.totalSoldQty > 0)
            .sort((a, b) => b.grossProfit - a.grossProfit);
        const soldRows = rows.filter((r) => r.totalSoldQty > 0);
        const highestProfitProduct = soldRows.length > 0 ? [...soldRows].sort((a, b) => b.grossProfit - a.grossProfit)[0] : null;
        const highestMarginProduct = soldRows.length > 0 ? [...soldRows].sort((a, b) => b.marginPercent - a.marginPercent)[0] : null;
        const highestRevenueProduct = soldRows.length > 0 ? [...soldRows].sort((a, b) => b.totalRevenue - a.totalRevenue)[0] : null;
        const totalMilkAllocatedLitres = Number(rows.reduce((s, r) => s + r.milkUsedLitres, 0).toFixed(2));
        const totalProductRevenue = Number(rows.reduce((s, r) => s + r.totalRevenue, 0).toFixed(2));
        const totalProductCost = Number(rows.reduce((s, r) => s + r.totalCostOfSold, 0).toFixed(2));
        const totalGrossProfit = Number((totalProductRevenue - totalProductCost).toFixed(2));
        const overallMarginPercent = totalProductRevenue > 0
            ? Number(((totalGrossProfit / totalProductRevenue) * 100).toFixed(1))
            : 0;
        return (0, apiResponse_1.sendSuccess)(res, {
            period: { start, end },
            summary: {
                totalMilkAllocatedLitres,
                totalProductRevenue,
                totalProductCost,
                totalGrossProfit,
                overallMarginPercent,
                highestProfitProduct,
                highestMarginProduct,
                highestRevenueProduct,
            },
            products: rows,
        });
    }
    catch (err) {
        next(err);
    }
}
