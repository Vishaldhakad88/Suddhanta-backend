"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelSaleSchema = exports.createSaleSchema = void 0;
exports.getPosCatalog = getPosCatalog;
exports.createPosSale = createPosSale;
exports.listSales = listSales;
exports.getSaleDetail = getSaleDetail;
exports.cancelPosSale = cancelPosSale;
exports.getInvoiceJson = getInvoiceJson;
exports.downloadInvoicePdf = downloadInvoicePdf;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const posService_1 = require("../services/posService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const pdfGenerator_1 = require("../utils/pdfGenerator");
exports.createSaleSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['SHOP', 'PLANT']).nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    plantId: zod_1.z.string().nullable().optional(),
    idempotencyKey: zod_1.z.string().optional(),
    customerId: zod_1.z.string().nullable().optional(),
    customerName: zod_1.z.string().optional(),
    customerPhone: zod_1.z.string().optional(),
    discountAmount: zod_1.z.coerce.number().min(0).optional().default(0),
    paymentMethod: zod_1.z.enum(['CASH', 'UPI', 'SPLIT', 'CREDIT']),
    cashPaidAmount: zod_1.z.coerce.number().min(0).optional().default(0),
    onlinePaidAmount: zod_1.z.coerce.number().min(0).optional().default(0),
    items: zod_1.z
        .array(zod_1.z.object({
        productId: zod_1.z.string().min(1),
        quantity: zod_1.z.coerce.number().positive(),
        discountAmount: zod_1.z.coerce.number().min(0).optional().default(0),
    }))
        .min(1),
});
exports.cancelSaleSchema = zod_1.z.object({
    reason: zod_1.z.string().min(2),
    mode: zod_1.z.enum(['CANCELLED', 'RETURNED']).optional().default('CANCELLED'),
});
function resolvePosLocation(req) {
    if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        if (!req.scope.plantId)
            throw new apiResponse_1.AppError('No plant assigned', 403, 'NO_PLANT_ASSIGNED');
        return { locationType: 'PLANT', plantId: req.scope.plantId, shopId: null };
    }
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        if (!req.scope.shopId)
            throw new apiResponse_1.AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
        return { locationType: 'SHOP', shopId: req.scope.shopId, plantId: null };
    }
    const reqLocType = req.body?.locationType || req.query?.locationType;
    const reqPlantId = req.body?.plantId || req.query?.plantId || req.params?.plantId || null;
    const reqShopId = req.body?.shopId || req.query?.shopId || req.params?.shopId || null;
    if (reqLocType === 'PLANT' || (reqPlantId && reqLocType !== 'SHOP')) {
        if (!reqPlantId)
            throw new apiResponse_1.AppError('plantId is required', 400, 'PLANT_REQUIRED');
        return { locationType: 'PLANT', plantId: String(reqPlantId), shopId: null };
    }
    if (!reqShopId)
        throw new apiResponse_1.AppError('shopId or plantId is required', 400, 'LOCATION_REQUIRED');
    return { locationType: 'SHOP', shopId: String(reqShopId), plantId: null };
}
async function getPosCatalog(req, res, next) {
    try {
        const loc = resolvePosLocation(req);
        const orgId = req.scope.organizationId;
        const invMatch = loc.locationType === 'PLANT'
            ? {
                organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                locationType: 'PLANT',
                plantId: new mongoose_1.default.Types.ObjectId(loc.plantId),
            }
            : {
                organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                locationType: 'SHOP',
                shopId: new mongoose_1.default.Types.ObjectId(loc.shopId),
            };
        const [products, inventory] = await Promise.all([
            models_1.Product.find({ organizationId: orgId, isActive: true, isDeleted: false })
                .populate('categoryId', 'name slug')
                .sort({ name: 1 })
                .lean(),
            models_1.Inventory.aggregate([
                { $match: invMatch },
                {
                    $group: {
                        _id: '$productId',
                        onHand: { $sum: '$quantityOnHand' },
                        reserved: { $sum: '$quantityReserved' },
                    },
                },
            ]),
        ]);
        const stockMap = new Map();
        for (const row of inventory) {
            stockMap.set(String(row._id), Math.max(0, Number((row.onHand - row.reserved).toFixed(3))));
        }
        const posProducts = products.map((p) => ({
            ...p,
            sellingPrice: loc.locationType === 'PLANT'
                ? p.defaultSellingPrice
                : (0, models_1.resolveProductPriceForShop)(p, loc.shopId),
            availableStock: stockMap.get(String(p._id)) || 0,
        }));
        return (0, apiResponse_1.sendSuccess)(res, posProducts);
    }
    catch (err) {
        next(err);
    }
}
async function createPosSale(req, res, next) {
    try {
        const loc = resolvePosLocation(req);
        const result = await (0, posService_1.createCounterSale)({
            ...req.body,
            organizationId: req.scope.organizationId,
            locationType: loc.locationType,
            shopId: loc.shopId,
            plantId: loc.plantId,
            userId: req.user.id,
            userRole: req.user.role,
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Sale completed successfully', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function listSales(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
        }
        else {
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
        }
        if (req.query.status)
            filter.status = req.query.status;
        if (req.query.startDate || req.query.endDate) {
            const dateFilter = {};
            if (req.query.startDate) {
                const start = new Date(`${String(req.query.startDate).slice(0, 10)}T00:00:00.000+05:30`);
                if (!Number.isNaN(start.getTime()))
                    dateFilter.$gte = start;
            }
            if (req.query.endDate) {
                const end = new Date(`${String(req.query.endDate).slice(0, 10)}T23:59:59.999+05:30`);
                if (!Number.isNaN(end.getTime()))
                    dateFilter.$lte = end;
            }
            if (Object.keys(dateFilter).length > 0) {
                filter.createdAt = dateFilter;
            }
        }
        const productIdFilter = req.query.productId && mongoose_1.default.Types.ObjectId.isValid(String(req.query.productId))
            ? new mongoose_1.default.Types.ObjectId(String(req.query.productId))
            : null;
        if (productIdFilter) {
            const matchingSaleIds = await models_1.SaleItem.distinct('saleId', {
                organizationId: new mongoose_1.default.Types.ObjectId(req.scope.organizationId),
                productId: productIdFilter,
                ...(filter.createdAt ? { createdAt: filter.createdAt } : {}),
            });
            filter._id = { $in: matchingSaleIds };
        }
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search).trim()), 'i');
            filter.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
        }
        const summaryMatch = {
            ...filter,
            organizationId: new mongoose_1.default.Types.ObjectId(req.scope.organizationId),
            ...(filter.shopId ? { shopId: new mongoose_1.default.Types.ObjectId(String(filter.shopId)) } : {}),
            ...(filter.plantId ? { plantId: new mongoose_1.default.Types.ObjectId(String(filter.plantId)) } : {}),
            status: filter.status || 'COMPLETED',
        };
        const [sales, total, productSummary] = await Promise.all([
            models_1.Sale.find(filter)
                .populate('shopId', 'name code')
                .populate('plantId', 'name code')
                .populate('createdBy', 'name')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Sale.countDocuments(filter),
            models_1.Sale.aggregate([
                { $match: summaryMatch },
                { $lookup: { from: 'saleItems', localField: '_id', foreignField: 'saleId', as: 'items' } },
                { $unwind: '$items' },
                ...(productIdFilter ? [{ $match: { 'items.productId': productIdFilter } }] : []),
                {
                    $group: {
                        _id: '$items.productId',
                        productName: { $first: '$items.productName' },
                        unit: { $first: '$items.unit' },
                        totalQuantity: { $sum: '$items.quantity' },
                        totalAmount: { $sum: '$items.totalAmount' },
                        saleIds: { $addToSet: '$_id' },
                    },
                },
                {
                    $project: {
                        _id: 0,
                        productId: '$_id',
                        productName: 1,
                        unit: 1,
                        totalQuantity: { $round: ['$totalQuantity', 2] },
                        totalAmount: { $round: ['$totalAmount', 2] },
                        billsCount: { $size: '$saleIds' },
                    },
                },
                { $sort: { totalAmount: -1 } },
            ]),
        ]);
        const saleIds = sales.map((s) => s._id);
        const pageSaleItems = saleIds.length
            ? await models_1.SaleItem.find({ saleId: { $in: saleIds } })
                .select('saleId productName unit quantity unitPrice totalAmount')
                .lean()
            : [];
        const itemsBySaleMap = new Map();
        for (const it of pageSaleItems) {
            const key = String(it.saleId);
            const list = itemsBySaleMap.get(key) || [];
            list.push({
                productName: it.productName,
                unit: it.unit || '',
                quantity: Number(it.quantity || 0),
                unitPrice: Number(it.unitPrice || 0),
                totalAmount: Number(it.totalAmount || 0),
            });
            itemsBySaleMap.set(key, list);
        }
        const enrichedSales = sales.map((s) => {
            const items = itemsBySaleMap.get(String(s._id)) || [];
            return {
                ...s,
                items,
                itemsSummaryText: items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join(', '),
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enrichedSales, 'Sales fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            productSummary,
        });
    }
    catch (err) {
        next(err);
    }
}
async function getSaleDetail(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
        };
        if (req.scope.shopId)
            filter.shopId = req.scope.shopId;
        else if (req.scope.plantId)
            filter.plantId = req.scope.plantId;
        const sale = await models_1.Sale.findOne(filter)
            .populate('shopId', 'name code address phone')
            .populate('plantId', 'name code address phone')
            .lean();
        if (!sale)
            return next(new apiResponse_1.AppError('Sale not found', 404, 'SALE_NOT_FOUND'));
        const [items, invoice] = await Promise.all([
            models_1.SaleItem.find({ saleId: sale._id }).lean(),
            models_1.Invoice.findOne({ saleId: sale._id }).lean(),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, { sale, items, invoice });
    }
    catch (err) {
        next(err);
    }
}
async function cancelPosSale(req, res, next) {
    try {
        const saleFilter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
        };
        if (req.scope.shopId)
            saleFilter.shopId = req.scope.shopId;
        else if (req.scope.plantId)
            saleFilter.plantId = req.scope.plantId;
        const existing = await models_1.Sale.findOne(saleFilter).lean();
        if (!existing)
            return next(new apiResponse_1.AppError('Sale not found', 404, 'SALE_NOT_FOUND'));
        const locType = existing.locationType || (existing.plantId && !existing.shopId ? 'PLANT' : 'SHOP');
        const reversed = await (0, posService_1.cancelOrReturnSale)({
            organizationId: req.scope.organizationId,
            locationType: locType,
            shopId: existing.shopId ? String(existing.shopId) : null,
            plantId: existing.plantId ? String(existing.plantId) : null,
            saleId: String(existing._id),
            userId: req.user.id,
            userRole: req.user.role,
            reason: req.body.reason,
            mode: req.body.mode,
        });
        return (0, apiResponse_1.sendSuccess)(res, reversed, `Sale ${req.body.mode.toLowerCase()} successfully`);
    }
    catch (err) {
        next(err);
    }
}
function buildInvoiceScopeFilter(req) {
    const filter = {
        _id: req.params.id,
        organizationId: req.scope.organizationId,
    };
    if (req.user.role === constants_1.ROLES.CUSTOMER) {
        if (!req.user.customerId) {
            filter._id = null;
        }
        else {
            filter.customerId = req.user.customerId;
        }
    }
    else if (req.scope.shopId) {
        filter.shopId = req.scope.shopId;
    }
    else if (req.scope.plantId) {
        filter.plantId = req.scope.plantId;
    }
    return filter;
}
async function getInvoiceJson(req, res, next) {
    try {
        const invoice = await models_1.Invoice.findOne(buildInvoiceScopeFilter(req))
            .populate('shopId', 'name code address phone')
            .populate('plantId', 'name code address phone')
            .lean();
        if (!invoice)
            return next(new apiResponse_1.AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND'));
        return (0, apiResponse_1.sendSuccess)(res, invoice);
    }
    catch (err) {
        next(err);
    }
}
async function downloadInvoicePdf(req, res, next) {
    try {
        const invoice = await models_1.Invoice.findOne(buildInvoiceScopeFilter(req));
        if (!invoice)
            return next(new apiResponse_1.AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND'));
        const isPlantInvoice = invoice.locationType === 'PLANT' || (invoice.plantId && !invoice.shopId);
        const [locDoc, settings] = await Promise.all([
            isPlantInvoice ? models_1.Plant.findById(invoice.plantId).lean() : models_1.Shop.findById(invoice.shopId).lean(),
            models_1.BusinessSettings.findOne({ organizationId: invoice.organizationId }).lean(),
        ]);
        const fallbackName = isPlantInvoice ? 'Suddhanta Dairy Plant' : 'Suddhanta Dairy Shop';
        const pdf = await (0, pdfGenerator_1.buildInvoicePdfBuffer)(invoice, locDoc?.name || fallbackName, locDoc?.address || '', locDoc?.phone || '', settings);
        const safeName = String(invoice.invoiceNumber || 'invoice').replace(/[^a-zA-Z0-9._-]/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
