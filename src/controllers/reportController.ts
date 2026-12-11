import ExcelJS from 'exceljs';
import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import {
  Customer,
  DeliveryAssignment,
  Expense,
  GalaAccount,
  Inventory,
  Order,
  OrderItem,
  Plant,
  Product,
  Production,
  Purchase,
  Sale,
  SaleItem,
  Shop,
  User,
} from '../models';
import { AppError, sendSuccess } from '../utils/apiResponse';
import { GALA_TYPES, ORDER_PAYMENT_STATUS, ORDER_STATUS, ROLES } from '../utils/constants';

function getDateRange(query: Record<string, unknown>) {
  const end = query.endDate ? new Date(String(query.endDate)) : new Date();
  end.setHours(23, 59, 59, 999);
  const start = query.startDate
    ? new Date(String(query.startDate))
    : new Date(end.getTime() - 29 * 86400000);
  start.setHours(0, 0, 0, 0);
  return { start, end };
}

export async function getSuperAdminDashboard(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = new mongoose.Types.ObjectId(req.scope!.organizationId);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const last14Start = new Date(Date.now() - 13 * 86400000);
    last14Start.setHours(0, 0, 0, 0);

    const [
      totalPlants,
      totalShops,
      totalStaff,
      totalCustomers,
      todayCounterAgg,
      todayOnlineAgg,
      galaAccounts,
      customersWithBalance,
      expensesAgg,
      purchasesAgg,
      productionAgg,
      stockAgg,
      dailyCounterTrend,
      dailyOnlineTrend,
      shopSalesAgg,
      topProductsAgg,
      expenseCatAgg,
      unassignedOrdersCount,
    ] = await Promise.all([
      Plant.countDocuments({ organizationId: orgId, isDeleted: false }),
      Shop.countDocuments({ organizationId: orgId, isDeleted: false }),
      User.countDocuments({
        organizationId: orgId,
        isDeleted: false,
        role: { $in: [ROLES.PLANT_ADMIN, ROLES.PLANT_STAFF, ROLES.SHOP_ADMIN, ROLES.SHOP_STAFF, ROLES.DELIVERY_BOY] },
      }),
      Customer.countDocuments({ organizationId: orgId }),
      Sale.aggregate([
        { $match: { organizationId: orgId, status: 'COMPLETED', createdAt: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate([
        {
          $match: {
            organizationId: orgId,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
            createdAt: { $gte: todayStart },
          },
        },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      GalaAccount.find({ organizationId: orgId }).lean(),
      Customer.aggregate([
        { $match: { organizationId: orgId } },
        { $unwind: { path: '$shopAccounts', preserveNullAndEmptyArrays: false } },
        { $group: { _id: null, totalOutstanding: { $sum: '$shopAccounts.currentOutstanding' } } },
      ]),
      Expense.aggregate([
        { $match: { organizationId: orgId, status: 'RECORDED' } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Purchase.aggregate([
        { $match: { organizationId: orgId, status: 'RECEIVED' } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Production.aggregate([
        { $match: { organizationId: orgId, status: 'COMPLETED' } },
        { $group: { _id: null, total: { $sum: '$outputQuantity' } } },
      ]),
      Inventory.aggregate([
        { $match: { organizationId: orgId } },
        { $group: { _id: null, totalQty: { $sum: '$quantityOnHand' } } },
      ]),
      Sale.aggregate([
        { $match: { organizationId: orgId, status: 'COMPLETED', createdAt: { $gte: last14Start } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            amount: { $sum: '$totalAmount' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        {
          $match: {
            organizationId: orgId,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
            createdAt: { $gte: last14Start },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            amount: { $sum: '$totalAmount' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Sale.aggregate([
        { $match: { organizationId: orgId, status: 'COMPLETED' } },
        { $group: { _id: '$shopId', counterSales: { $sum: '$totalAmount' } } },
        { $lookup: { from: 'shops', localField: '_id', foreignField: '_id', as: 'shop' } },
        { $unwind: { path: '$shop', preserveNullAndEmptyArrays: true } },
        { $project: { shopName: { $ifNull: ['$shop.name', 'Unknown Shop'] }, counterSales: 1 } },
      ]),
      SaleItem.aggregate([
        { $match: { organizationId: orgId } },
        { $group: { _id: '$productName', revenue: { $sum: '$totalAmount' }, qty: { $sum: '$quantity' } } },
        { $sort: { revenue: -1 } },
        { $limit: 8 },
      ]),
      Expense.aggregate([
        { $match: { organizationId: orgId, status: 'RECORDED' } },
        { $group: { _id: '$category', total: { $sum: '$amount' } } },
      ]),
      Order.countDocuments({
        organizationId: orgId,
        assignedShopId: null,
        orderStatus: { $in: [ORDER_STATUS.PLACED, ORDER_STATUS.REJECTED] },
      }),
    ]);

    const cashCollection = galaAccounts
      .filter((g) => g.accountType === GALA_TYPES.CASH_GALA)
      .reduce((s, g) => s + g.currentBalance, 0);
    const onlineCollection = galaAccounts
      .filter((g) => g.accountType === GALA_TYPES.ONLINE_GALA)
      .reduce((s, g) => s + g.currentBalance, 0);

    const todayCounterSales = todayCounterAgg[0]?.total || 0;
    const todayOnlineSales = todayOnlineAgg[0]?.total || 0;

    // Merge 14-day sales chart
    const dateMap = new Map<string, { date: string; counterSales: number; onlineSales: number; total: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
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

    return sendSuccess(res, {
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
        availableStock: stockAgg[0]?.totalQty || 0,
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
  } catch (err) {
    next(err);
  }
}

export async function getShopDashboard(req: Request, res: Response, next: NextFunction) {
  try {
    const shopIdStr = req.user!.role === ROLES.SUPER_ADMIN ? (req.query.shopId as string) : req.scope!.shopId;
    if (!shopIdStr) return next(new AppError('shopId required', 400, 'SHOP_REQUIRED'));
    const shopId = new mongoose.Types.ObjectId(shopIdStr);
    const orgId = new mongoose.Types.ObjectId(req.scope!.organizationId);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      todayCounterAgg,
      todayOnlineAgg,
      galas,
      stockAgg,
      totalOrders,
      pendingOrders,
      completedOrders,
      expensesAgg,
      outstandingAgg,
      todayExpensesAgg,
    ] = await Promise.all([
      Sale.aggregate([
        { $match: { organizationId: orgId, shopId, status: 'COMPLETED', createdAt: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate([
        {
          $match: {
            organizationId: orgId,
            assignedShopId: shopId,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
            createdAt: { $gte: todayStart },
          },
        },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      GalaAccount.find({ organizationId: orgId, locationType: 'SHOP', shopId }).lean(),
      Inventory.aggregate([
        { $match: { organizationId: orgId, locationType: 'SHOP', shopId } },
        {
          $group: {
            _id: null,
            totalQty: { $sum: { $subtract: ['$quantityOnHand', '$quantityReserved'] } },
          },
        },
      ]),
      Order.countDocuments({ organizationId: orgId, assignedShopId: shopId }),
      Order.countDocuments({
        organizationId: orgId,
        assignedShopId: shopId,
        orderStatus: { $in: [ORDER_STATUS.ASSIGNED, ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING, ORDER_STATUS.READY_FOR_PICKUP, ORDER_STATUS.OUT_FOR_DELIVERY] },
      }),
      Order.countDocuments({
        organizationId: orgId,
        assignedShopId: shopId,
        orderStatus: { $in: [ORDER_STATUS.DELIVERED, ORDER_STATUS.COMPLETED] },
      }),
      Expense.aggregate([
        { $match: { organizationId: orgId, locationType: 'SHOP', shopId, status: 'RECORDED' } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Customer.aggregate([
        { $match: { organizationId: orgId } },
        { $unwind: '$shopAccounts' },
        { $match: { 'shopAccounts.shopId': shopId } },
        { $group: { _id: null, total: { $sum: '$shopAccounts.currentOutstanding' } } },
      ]),
      Expense.aggregate([
        { $match: { organizationId: orgId, locationType: 'SHOP', shopId, status: 'RECORDED', expenseDate: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
    ]);

    const counterSales = todayCounterAgg[0]?.total || 0;
    const onlineSales = todayOnlineAgg[0]?.total || 0;
    const cashCollection = galas.find((g) => g.accountType === GALA_TYPES.CASH_GALA)?.currentBalance || 0;
    const onlineCollection = galas.find((g) => g.accountType === GALA_TYPES.ONLINE_GALA)?.currentBalance || 0;
    const todayExp = todayExpensesAgg[0]?.total || 0;

    return sendSuccess(res, {
      todaysTotalSales: Number((counterSales + onlineSales).toFixed(2)),
      counterSales,
      onlineSales,
      cashCollection,
      onlineCollection,
      availableStock: stockAgg[0]?.totalQty || 0,
      totalOrders,
      pendingOrders,
      completedOrders,
      totalExpenses: expensesAgg[0]?.total || 0,
      customerOutstanding: outstandingAgg[0]?.total || 0,
      dailyProfitSummary: Number((counterSales + onlineSales - todayExp).toFixed(2)),
    });
  } catch (err) {
    next(err);
  }
}

export async function getComprehensiveReport(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = new mongoose.Types.ObjectId(req.scope!.organizationId);
    const { start, end } = getDateRange(req.query);
    const shopId = req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF
      ? new mongoose.Types.ObjectId(req.scope!.shopId!)
      : req.query.shopId
      ? new mongoose.Types.ObjectId(String(req.query.shopId))
      : null;

    const saleFilter: Record<string, unknown> = {
      organizationId: orgId,
      status: 'COMPLETED',
      createdAt: { $gte: start, $lte: end },
    };
    const orderFilter: Record<string, unknown> = {
      organizationId: orgId,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      createdAt: { $gte: start, $lte: end },
    };
    const expenseFilter: Record<string, unknown> = {
      organizationId: orgId,
      status: 'RECORDED',
      expenseDate: { $gte: start, $lte: end },
    };
    const purchaseFilter: Record<string, unknown> = {
      organizationId: orgId,
      status: 'RECEIVED',
      purchaseDate: { $gte: start, $lte: end },
    };

    if (shopId) {
      saleFilter.shopId = shopId;
      orderFilter.assignedShopId = shopId;
      expenseFilter.shopId = shopId;
      purchaseFilter.shopId = shopId;
    }

    const [salesAgg, ordersAgg, expensesAgg, purchasesAgg, productSales, deliveriesAgg] = await Promise.all([
      Sale.aggregate([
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
      Order.aggregate([
        { $match: orderFilter },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            revenue: { $sum: '$totalAmount' },
            paidRevenue: {
              $sum: {
                $cond: [
                  { $in: ['$paymentStatus', [ORDER_PAYMENT_STATUS.PAID, ORDER_PAYMENT_STATUS.VERIFIED]] },
                  '$totalAmount',
                  0,
                ],
              },
            },
          },
        },
      ]),
      Expense.aggregate([
        { $match: expenseFilter },
        { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Purchase.aggregate([
        { $match: purchaseFilter },
        { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
      ]),
      SaleItem.aggregate([
        {
          $match: {
            organizationId: orgId,
            ...(shopId ? { shopId } : {}),
            createdAt: { $gte: start, $lte: end },
          },
        },
        { $group: { _id: '$productName', quantity: { $sum: '$quantity' }, total: { $sum: '$totalAmount' } } },
        { $sort: { total: -1 } },
      ]),
      DeliveryAssignment.aggregate([
        {
          $match: {
            organizationId: orgId,
            ...(shopId ? { shopId } : {}),
            createdAt: { $gte: start, $lte: end },
          },
        },
        { $group: { _id: '$status', count: { $sum: 1 }, codCollected: { $sum: '$codAmountCollected' } } },
      ]),
    ]);

    const counterRevenue = salesAgg[0]?.revenue || 0;
    const onlineRevenue = ordersAgg[0]?.revenue || 0;
    const totalExpenses = expensesAgg.reduce((s, e) => s + e.total, 0);
    const totalPurchases = purchasesAgg[0]?.total || 0;
    const netProfit = Number((counterRevenue + onlineRevenue - totalExpenses - totalPurchases).toFixed(2));

    return sendSuccess(res, {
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
        totalPurchases,
        totalExpenses,
        netProfit,
      },
      expensesByCategory: expensesAgg,
      productWiseSales: productSales,
      deliverySummary: deliveriesAgg,
    });
  } catch (err) {
    next(err);
  }
}

export async function exportReportFile(req: Request, res: Response, next: NextFunction) {
  try {
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const orgId = new mongoose.Types.ObjectId(req.scope!.organizationId);
    const { start, end } = getDateRange(req.query);

    const filter: Record<string, unknown> = {
      organizationId: orgId,
      status: 'COMPLETED',
      createdAt: { $gte: start, $lte: end },
    };
    if (req.scope!.shopId) filter.shopId = new mongoose.Types.ObjectId(req.scope!.shopId);

    const sales = await Sale.find(filter).populate('shopId', 'name code').sort({ createdAt: -1 }).lean();

    if (format === 'pdf') {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename=suddhanta-sales-report.pdf');
        res.send(Buffer.concat(chunks));
      });

      doc.fillColor('#166534').fontSize(16).font('Helvetica-Bold').text('SUDDHANTA DAIRY — SALES REPORT');
      doc.fillColor('#1F2937').fontSize(9).font('Helvetica').text(
        `Period: ${start.toLocaleDateString('en-IN')} to ${end.toLocaleDateString('en-IN')}`
      );
      doc.moveDown(1);

      for (const s of sales) {
        const shop = s.shopId as unknown as { name?: string } | null;
        doc.text(
          `${new Date(s.createdAt).toLocaleDateString('en-IN')} | ${s.invoiceNumber} | ${shop?.name || '-'} | ${s.customerName} | ${s.paymentMethod} | Rs.${s.totalAmount.toFixed(2)}`
        );
      }
      doc.end();
      return;
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Sales Report');
    sheet.columns = [
      { header: 'Date', key: 'date', width: 20 },
      { header: 'Invoice #', key: 'invoiceNumber', width: 22 },
      { header: 'Shop', key: 'shop', width: 22 },
      { header: 'Customer', key: 'customer', width: 24 },
      { header: 'Payment Method', key: 'method', width: 16 },
      { header: 'Total (INR)', key: 'total', width: 15 },
      { header: 'Paid (INR)', key: 'paid', width: 15 },
      { header: 'Credit (INR)', key: 'credit', width: 15 },
    ];

    for (const s of sales) {
      const shop = s.shopId as unknown as { name?: string } | null;
      sheet.addRow({
        date: new Date(s.createdAt).toLocaleString('en-IN'),
        invoiceNumber: s.invoiceNumber,
        shop: shop?.name || '-',
        customer: s.customerName,
        method: s.paymentMethod,
        total: s.totalAmount,
        paid: s.paidAmount,
        credit: s.creditAmount,
      });
    }

    const buf = await workbook.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=suddhanta-sales-report.xlsx');
    return res.send(Buffer.from(buf));
  } catch (err) {
    next(err);
  }
}

export async function getProductProfitabilityReport(req: Request, res: Response, next: NextFunction) {
  try {
    const orgId = new mongoose.Types.ObjectId(req.scope!.organizationId);
    const { start, end } = getDateRange(req.query);
    const shopId =
      req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF
        ? new mongoose.Types.ObjectId(req.scope!.shopId!)
        : req.query.shopId
        ? new mongoose.Types.ObjectId(String(req.query.shopId))
        : null;

    const [catalogProducts, prodAgg, counterAgg, onlineAgg] = await Promise.all([
      Product.find({ organizationId: orgId, isDeleted: false })
        .select('name sku unit purchasePrice defaultSellingPrice')
        .lean(),
      Production.aggregate([
        {
          $match: {
            organizationId: orgId,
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
      SaleItem.aggregate([
        {
          $match: {
            organizationId: orgId,
            ...(shopId ? { shopId } : {}),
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
      OrderItem.aggregate([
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
            'order.orderStatus': { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
            ...(shopId ? { 'order.assignedShopId': shopId } : {}),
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
        const marginPercent =
          totalRevenue > 0 ? Number(((grossProfit / totalRevenue) * 100).toFixed(1)) : 0;

        const revenuePerLitreMilk =
          milkUsedLitres > 0 ? Number((totalRevenue / milkUsedLitres).toFixed(2)) : null;
        const profitPerLitreMilk =
          milkUsedLitres > 0 ? Number((grossProfit / milkUsedLitres).toFixed(2)) : null;

        return {
          productId: pid,
          name: p.name,
          sku: p.sku,
          unit: p.unit,
          sellingPrice: p.defaultSellingPrice,
          unitCost,
          costSource,
          milkUsedLitres,
          producedQty,
          wastageQty,
          totalProductionCost,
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
    const highestProfitProduct =
      soldRows.length > 0 ? [...soldRows].sort((a, b) => b.grossProfit - a.grossProfit)[0] : null;
    const highestMarginProduct =
      soldRows.length > 0 ? [...soldRows].sort((a, b) => b.marginPercent - a.marginPercent)[0] : null;
    const highestRevenueProduct =
      soldRows.length > 0 ? [...soldRows].sort((a, b) => b.totalRevenue - a.totalRevenue)[0] : null;

    const totalMilkAllocatedLitres = Number(
      rows.reduce((s, r) => s + r.milkUsedLitres, 0).toFixed(2)
    );
    const totalProductRevenue = Number(rows.reduce((s, r) => s + r.totalRevenue, 0).toFixed(2));
    const totalProductCost = Number(rows.reduce((s, r) => s + r.totalCostOfSold, 0).toFixed(2));
    const totalGrossProfit = Number((totalProductRevenue - totalProductCost).toFixed(2));
    const overallMarginPercent =
      totalProductRevenue > 0
        ? Number(((totalGrossProfit / totalProductRevenue) * 100).toFixed(1))
        : 0;

    return sendSuccess(res, {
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
  } catch (err) {
    next(err);
  }
}
