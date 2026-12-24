"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.addressSchema = exports.collectPaymentSchema = exports.createCustomerSchema = void 0;
exports.listCustomers = listCustomers;
exports.createShopCustomer = createShopCustomer;
exports.getCustomerLedger = getCustomerLedger;
exports.collectCustomerPayment = collectCustomerPayment;
exports.downloadLedgerPdf = downloadLedgerPdf;
exports.downloadAllCustomersLedgerPdf = downloadAllCustomersLedgerPdf;
exports.deleteCustomerLedgerEntry = deleteCustomerLedgerEntry;
exports.deleteShopCustomer = deleteShopCustomer;
exports.getMyAddresses = getMyAddresses;
exports.createMyAddress = createMyAddress;
exports.deleteMyAddress = deleteMyAddress;
exports.getMyPayments = getMyPayments;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const customerLedgerService_1 = require("../services/customerLedgerService");
const galaService_1 = require("../services/galaService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const pdfGenerator_1 = require("../utils/pdfGenerator");
const transaction_1 = require("../utils/transaction");
exports.createCustomerSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2),
    phone: zod_1.z.string().trim().refine((v) => {
        const digits = v.replace(/\D/g, '');
        return digits.length >= 10 && digits.length <= 15;
    }, 'Enter a valid mobile number (at least 10 digits)'),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    address: zod_1.z.string().optional().default(''),
    locationType: zod_1.z.enum(['SHOP', 'PLANT']).nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    plantId: zod_1.z.string().nullable().optional(),
    openingBalance: zod_1.z.coerce.number().min(0).optional().default(0),
    creditLimit: zod_1.z.coerce.number().min(0).optional().default(5000),
    dueDate: zod_1.z.string().nullable().optional().default(null),
});
exports.collectPaymentSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['SHOP', 'PLANT']).nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    plantId: zod_1.z.string().nullable().optional(),
    idempotencyKey: zod_1.z.string().optional(),
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'UPI']),
    paymentType: zod_1.z.enum(['PAYMENT', 'ADVANCE']).optional().default('PAYMENT'),
    note: zod_1.z.string().optional().default(''),
});
exports.addressSchema = zod_1.z.object({
    label: zod_1.z.string().default('Home'),
    fullName: zod_1.z.string().trim().min(2),
    phone: apiResponse_1.phoneZodSchema,
    line1: zod_1.z.string().min(3),
    line2: zod_1.z.string().optional().default(''),
    landmark: zod_1.z.string().optional().default(''),
    city: zod_1.z.string().min(2),
    state: zod_1.z.string().min(2),
    pincode: zod_1.z.string().min(4),
    isDefault: zod_1.z.boolean().optional().default(false),
});
function resolveLedgerLocation(req) {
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
async function assertLocationBelongsToOrg(organizationId, loc) {
    if (loc.locationType === 'PLANT') {
        const plant = await models_1.Plant.findOne({ _id: loc.plantId, organizationId, isDeleted: false }).select('_id').lean();
        if (!plant)
            throw new apiResponse_1.AppError('Plant not found for this organization', 404, 'PLANT_NOT_FOUND');
        return;
    }
    const shop = await models_1.Shop.findOne({ _id: loc.shopId, organizationId, isDeleted: false }).select('_id').lean();
    if (!shop) {
        throw new apiResponse_1.AppError('Shop not found for this organization', 404, 'SHOP_NOT_FOUND');
    }
}
async function listCustomers(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId, isActive: { $ne: false } };
        const isPlantRole = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF;
        const isShopRole = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF;
        const plantId = isPlantRole ? req.scope.plantId : (req.query.plantId || null);
        const shopId = isShopRole ? req.scope.shopId : (req.query.shopId || null);
        if (isPlantRole) {
            filter['plantAccounts.plantId'] = req.scope.plantId;
        }
        else if (isShopRole) {
            filter['shopAccounts.shopId'] = req.scope.shopId;
        }
        else if (plantId) {
            filter['plantAccounts.plantId'] = plantId;
        }
        else if (shopId) {
            filter['shopAccounts.shopId'] = shopId;
        }
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search)), 'i');
            filter.$and = [{ $or: [{ name: rx }, { phone: rx }, { email: rx }] }];
        }
        const [customers, total] = await Promise.all([
            models_1.Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
            models_1.Customer.countDocuments(filter),
        ]);
        const enriched = customers.map((c) => {
            const plantAcc = plantId
                ? (c.plantAccounts || []).find((a) => String(a.plantId) === String(plantId))
                : null;
            const shopAcc = !plantId && shopId
                ? (c.shopAccounts || []).find((a) => String(a.shopId) === String(shopId))
                : null;
            const activeAcc = plantAcc || shopAcc;
            const totalOutstanding = (plantId || shopId)
                ? (activeAcc ? activeAcc.currentOutstanding : 0)
                : [...(c.shopAccounts || []), ...(c.plantAccounts || [])].reduce((s, a) => s + a.currentOutstanding, 0);
            return {
                ...c,
                ...(isShopRole ? { shopAccounts: shopAcc ? [shopAcc] : [], plantAccounts: [] } : {}),
                ...(isPlantRole ? { plantAccounts: plantAcc ? [plantAcc] : [], shopAccounts: [] } : {}),
                shopAccount: activeAcc || null,
                outstandingBalance: totalOutstanding,
                dueBalance: Number(Math.max(0, totalOutstanding).toFixed(2)),
                advanceBalance: Number(Math.max(0, -totalOutstanding).toFixed(2)),
            };
        });
        return (0, apiResponse_1.sendSuccess)(res, enriched, 'Customers fetched', 200, {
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
async function createShopCustomer(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            await assertLocationBelongsToOrg(req.scope.organizationId, loc);
        }
        const { name, phone, email, address, openingBalance, creditLimit, dueDate } = req.body;
        const normalizedPhone = (0, apiResponse_1.normalizePhone)(phone);
        const phoneRegex = (0, apiResponse_1.buildPhoneMatchRegex)(phone);
        const customerResult = await (0, transaction_1.runInTransaction)(async (session) => {
            const existing = await models_1.Customer.findOne({
                organizationId: req.scope.organizationId,
                phone: phoneRegex,
            }).session(session || null);
            const locLabel = isPlant ? 'plant' : 'shop';
            if (existing) {
                if (!Array.isArray(existing.plantAccounts))
                    existing.plantAccounts = [];
                if (!Array.isArray(existing.shopAccounts))
                    existing.shopAccounts = [];
                const accArr = isPlant ? existing.plantAccounts : existing.shopAccounts;
                const existingAccIdx = accArr.findIndex((a) => String(isPlant ? a.plantId : a.shopId) === String(isPlant ? loc.plantId : loc.shopId));
                if (existing.isActive !== false) {
                    if (existingAccIdx !== -1) {
                        throw new apiResponse_1.AppError(`Customer "${existing.name}" is already added to this ${locLabel} with mobile number (${normalizedPhone}).`, 409, 'DUPLICATE_CUSTOMER_PHONE');
                    }
                    if (!existing.userId) {
                        throw new apiResponse_1.AppError(`Customer "${existing.name}" is already registered with mobile number (${normalizedPhone}).`, 409, 'DUPLICATE_CUSTOMER_PHONE');
                    }
                    accArr.push({
                        ...(isPlant ? { plantId: new mongoose_1.default.Types.ObjectId(loc.plantId) } : { shopId: new mongoose_1.default.Types.ObjectId(loc.shopId) }),
                        openingBalance: openingBalance || 0,
                        currentOutstanding: 0,
                        creditLimit: creditLimit ?? 5000,
                        dueDate: dueDate ? new Date(dueDate) : null,
                        lastPaymentDate: null,
                    });
                    if (!existing.address && address.trim())
                        existing.address = address.trim();
                    await existing.save(session ? { session } : undefined);
                }
                else {
                    existing.isActive = true;
                    existing.name = name.trim();
                    existing.phone = normalizedPhone;
                    if (email.trim())
                        existing.email = email.trim();
                    if (address.trim())
                        existing.address = address.trim();
                    if (existingAccIdx === -1) {
                        accArr.push({
                            ...(isPlant ? { plantId: new mongoose_1.default.Types.ObjectId(loc.plantId) } : { shopId: new mongoose_1.default.Types.ObjectId(loc.shopId) }),
                            openingBalance: openingBalance || 0,
                            currentOutstanding: 0,
                            creditLimit: creditLimit ?? 5000,
                            dueDate: dueDate ? new Date(dueDate) : null,
                            lastPaymentDate: null,
                        });
                    }
                    else {
                        accArr[existingAccIdx].openingBalance = openingBalance || 0;
                        accArr[existingAccIdx].creditLimit = creditLimit ?? 5000;
                        accArr[existingAccIdx].dueDate = dueDate ? new Date(dueDate) : null;
                    }
                    await existing.save(session ? { session } : undefined);
                }
                if (openingBalance > 0) {
                    await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                        organizationId: req.scope.organizationId,
                        locationType: loc.locationType,
                        shopId: loc.shopId,
                        plantId: loc.plantId,
                        customerId: String(existing._id),
                        idempotencyKey: `OPENING:${loc.locationType}:${loc.plantId || loc.shopId}:${existing._id}:${Date.now()}`,
                        entryType: 'OPENING',
                        referenceType: 'OPENING_BALANCE',
                        debitAmount: openingBalance,
                        note: 'Opening Balance',
                        createdBy: req.user.id,
                    }, session);
                }
                const linked = await models_1.Customer.findById(existing._id).session(session || null);
                return { customer: linked, linkedExisting: true };
            }
            const [created] = await models_1.Customer.create([
                {
                    organizationId: req.scope.organizationId,
                    createdByShopId: loc.shopId,
                    createdByPlantId: loc.plantId,
                    name: name.trim(),
                    phone: normalizedPhone,
                    email: email.trim(),
                    address: address.trim(),
                    shopAccounts: isPlant
                        ? []
                        : [
                            {
                                shopId: new mongoose_1.default.Types.ObjectId(loc.shopId),
                                openingBalance: openingBalance || 0,
                                currentOutstanding: 0,
                                creditLimit: creditLimit ?? 5000,
                                dueDate: dueDate ? new Date(dueDate) : null,
                                lastPaymentDate: null,
                            },
                        ],
                    plantAccounts: isPlant
                        ? [
                            {
                                plantId: new mongoose_1.default.Types.ObjectId(loc.plantId),
                                openingBalance: openingBalance || 0,
                                currentOutstanding: 0,
                                creditLimit: creditLimit ?? 5000,
                                dueDate: dueDate ? new Date(dueDate) : null,
                                lastPaymentDate: null,
                            },
                        ]
                        : [],
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            if (openingBalance > 0) {
                await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    shopId: loc.shopId,
                    plantId: loc.plantId,
                    customerId: String(created._id),
                    idempotencyKey: `OPENING:${loc.locationType}:${loc.plantId || loc.shopId}:${created._id}`,
                    entryType: 'OPENING',
                    referenceType: 'OPENING_BALANCE',
                    debitAmount: openingBalance,
                    note: 'Opening Balance',
                    createdBy: req.user.id,
                }, session);
            }
            const doc = await models_1.Customer.findById(created._id).session(session || null);
            return { customer: doc, linkedExisting: false };
        });
        return (0, apiResponse_1.sendSuccess)(res, customerResult.customer, customerResult.linkedExisting ? `Existing customer linked to ${isPlant ? 'plant' : 'shop'} ledger` : 'Customer created', 201);
    }
    catch (err) {
        next(err);
    }
}
async function findScopedCustomer(organizationId, customerId, req, loc) {
    const query = {
        _id: customerId,
        organizationId,
        isActive: { $ne: false },
    };
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        query['shopAccounts.shopId'] = loc.shopId;
    }
    else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        query['plantAccounts.plantId'] = loc.plantId;
    }
    return models_1.Customer.findOne(query).lean();
}
async function fetchCustomerPurchaseAndLedgerHistory({ organizationId, loc, customer, startDate, endDate, sortAsc = false }) {
    const isPlant = loc.locationType === 'PLANT';
    const locObjId = new mongoose_1.default.Types.ObjectId(String(isPlant ? loc.plantId : loc.shopId));
    const dateFilter = {};
    if (startDate) {
        const s = new Date(`${String(startDate).slice(0, 10)}T00:00:00.000+05:30`);
        if (!Number.isNaN(s.getTime()))
            dateFilter.$gte = s;
    }
    if (endDate) {
        const e = new Date(`${String(endDate).slice(0, 10)}T23:59:59.999+05:30`);
        if (!Number.isNaN(e.getTime()))
            dateFilter.$lte = e;
    }
    const hasDateFilter = Object.keys(dateFilter).length > 0;
    const phoneDigits = String(customer.phone || '').replace(/\D/g, '');
    const phoneRegex = phoneDigits.length >= 10 ? (0, apiResponse_1.buildPhoneMatchRegex)(customer.phone) : null;
    const saleMatch = {
        organizationId,
        ...(isPlant ? { plantId: locObjId } : { shopId: locObjId }),
        status: 'COMPLETED',
        $or: [
            { customerId: customer._id },
            ...(phoneRegex ? [{ customerId: null, customerPhone: phoneRegex }] : []),
        ],
        ...(hasDateFilter ? { createdAt: dateFilter } : {}),
    };
    const orderMatch = {
        organizationId,
        customerId: customer._id,
        ...(isPlant ? { assignedPlantId: locObjId } : { assignedShopId: locObjId }),
        orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
        ...(hasDateFilter ? { createdAt: dateFilter } : {}),
    };
    const sortDir = sortAsc ? 1 : -1;
    const [entries, sales, orders] = await Promise.all([
        models_1.CustomerLedger.find({
            organizationId,
            ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
            customerId: customer._id,
            ...(hasDateFilter ? { createdAt: dateFilter } : {}),
        })
            .sort({ createdAt: sortDir })
            .lean(),
        models_1.Sale.find(saleMatch).sort({ createdAt: sortDir }).lean(),
        models_1.Order.find(orderMatch).sort({ createdAt: sortDir }).lean(),
    ]);
    const saleIds = sales.map((s) => s._id);
    const orderIds = orders.map((o) => o._id);
    const [saleItems, orderItems] = await Promise.all([
        saleIds.length ? models_1.SaleItem.find({ saleId: { $in: saleIds } }).lean() : Promise.resolve([]),
        orderIds.length ? models_1.OrderItem.find({ orderId: { $in: orderIds } }).lean() : Promise.resolve([]),
    ]);
    const saleItemsMap = new Map();
    const productAggMap = new Map();
    const accumulateProduct = (it, refKey) => {
        const pid = String(it.productId || it.productName);
        const cur = productAggMap.get(pid) || {
            productId: pid,
            productName: it.productName,
            unit: it.unit || '',
            totalQuantity: 0,
            totalAmount: 0,
            refs: new Set(),
        };
        cur.totalQuantity = Number((cur.totalQuantity + Number(it.quantity || 0)).toFixed(2));
        cur.totalAmount = Number((cur.totalAmount + Number(it.totalAmount || 0)).toFixed(2));
        cur.refs.add(refKey);
        productAggMap.set(pid, cur);
    };
    for (const it of saleItems) {
        const key = String(it.saleId);
        const list = saleItemsMap.get(key) || [];
        list.push({
            productName: it.productName,
            unit: it.unit || '',
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            totalAmount: it.totalAmount,
        });
        saleItemsMap.set(key, list);
        accumulateProduct(it, `SALE:${key}`);
    }
    const orderItemsMap = new Map();
    for (const it of orderItems) {
        const key = String(it.orderId);
        const list = orderItemsMap.get(key) || [];
        list.push({
            productName: it.productName,
            unit: it.unit || '',
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            totalAmount: it.totalAmount,
        });
        orderItemsMap.set(key, list);
        accumulateProduct(it, `ORD:${key}`);
    }
    const productSummary = [...productAggMap.values()]
        .map(({ refs, ...rest }) => ({ ...rest, billsCount: refs.size }))
        .sort((a, b) => b.totalAmount - a.totalAmount);
    const purchaseHistory = [
        ...sales.map((s) => {
            const items = saleItemsMap.get(String(s._id)) || [];
            return {
                id: String(s._id),
                source: 'POS',
                date: s.createdAt,
                referenceNumber: s.invoiceNumber,
                paymentMethod: s.paymentMethod,
                totalAmount: s.totalAmount,
                paidAmount: s.paidAmount,
                creditAmount: s.creditAmount,
                items,
                itemsSummaryText: items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join(', '),
            };
        }),
        ...orders.map((o) => {
            const items = orderItemsMap.get(String(o._id)) || [];
            return {
                id: String(o._id),
                source: 'ONLINE',
                date: o.createdAt,
                referenceNumber: o.orderNumber,
                paymentMethod: `${o.paymentMethod} (${o.paymentStatus})`,
                totalAmount: o.totalAmount,
                paidAmount: ['PAID', 'VERIFIED'].includes(o.paymentStatus) ? o.totalAmount : 0,
                creditAmount: 0,
                items,
                itemsSummaryText: items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join(', '),
            };
        }),
    ].sort((a, b) => (sortAsc ? 1 : -1) * (new Date(a.date).getTime() - new Date(b.date).getTime()));
    const enrichedEntries = entries.map((e) => {
        if (e.referenceType === 'SALE' && e.referenceId) {
            const items = saleItemsMap.get(String(e.referenceId)) || [];
            return {
                ...e,
                items,
                itemsSummaryText: items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join(', '),
            };
        }
        return e;
    });
    return { entries: enrichedEntries, productSummary, purchaseHistory };
}
async function getCustomerLedger(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        const customer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, loc);
        if (!customer)
            return next(new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));
        const shopAccount = (isPlant
            ? (customer.plantAccounts || []).find((a) => String(a.plantId) === String(loc.plantId))
            : (customer.shopAccounts || []).find((a) => String(a.shopId) === String(loc.shopId))) || {
            ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
            openingBalance: 0,
            currentOutstanding: 0,
            creditLimit: 5000,
            dueDate: null,
            lastPaymentDate: null,
        };
        const safeCustomer = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF
            ? { ...customer, shopAccounts: (customer.shopAccounts || []).filter((a) => String(a.shopId) === String(loc.shopId)), plantAccounts: [] }
            : req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF
                ? { ...customer, plantAccounts: (customer.plantAccounts || []).filter((a) => String(a.plantId) === String(loc.plantId)), shopAccounts: [] }
                : customer;
        const { entries, productSummary, purchaseHistory } = await fetchCustomerPurchaseAndLedgerHistory({
            organizationId: req.scope.organizationId,
            loc,
            customer,
            startDate: req.query.startDate,
            endDate: req.query.endDate,
            sortAsc: false,
        });
        const totalPurchase = Number(entries.reduce((s, e) => {
            if (e.entryType === 'SALE_CREDIT' || e.entryType === 'OPENING')
                return s + e.debitAmount;
            if (e.entryType === 'RETURN_CREDIT')
                return s - e.creditAmount;
            if (e.entryType === 'ADJUSTMENT' && e.debitAmount > 0)
                return s + e.debitAmount;
            return s;
        }, 0).toFixed(2));
        const totalPaid = Number(entries.reduce((s, e) => {
            if (e.entryType === 'PAYMENT')
                return s + e.creditAmount;
            if (e.entryType === 'ADJUSTMENT' && e.creditAmount > 0)
                return s + e.creditAmount;
            return s;
        }, 0).toFixed(2));
        const totalBillsValue = Number(purchaseHistory.reduce((s, p) => s + Number(p.totalAmount || 0), 0).toFixed(2));
        return (0, apiResponse_1.sendSuccess)(res, {
            customer: safeCustomer,
            shopAccount,
            summary: {
                totalPurchase,
                totalPaid,
                totalBillsValue,
                totalBillsCount: purchaseHistory.length,
                outstanding: shopAccount.currentOutstanding,
                dueBalance: Number(Math.max(0, shopAccount.currentOutstanding || 0).toFixed(2)),
                advanceBalance: Number(Math.max(0, -(shopAccount.currentOutstanding || 0)).toFixed(2)),
            },
            productSummary,
            purchaseHistory,
            entries,
        });
    }
    catch (err) {
        next(err);
    }
}
async function collectCustomerPayment(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            await assertLocationBelongsToOrg(req.scope.organizationId, loc);
        }
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, loc);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError(`Customer not found for this ${isPlant ? 'plant' : 'shop'}`, 404, 'CUSTOMER_NOT_FOUND'));
        const { amount, paymentMethod, paymentType, note, idempotencyKey } = req.body;
        const locId = isPlant ? loc.plantId : loc.shopId;
        const resolvedIdempKey = idempotencyKey
            ? (isPlant && !String(idempotencyKey).startsWith('PLANT:') ? `PLANT:${loc.plantId}:${idempotencyKey}` : idempotencyKey)
            : undefined;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (resolvedIdempKey) {
                const existing = await models_1.CustomerLedger.findOne({ ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }), idempotencyKey: resolvedIdempKey }).session(session || null);
                if (existing)
                    return { ledger: existing, duplicatePrevented: true };
            }
            const freshCustomer = await models_1.Customer.findById(req.params.id).session(session || null).lean();
            const locAcc = isPlant
                ? freshCustomer?.plantAccounts?.find((a) => String(a.plantId) === String(loc.plantId))
                : freshCustomer?.shopAccounts?.find((a) => String(a.shopId) === String(loc.shopId));
            const outstanding = Number((locAcc?.currentOutstanding || 0).toFixed(2));
            const isAdvanceDeposit = paymentType === 'ADVANCE' || outstanding <= 0 || amount > outstanding + 0.01;
            const resolvedNote = (note || '').trim() ||
                (isAdvanceDeposit
                    ? `Advance / Pre-payment (${paymentMethod})`
                    : `Credit payment received (${paymentMethod})`);
            const ledger = await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                shopId: loc.shopId,
                plantId: loc.plantId,
                customerId: String(req.params.id),
                idempotencyKey: resolvedIdempKey,
                entryType: 'PAYMENT',
                referenceType: 'CUSTOMER_PAYMENT',
                creditAmount: amount,
                paymentMethod,
                note: resolvedNote,
                createdBy: req.user.id,
            }, session);
            const galaType = paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
            await models_1.Payment.create([
                {
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    shopId: loc.shopId,
                    plantId: loc.plantId,
                    referenceType: 'CUSTOMER_LEDGER',
                    referenceId: ledger._id,
                    idempotencyKey: resolvedIdempKey ? `PAY:${locId}:${resolvedIdempKey}` : undefined,
                    customerId: req.params.id,
                    paymentMethod,
                    direction: 'IN',
                    amount,
                    status: 'COMPLETED',
                    galaType,
                    collectedBy: req.user.id,
                    notes: resolvedNote,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                shopId: loc.shopId,
                plantId: loc.plantId,
                accountType: galaType,
                idempotencyKey: resolvedIdempKey ? `GALA:${locId}:${resolvedIdempKey}` : undefined,
                transactionType: 'CUSTOMER_PAYMENT_IN',
                direction: 'IN',
                amount,
                referenceType: 'CUSTOMER_LEDGER',
                referenceId: String(ledger._id),
                reason: `${isAdvanceDeposit ? 'Customer advance' : 'Customer payment'} collected (${paymentMethod})`,
                createdBy: req.user.id,
            }, session);
            return { ledger, duplicatePrevented: false };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Customer payment collected and Gala updated', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function downloadLedgerPdf(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        const [customer, locDoc] = await Promise.all([
            findScopedCustomer(req.scope.organizationId, req.params.id, req, loc),
            isPlant ? models_1.Plant.findById(loc.plantId).lean() : models_1.Shop.findById(loc.shopId).lean(),
        ]);
        if (!customer)
            return next(new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));
        const { entries, productSummary, purchaseHistory } = await fetchCustomerPurchaseAndLedgerHistory({
            organizationId: req.scope.organizationId,
            loc,
            customer,
            startDate: req.query.startDate,
            endDate: req.query.endDate,
            sortAsc: true,
        });
        const acc = isPlant
            ? (customer.plantAccounts || []).find((a) => String(a.plantId) === String(loc.plantId))
            : (customer.shopAccounts || []).find((a) => String(a.shopId) === String(loc.shopId));
        const periodLabel = req.query.startDate || req.query.endDate
            ? `${req.query.startDate || 'Start'} to ${req.query.endDate || 'Today'}`
            : 'All Recorded Dates';
        const totalPaid = Number(entries.reduce((s, e) => {
            if (e.entryType === 'PAYMENT')
                return s + Number(e.creditAmount || 0);
            return s;
        }, 0).toFixed(2));
        const pdf = await (0, pdfGenerator_1.buildLedgerStatementPdfBuffer)({
            shopName: locDoc?.name || (isPlant ? 'Suddhanta Dairy Plant' : 'Suddhanta Dairy Shop'),
            customerName: customer.name,
            customerPhone: customer.phone,
            outstanding: acc?.currentOutstanding || 0,
            totalPaid,
            periodLabel,
            productSummary,
            purchaseHistory,
            entries,
        });
        const safePhone = String(customer.phone || customer._id).replace(/[^a-zA-Z0-9._-]/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="ledger-${safePhone}.pdf"`);
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
async function downloadAllCustomersLedgerPdf(req, res, next) {
    try {
        const isPlantRole = req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF;
        const isShopRole = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF;
        const plantId = isPlantRole ? req.scope.plantId : (req.query.plantId || null);
        const shopId = isShopRole ? req.scope.shopId : (req.query.shopId || null);
        const filter = { organizationId: req.scope.organizationId, isActive: { $ne: false } };
        if (isPlantRole) {
            filter['plantAccounts.plantId'] = req.scope.plantId;
        }
        else if (isShopRole) {
            filter['shopAccounts.shopId'] = req.scope.shopId;
        }
        else if (plantId) {
            filter['plantAccounts.plantId'] = plantId;
        }
        else if (shopId) {
            filter['shopAccounts.shopId'] = shopId;
        }
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search).trim()), 'i');
            filter.$and = [{ $or: [{ name: rx }, { phone: rx }, { email: rx }] }];
        }
        const startDate = req.query.startDate ? String(req.query.startDate).slice(0, 10) : '';
        const endDate = req.query.endDate ? String(req.query.endDate).slice(0, 10) : '';
        const ledgerDateFilter = {};
        if (startDate) {
            const s = new Date(`${startDate}T00:00:00.000+05:30`);
            if (!Number.isNaN(s.getTime()))
                ledgerDateFilter.$gte = s;
        }
        if (endDate) {
            const e = new Date(`${endDate}T23:59:59.999+05:30`);
            if (!Number.isNaN(e.getTime()))
                ledgerDateFilter.$lte = e;
        }
        const ledgerFilter = {
            organizationId: req.scope.organizationId,
            ...(Object.keys(ledgerDateFilter).length > 0 ? { createdAt: ledgerDateFilter } : {}),
        };
        if (plantId) {
            ledgerFilter.plantId = new mongoose_1.default.Types.ObjectId(String(plantId));
        }
        else if (shopId) {
            ledgerFilter.shopId = new mongoose_1.default.Types.ObjectId(String(shopId));
        }
        const hasLedgerDate = Object.keys(ledgerDateFilter).length > 0;
        const saleMatch = {
            organizationId: req.scope.organizationId,
            status: 'COMPLETED',
            ...(hasLedgerDate ? { createdAt: ledgerDateFilter } : {}),
            ...(plantId ? { plantId: new mongoose_1.default.Types.ObjectId(String(plantId)) } : {}),
            ...(!plantId && shopId ? { shopId: new mongoose_1.default.Types.ObjectId(String(shopId)) } : {}),
        };
        const orderMatch = {
            organizationId: req.scope.organizationId,
            orderStatus: { $nin: [constants_1.ORDER_STATUS.CANCELLED, constants_1.ORDER_STATUS.REJECTED] },
            ...(hasLedgerDate ? { createdAt: ledgerDateFilter } : {}),
            ...(plantId ? { assignedPlantId: new mongoose_1.default.Types.ObjectId(String(plantId)) } : {}),
            ...(!plantId && shopId ? { assignedShopId: new mongoose_1.default.Types.ObjectId(String(shopId)) } : {}),
        };
        const [customers, ledgerAgg, orgDoc, locDoc] = await Promise.all([
            models_1.Customer.find(filter).sort({ name: 1 }).lean(),
            models_1.CustomerLedger.aggregate([
                { $match: ledgerFilter },
                {
                    $group: {
                        _id: '$customerId',
                        totalPurchase: {
                            $sum: {
                                $cond: [
                                    { $in: ['$entryType', ['SALE_CREDIT', 'OPENING']] },
                                    '$debitAmount',
                                    0,
                                ],
                            },
                        },
                        totalPaid: {
                            $sum: {
                                $cond: [{ $eq: ['$entryType', 'PAYMENT'] }, '$creditAmount', 0],
                            },
                        },
                    },
                },
            ]),
            models_1.Organization.findById(req.scope.organizationId).select('name').lean().catch(() => null),
            plantId
                ? models_1.Plant.findById(plantId).select('name').lean().catch(() => null)
                : shopId
                    ? models_1.Shop.findById(shopId).select('name').lean().catch(() => null)
                    : Promise.resolve(null),
        ]);
        const customerIds = customers.map((c) => c._id);
        const [sales, orders] = customerIds.length
            ? await Promise.all([
                models_1.Sale.find({ ...saleMatch, customerId: { $in: customerIds } })
                    .select('_id customerId totalAmount')
                    .lean(),
                models_1.Order.find({ ...orderMatch, customerId: { $in: customerIds } })
                    .select('_id customerId totalAmount')
                    .lean(),
            ])
            : [[], []];
        const saleIds = sales.map((s) => s._id);
        const orderIds = orders.map((o) => o._id);
        const [saleItems, orderItems] = await Promise.all([
            saleIds.length
                ? models_1.SaleItem.find({ saleId: { $in: saleIds } })
                    .select('saleId productId productName unit quantity totalAmount')
                    .lean()
                : Promise.resolve([]),
            orderIds.length
                ? models_1.OrderItem.find({ orderId: { $in: orderIds } })
                    .select('orderId productId productName unit quantity totalAmount')
                    .lean()
                : Promise.resolve([]),
        ]);
        const saleToCust = new Map(sales.map((s) => [String(s._id), String(s.customerId)]));
        const orderToCust = new Map(orders.map((o) => [String(o._id), String(o.customerId)]));
        const custPurchaseTotalMap = new Map();
        const custProductsMap = new Map();
        const addBillTotal = (cid, amt) => {
            if (!cid)
                return;
            custPurchaseTotalMap.set(cid, Number(((custPurchaseTotalMap.get(cid) || 0) + Number(amt || 0)).toFixed(2)));
        };
        for (const s of sales)
            addBillTotal(String(s.customerId), s.totalAmount);
        for (const o of orders)
            addBillTotal(String(o.customerId), o.totalAmount);
        const addProductForCust = (cid, it) => {
            if (!cid)
                return;
            let pMap = custProductsMap.get(cid);
            if (!pMap) {
                pMap = new Map();
                custProductsMap.set(cid, pMap);
            }
            const pid = String(it.productId || it.productName);
            const cur = pMap.get(pid) || {
                productName: it.productName || 'Product',
                unit: it.unit || '',
                totalQuantity: 0,
                totalAmount: 0,
            };
            cur.totalQuantity = Number((cur.totalQuantity + Number(it.quantity || 0)).toFixed(2));
            cur.totalAmount = Number((cur.totalAmount + Number(it.totalAmount || 0)).toFixed(2));
            pMap.set(pid, cur);
        };
        for (const it of saleItems)
            addProductForCust(saleToCust.get(String(it.saleId)), it);
        for (const it of orderItems)
            addProductForCust(orderToCust.get(String(it.orderId)), it);
        const statsMap = new Map(ledgerAgg.map((r) => [String(r._id), r]));
        const rows = customers
            .map((c) => {
                const cid = String(c._id);
                const plantAcc = plantId
                    ? (c.plantAccounts || []).find((a) => String(a.plantId) === String(plantId))
                    : null;
                const shopAcc = !plantId && shopId
                    ? (c.shopAccounts || []).find((a) => String(a.shopId) === String(shopId))
                    : null;
                const activeAcc = plantAcc || shopAcc;
                const outstanding = (plantId || shopId)
                    ? Number(activeAcc?.currentOutstanding || 0)
                    : [...(c.shopAccounts || []), ...(c.plantAccounts || [])].reduce((s, a) => s + Number(a.currentOutstanding || 0), 0);
                const creditLimit = activeAcc
                    ? Number(activeAcc.creditLimit || 0)
                    : Number(c.shopAccounts?.[0]?.creditLimit || c.plantAccounts?.[0]?.creditLimit || 5000);
                const st = statsMap.get(cid);
                const ledgerPurchase = Number((st?.totalPurchase || 0).toFixed(2));
                const billsPurchase = Number((custPurchaseTotalMap.get(cid) || 0).toFixed(2));
                const totalPurchase = billsPurchase > 0 ? Math.max(billsPurchase, ledgerPurchase) : ledgerPurchase;
                const pMap = custProductsMap.get(cid);
                const productsText = pMap
                    ? [...pMap.values()]
                        .sort((a, b) => b.totalAmount - a.totalAmount)
                        .map((p) => `${p.productName} (${p.totalQuantity} ${p.unit})`.trim())
                        .join(', ')
                    : '';
                return {
                    name: c.name,
                    phone: c.phone,
                    creditLimit,
                    productsText,
                    totalPurchase: Number(totalPurchase.toFixed(2)),
                    totalPaid: Number((st?.totalPaid || 0).toFixed(2)),
                    outstanding: Number(outstanding.toFixed(2)),
                };
            })
            .sort((a, b) => {
                if (b.totalPurchase !== a.totalPurchase)
                    return b.totalPurchase - a.totalPurchase;
                if (b.outstanding !== a.outstanding)
                    return b.outstanding - a.outstanding;
                return String(a.name || '').localeCompare(String(b.name || ''));
            });
        const periodLabel = startDate || endDate
            ? `${startDate || 'Start'} to ${endDate || 'Today'}`
            : 'All Recorded Dates';
        const pdf = await (0, pdfGenerator_1.buildAllCustomersLedgerPdfBuffer)({
            orgName: orgDoc?.name ? String(orgDoc.name).toUpperCase() : 'SUDDHANTA DAIRY',
            locationName: locDoc?.name || (plantId ? 'Plant' : shopId ? 'Shop' : 'All Locations'),
            periodLabel,
            customers: rows,
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="all-customers-ledger.pdf"');
        return res.send(pdf);
    }
    catch (err) {
        next(err);
    }
}
async function deleteCustomerLedgerEntry(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, loc);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError(`Customer not found for this ${isPlant ? 'plant' : 'shop'}`, 404, 'CUSTOMER_NOT_FOUND'));
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            const entry = await models_1.CustomerLedger.findOne({
                _id: req.params.entryId,
                organizationId: req.scope.organizationId,
                ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
                customerId: req.params.id,
            }).session(session || null);
            if (!entry) {
                throw new apiResponse_1.AppError('Ledger entry not found', 404, 'LEDGER_ENTRY_NOT_FOUND');
            }
            if (entry.entryType === 'SALE_CREDIT' || entry.entryType === 'RETURN_CREDIT') {
                throw new apiResponse_1.AppError('POS invoice entries cannot be deleted here. Please cancel or return the bill from Counter Sales so stock and accounts reverse properly.', 400, 'SALE_ENTRY_PROTECTED');
            }
            if (entry.entryType === 'PAYMENT' && entry.creditAmount > 0) {
                const galaType = entry.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType: loc.locationType,
                    shopId: loc.shopId,
                    plantId: loc.plantId,
                    accountType: galaType,
                    idempotencyKey: `REVERSAL:LEDGER_ENTRY:${entry._id}`,
                    transactionType: 'REVERSAL',
                    direction: 'OUT',
                    amount: entry.creditAmount,
                    referenceType: 'CUSTOMER_LEDGER',
                    referenceId: String(entry._id),
                    reason: `Reversed deleted customer entry (${scopedCustomer.name}): ${entry.note || entry.paymentMethod}`,
                    createdBy: req.user.id,
                }, session);
                await models_1.Payment.updateMany({ organizationId: req.scope.organizationId, referenceType: 'CUSTOMER_LEDGER', referenceId: entry._id, status: 'COMPLETED' }, { $set: { status: 'REFUNDED' } }, session ? { session } : undefined);
            }
            await models_1.CustomerLedger.deleteOne({ _id: entry._id }, session ? { session } : undefined);
            const remaining = await models_1.CustomerLedger.find({
                organizationId: req.scope.organizationId,
                ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
                customerId: req.params.id,
            })
                .sort({ createdAt: 1, _id: 1 })
                .session(session || null);
            let running = 0;
            for (const row of remaining) {
                running = Number((running + (row.debitAmount || 0) - (row.creditAmount || 0)).toFixed(2));
                if (row.balanceAfter !== running) {
                    row.balanceAfter = running;
                    await row.save(session ? { session } : undefined);
                }
            }
            const customerDoc = await models_1.Customer.findById(req.params.id).session(session || null);
            if (customerDoc) {
                const accList = isPlant ? customerDoc.plantAccounts : customerDoc.shopAccounts;
                const idx = (accList || []).findIndex((a) => String(isPlant ? a.plantId : a.shopId) === String(isPlant ? loc.plantId : loc.shopId));
                if (idx !== -1) {
                    accList[idx].currentOutstanding = running;
                    if (entry.entryType === 'OPENING') {
                        accList[idx].openingBalance = 0;
                    }
                    await customerDoc.save(session ? { session } : undefined);
                }
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                shopId: loc.shopId,
                plantId: loc.plantId,
                action: 'DELETE_CUSTOMER_LEDGER_ENTRY',
                entityType: 'CustomerLedger',
                entityId: String(entry._id),
                beforeData: {
                    customerId: entry.customerId,
                    entryType: entry.entryType,
                    debitAmount: entry.debitAmount,
                    creditAmount: entry.creditAmount,
                    note: entry.note,
                },
                afterData: { updatedOutstanding: running },
            }, session);
            return { updatedOutstanding: running };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Ledger entry deleted & balance/Gala updated');
    }
    catch (err) {
        next(err);
    }
}
async function deleteShopCustomer(req, res, next) {
    try {
        const loc = resolveLedgerLocation(req);
        const isPlant = loc.locationType === 'PLANT';
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, loc);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError(`Customer not found for this ${isPlant ? 'plant' : 'shop'}`, 404, 'CUSTOMER_NOT_FOUND'));
        await (0, transaction_1.runInTransaction)(async (session) => {
            const customerDoc = await models_1.Customer.findOne({
                _id: req.params.id,
                organizationId: req.scope.organizationId,
            }).session(session || null);
            if (!customerDoc) {
                throw new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
            }
            const locAcc = isPlant
                ? (customerDoc.plantAccounts || []).find((a) => String(a.plantId) === String(loc.plantId))
                : (customerDoc.shopAccounts || []).find((a) => String(a.shopId) === String(loc.shopId));
            const outstanding = Number((locAcc?.currentOutstanding || 0).toFixed(2));
            if (Math.abs(outstanding) > 0.01) {
                const label = outstanding < 0
                    ? `Advance ₹${Math.abs(outstanding)}`
                    : `Due ₹${outstanding}`;
                throw new apiResponse_1.AppError(`This customer still has a ${label} balance. Please clear or delete the ledger entries to bring the balance to ₹0 first.`, 400, 'NON_ZERO_BALANCE');
            }
            const [hasSales, hasOrders] = await Promise.all([
                models_1.Sale.exists({
                    organizationId: req.scope.organizationId,
                    ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
                    customerId: customerDoc._id,
                }).session(session || null),
                models_1.Order.exists({
                    organizationId: req.scope.organizationId,
                    ...(isPlant ? { assignedPlantId: loc.plantId } : { assignedShopId: loc.shopId }),
                    customerId: customerDoc._id,
                }).session(session || null),
            ]);
            if (isPlant) {
                customerDoc.plantAccounts = (customerDoc.plantAccounts || []).filter((a) => String(a.plantId) !== String(loc.plantId));
            }
            else {
                customerDoc.shopAccounts = (customerDoc.shopAccounts || []).filter((a) => String(a.shopId) !== String(loc.shopId));
            }
            if (!hasSales && !hasOrders) {
                await models_1.CustomerLedger.deleteMany({
                    organizationId: req.scope.organizationId,
                    ...(isPlant ? { plantId: loc.plantId } : { shopId: loc.shopId }),
                    customerId: customerDoc._id,
                }, session ? { session } : undefined);
            }
            const totalRemainingAccounts = (customerDoc.shopAccounts || []).length + (customerDoc.plantAccounts || []).length;
            if (!customerDoc.userId && totalRemainingAccounts === 0 && !hasSales && !hasOrders) {
                await models_1.Customer.deleteOne({ _id: customerDoc._id }, session ? { session } : undefined);
            }
            else {
                if (!customerDoc.userId && totalRemainingAccounts === 0) {
                    customerDoc.isActive = false;
                }
                await customerDoc.save(session ? { session } : undefined);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                shopId: loc.shopId,
                plantId: loc.plantId,
                action: 'DELETE_CUSTOMER_LEDGER',
                entityType: 'Customer',
                entityId: String(customerDoc._id),
                beforeData: { name: customerDoc.name, phone: customerDoc.phone },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, `Customer removed from ${isPlant ? 'plant' : 'shop'} ledger`);
    }
    catch (err) {
        next(err);
    }
}
// ==================== LOGGED-IN ONLINE CUSTOMER PROFILE & ADDRESSES ====================
async function getMyAddresses(req, res, next) {
    try {
        if (!req.user.customerId)
            return next(new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
        const addresses = await models_1.CustomerAddress.find({ customerId: req.user.customerId })
            .sort({ isDefault: -1, createdAt: -1 })
            .lean();
        return (0, apiResponse_1.sendSuccess)(res, addresses);
    }
    catch (err) {
        next(err);
    }
}
async function createMyAddress(req, res, next) {
    try {
        if (!req.user.customerId)
            return next(new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
        if (req.body.isDefault) {
            await models_1.CustomerAddress.updateMany({ customerId: req.user.customerId }, { $set: { isDefault: false } });
        }
        const addr = await models_1.CustomerAddress.create({
            ...req.body,
            organizationId: req.user.organizationId,
            customerId: req.user.customerId,
        });
        return (0, apiResponse_1.sendSuccess)(res, addr, 'Address added', 201);
    }
    catch (err) {
        next(err);
    }
}
async function deleteMyAddress(req, res, next) {
    try {
        if (!req.user.customerId)
            return next(new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
        const deleted = await models_1.CustomerAddress.deleteOne({ _id: req.params.id, customerId: req.user.customerId });
        if (!deleted.deletedCount) {
            return next(new apiResponse_1.AppError('Address not found', 404, 'ADDRESS_NOT_FOUND'));
        }
        return (0, apiResponse_1.sendSuccess)(res, null, 'Address removed');
    }
    catch (err) {
        next(err);
    }
}
async function getMyPayments(req, res, next) {
    try {
        if (!req.user.customerId)
            return next(new apiResponse_1.AppError('Customer profile not found', 404, 'CUSTOMER_NOT_FOUND'));
        const payments = await models_1.Payment.find({
            organizationId: req.user.organizationId,
            customerId: req.user.customerId,
        })
            .sort({ createdAt: -1 })
            .lean();
        return (0, apiResponse_1.sendSuccess)(res, payments);
    }
    catch (err) {
        next(err);
    }
}
