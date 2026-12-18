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
exports.getMyAddresses = getMyAddresses;
exports.createMyAddress = createMyAddress;
exports.deleteMyAddress = deleteMyAddress;
exports.getMyPayments = getMyPayments;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
const models_1 = require("../models");
const customerLedgerService_1 = require("../services/customerLedgerService");
const galaService_1 = require("../services/galaService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const pdfGenerator_1 = require("../utils/pdfGenerator");
const transaction_1 = require("../utils/transaction");
exports.createCustomerSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    phone: zod_1.z.string().min(8),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    address: zod_1.z.string().optional().default(''),
    shopId: zod_1.z.string().optional(),
    openingBalance: zod_1.z.coerce.number().min(0).optional().default(0),
    creditLimit: zod_1.z.coerce.number().min(0).optional().default(5000),
    dueDate: zod_1.z.string().nullable().optional().default(null),
});
exports.collectPaymentSchema = zod_1.z.object({
    shopId: zod_1.z.string().optional(),
    idempotencyKey: zod_1.z.string().optional(),
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'UPI']),
    note: zod_1.z.string().optional().default('Customer credit payment'),
});
exports.addressSchema = zod_1.z.object({
    label: zod_1.z.string().default('Home'),
    fullName: zod_1.z.string().min(2),
    phone: zod_1.z.string().min(8),
    line1: zod_1.z.string().min(3),
    line2: zod_1.z.string().optional().default(''),
    landmark: zod_1.z.string().optional().default(''),
    city: zod_1.z.string().min(2),
    state: zod_1.z.string().min(2),
    pincode: zod_1.z.string().min(4),
    isDefault: zod_1.z.boolean().optional().default(false),
});
function resolveShopIdForLedger(req) {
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
async function listCustomers(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.$or = [
                { createdByShopId: req.scope.shopId },
                { 'shopAccounts.shopId': req.scope.shopId },
            ];
        }
        else if (req.query.shopId) {
            filter.$or = [
                { createdByShopId: req.query.shopId },
                { 'shopAccounts.shopId': req.query.shopId },
            ];
        }
        if (req.query.search) {
            const rx = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.search)), 'i');
            filter.$and = [{ $or: [{ name: rx }, { phone: rx }, { email: rx }] }];
        }
        const [customers, total] = await Promise.all([
            models_1.Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
            models_1.Customer.countDocuments(filter),
        ]);
        const shopId = req.scope.shopId || req.query.shopId || null;
        const isShopRole = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF;
        const enriched = customers.map((c) => {
            const shopAcc = shopId
                ? c.shopAccounts?.find((a) => String(a.shopId) === String(shopId))
                : null;
            const totalOutstanding = shopId
                ? (shopAcc ? shopAcc.currentOutstanding : 0)
                : (c.shopAccounts || []).reduce((s, a) => s + a.currentOutstanding, 0);
            return {
                ...c,
                ...(isShopRole ? { shopAccounts: shopAcc ? [shopAcc] : [] } : {}),
                shopAccount: shopAcc || null,
                outstandingBalance: totalOutstanding,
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
        const shopId = resolveShopIdForLedger(req);
        const { name, phone, email, address, openingBalance, creditLimit, dueDate } = req.body;
        const customer = await (0, transaction_1.runInTransaction)(async (session) => {
            const [created] = await models_1.Customer.create([
                {
                    organizationId: req.scope.organizationId,
                    createdByShopId: shopId,
                    name: name.trim(),
                    phone: phone.trim(),
                    email: email.trim(),
                    address: address.trim(),
                    shopAccounts: [
                        {
                            shopId: new mongoose_1.default.Types.ObjectId(shopId),
                            openingBalance: openingBalance || 0,
                            currentOutstanding: 0,
                            creditLimit: creditLimit ?? 5000,
                            dueDate: dueDate ? new Date(dueDate) : null,
                            lastPaymentDate: null,
                        },
                    ],
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            if (openingBalance > 0) {
                await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                    organizationId: req.scope.organizationId,
                    shopId,
                    customerId: String(created._id),
                    entryType: 'OPENING',
                    referenceType: 'OPENING_BALANCE',
                    debitAmount: openingBalance,
                    note: 'Opening Balance',
                    createdBy: req.user.id,
                }, session);
            }
            return models_1.Customer.findById(created._id).session(session || null);
        });
        return (0, apiResponse_1.sendSuccess)(res, customer, 'Customer created', 201);
    }
    catch (err) {
        next(err);
    }
}
async function findScopedCustomer(organizationId, customerId, req, shopId) {
    const query = {
        _id: customerId,
        organizationId,
    };
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        query.$or = [{ createdByShopId: shopId }, { 'shopAccounts.shopId': shopId }];
    }
    return models_1.Customer.findOne(query).lean();
}
async function getCustomerLedger(req, res, next) {
    try {
        const shopId = resolveShopIdForLedger(req);
        const customer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId);
        if (!customer)
            return next(new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));
        const shopAccount = customer.shopAccounts?.find((a) => String(a.shopId) === String(shopId)) || {
            shopId,
            openingBalance: 0,
            currentOutstanding: 0,
            creditLimit: 5000,
            dueDate: null,
            lastPaymentDate: null,
        };
        const safeCustomer = req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF
            ? { ...customer, shopAccounts: customer.shopAccounts?.filter((a) => String(a.shopId) === String(shopId)) || [] }
            : customer;
        const entries = await models_1.CustomerLedger.find({
            organizationId: req.scope.organizationId,
            shopId,
            customerId: customer._id,
        })
            .sort({ createdAt: -1 })
            .lean();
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
        return (0, apiResponse_1.sendSuccess)(res, {
            customer: safeCustomer,
            shopAccount,
            summary: {
                totalPurchase,
                totalPaid,
                outstanding: shopAccount.currentOutstanding,
            },
            entries,
        });
    }
    catch (err) {
        next(err);
    }
}
async function collectCustomerPayment(req, res, next) {
    try {
        const shopId = resolveShopIdForLedger(req);
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError('Customer not found for this shop', 404, 'CUSTOMER_NOT_FOUND'));
        const { amount, paymentMethod, note, idempotencyKey } = req.body;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (idempotencyKey) {
                const existing = await models_1.CustomerLedger.findOne({ shopId, idempotencyKey }).session(session || null);
                if (existing)
                    return { ledger: existing, duplicatePrevented: true };
            }
            const freshCustomer = await models_1.Customer.findById(req.params.id).session(session || null).lean();
            const shopAcc = freshCustomer?.shopAccounts?.find((a) => String(a.shopId) === String(shopId));
            const outstanding = Number((shopAcc?.currentOutstanding || 0).toFixed(2));
            if (outstanding <= 0) {
                throw new apiResponse_1.AppError('No pending balance due from this customer at this shop', 400, 'NO_PENDING_BALANCE');
            }
            if (amount > outstanding + 0.01) {
                throw new apiResponse_1.AppError(`Payment amount (₹${amount}) cannot exceed outstanding balance (₹${outstanding})`, 400, 'EXCEEDS_OUTSTANDING');
            }
            const ledger = await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                organizationId: req.scope.organizationId,
                shopId,
                customerId: String(req.params.id),
                idempotencyKey,
                entryType: 'PAYMENT',
                referenceType: 'CUSTOMER_PAYMENT',
                creditAmount: amount,
                paymentMethod,
                note: note || `Payment received (${paymentMethod})`,
                createdBy: req.user.id,
            }, session);
            const galaType = paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
            await models_1.Payment.create([
                {
                    organizationId: req.scope.organizationId,
                    locationType: 'SHOP',
                    shopId,
                    referenceType: 'CUSTOMER_LEDGER',
                    referenceId: ledger._id,
                    idempotencyKey: idempotencyKey ? `PAY:${shopId}:${idempotencyKey}` : undefined,
                    customerId: req.params.id,
                    paymentMethod,
                    direction: 'IN',
                    amount,
                    status: 'COMPLETED',
                    galaType,
                    collectedBy: req.user.id,
                    notes: note || 'Customer ledger payment',
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.recordGalaTransaction)({
                organizationId: req.scope.organizationId,
                locationType: 'SHOP',
                shopId,
                accountType: galaType,
                idempotencyKey: idempotencyKey ? `GALA:${shopId}:${idempotencyKey}` : undefined,
                transactionType: 'CUSTOMER_PAYMENT_IN',
                direction: 'IN',
                amount,
                referenceType: 'CUSTOMER_LEDGER',
                referenceId: String(ledger._id),
                reason: `Customer payment collected (${paymentMethod})`,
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
        const shopId = resolveShopIdForLedger(req);
        const [customer, shop, entries] = await Promise.all([
            findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId),
            models_1.Shop.findById(shopId).lean(),
            models_1.CustomerLedger.find({ organizationId: req.scope.organizationId, shopId, customerId: req.params.id }).sort({
                createdAt: 1,
            }),
        ]);
        if (!customer)
            return next(new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND'));
        const acc = customer.shopAccounts?.find((a) => String(a.shopId) === String(shopId));
        const pdf = await (0, pdfGenerator_1.buildLedgerStatementPdfBuffer)({
            shopName: shop?.name || 'Suddhanta Dairy Shop',
            customerName: customer.name,
            customerPhone: customer.phone,
            outstanding: acc?.currentOutstanding || 0,
            entries,
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=ledger-${customer.phone}.pdf`);
        return res.send(pdf);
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
