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
    shopId: zod_1.z.string().optional(),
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
function resolveShopId(req) {
    if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
        const sid = (req.body?.shopId || req.query?.shopId || req.params?.shopId);
        if (!sid)
            throw new apiResponse_1.AppError('shopId is required', 400, 'SHOP_REQUIRED');
        return sid;
    }
    if (!req.scope.shopId)
        throw new apiResponse_1.AppError('No shop assigned', 403, 'NO_SHOP_ASSIGNED');
    return req.scope.shopId;
}
async function getPosCatalog(req, res, next) {
    try {
        const shopId = resolveShopId(req);
        const orgId = req.scope.organizationId;
        const [products, inventory] = await Promise.all([
            models_1.Product.find({ organizationId: orgId, isActive: true, isDeleted: false })
                .populate('categoryId', 'name slug')
                .sort({ name: 1 })
                .lean(),
            models_1.Inventory.aggregate([
                {
                    $match: {
                        organizationId: new mongoose_1.default.Types.ObjectId(orgId),
                        locationType: 'SHOP',
                        shopId: new mongoose_1.default.Types.ObjectId(shopId),
                    },
                },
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
            sellingPrice: (0, models_1.resolveProductPriceForShop)(p, shopId),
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
        const shopId = resolveShopId(req);
        const result = await (0, posService_1.createCounterSale)({
            organizationId: req.scope.organizationId,
            shopId,
            userId: req.user.id,
            userRole: req.user.role,
            ...req.body,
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
        else if (req.query.shopId) {
            filter.shopId = req.query.shopId;
        }
        if (req.query.status)
            filter.status = req.query.status;
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search).trim()), 'i');
            filter.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
        }
        const [sales, total] = await Promise.all([
            models_1.Sale.find(filter)
                .populate('shopId', 'name code')
                .populate('createdBy', 'name')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Sale.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, sales, 'Sales fetched', 200, {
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
async function getSaleDetail(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
        };
        if (req.scope.shopId)
            filter.shopId = req.scope.shopId;
        const sale = await models_1.Sale.findOne(filter).populate('shopId', 'name code address phone').lean();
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
        const existing = await models_1.Sale.findOne(saleFilter).lean();
        if (!existing)
            return next(new apiResponse_1.AppError('Sale not found', 404, 'SALE_NOT_FOUND'));
        const reversed = await (0, posService_1.cancelOrReturnSale)({
            organizationId: req.scope.organizationId,
            shopId: String(existing.shopId),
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
        filter.customerId = req.user.customerId || '__NONE__';
    }
    else if (req.scope.shopId) {
        filter.shopId = req.scope.shopId;
    }
    return filter;
}
async function getInvoiceJson(req, res, next) {
    try {
        const invoice = await models_1.Invoice.findOne(buildInvoiceScopeFilter(req)).populate('shopId', 'name code address phone').lean();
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
        const [shop, settings] = await Promise.all([
            models_1.Shop.findById(invoice.shopId).lean(),
            models_1.BusinessSettings.findOne({ organizationId: invoice.organizationId }).lean(),
        ]);
        const pdf = await (0, pdfGenerator_1.buildInvoicePdfBuffer)(invoice, shop?.name || 'Suddhanta Dairy Shop', shop?.address || '', shop?.phone || '', settings);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=${invoice.invoiceNumber}.pdf`);
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
