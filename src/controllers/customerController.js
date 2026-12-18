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
    paymentType: zod_1.z.enum(['PAYMENT', 'ADVANCE']).optional().default('PAYMENT'),
    note: zod_1.z.string().optional().default(''),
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
async function assertShopBelongsToOrg(organizationId, shopId) {
    const shop = await models_1.Shop.findOne({ _id: shopId, organizationId, isDeleted: false }).select('_id').lean();
    if (!shop) {
        throw new apiResponse_1.AppError('Shop not found for this organization', 404, 'SHOP_NOT_FOUND');
    }
}
async function listCustomers(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId, isActive: { $ne: false } };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter['shopAccounts.shopId'] = req.scope.shopId;
        }
        else if (req.query.shopId) {
            filter['shopAccounts.shopId'] = req.query.shopId;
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
        const shopId = resolveShopIdForLedger(req);
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            await assertShopBelongsToOrg(req.scope.organizationId, shopId);
        }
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
        isActive: { $ne: false },
    };
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        query['shopAccounts.shopId'] = shopId;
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
                dueBalance: Number(Math.max(0, shopAccount.currentOutstanding || 0).toFixed(2)),
                advanceBalance: Number(Math.max(0, -(shopAccount.currentOutstanding || 0)).toFixed(2)),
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
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN) {
            await assertShopBelongsToOrg(req.scope.organizationId, shopId);
        }
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError('Customer not found for this shop', 404, 'CUSTOMER_NOT_FOUND'));
        const { amount, paymentMethod, paymentType, note, idempotencyKey } = req.body;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (idempotencyKey) {
                const existing = await models_1.CustomerLedger.findOne({ shopId, idempotencyKey }).session(session || null);
                if (existing)
                    return { ledger: existing, duplicatePrevented: true };
            }
            const freshCustomer = await models_1.Customer.findById(req.params.id).session(session || null).lean();
            const shopAcc = freshCustomer?.shopAccounts?.find((a) => String(a.shopId) === String(shopId));
            const outstanding = Number((shopAcc?.currentOutstanding || 0).toFixed(2));
            const isAdvanceDeposit = paymentType === 'ADVANCE' || outstanding <= 0 || amount > outstanding + 0.01;
            const resolvedNote = (note || '').trim() ||
                (isAdvanceDeposit
                    ? `Advance / Pre-payment (${paymentMethod})`
                    : `Udhar payment received (${paymentMethod})`);
            const ledger = await (0, customerLedgerService_1.recordCustomerLedgerEntry)({
                organizationId: req.scope.organizationId,
                shopId,
                customerId: String(req.params.id),
                idempotencyKey,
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
                    notes: resolvedNote,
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
async function deleteCustomerLedgerEntry(req, res, next) {
    try {
        const shopId = resolveShopIdForLedger(req);
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError('Customer not found for this shop', 404, 'CUSTOMER_NOT_FOUND'));
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            const entry = await models_1.CustomerLedger.findOne({
                _id: req.params.entryId,
                organizationId: req.scope.organizationId,
                shopId,
                customerId: req.params.id,
            }).session(session || null);
            if (!entry) {
                throw new apiResponse_1.AppError('Ledger entry not found', 404, 'LEDGER_ENTRY_NOT_FOUND');
            }
            if (entry.entryType === 'SALE_CREDIT' || entry.entryType === 'RETURN_CREDIT') {
                throw new apiResponse_1.AppError('POS bill ki entry yahan se delete nahi hogi. Counter Sales se bill Cancel/Return karein taki stock aur hisaab dono sahi reverse hon.', 400, 'SALE_ENTRY_PROTECTED');
            }
            if (entry.entryType === 'PAYMENT' && entry.creditAmount > 0) {
                const galaType = entry.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType: 'SHOP',
                    shopId,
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
            // Recalculate chronological running balance for remaining entries at this shop
            const remaining = await models_1.CustomerLedger.find({
                organizationId: req.scope.organizationId,
                shopId,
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
                const idx = customerDoc.shopAccounts.findIndex((a) => String(a.shopId) === String(shopId));
                if (idx !== -1) {
                    customerDoc.shopAccounts[idx].currentOutstanding = running;
                    if (entry.entryType === 'OPENING') {
                        customerDoc.shopAccounts[idx].openingBalance = 0;
                    }
                    await customerDoc.save(session ? { session } : undefined);
                }
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                shopId,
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
        const shopId = resolveShopIdForLedger(req);
        const scopedCustomer = await findScopedCustomer(req.scope.organizationId, req.params.id, req, shopId);
        if (!scopedCustomer)
            return next(new apiResponse_1.AppError('Customer not found for this shop', 404, 'CUSTOMER_NOT_FOUND'));
        await (0, transaction_1.runInTransaction)(async (session) => {
            const customerDoc = await models_1.Customer.findOne({
                _id: req.params.id,
                organizationId: req.scope.organizationId,
            }).session(session || null);
            if (!customerDoc) {
                throw new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
            }
            const shopAcc = customerDoc.shopAccounts.find((a) => String(a.shopId) === String(shopId));
            const outstanding = Number((shopAcc?.currentOutstanding || 0).toFixed(2));
            if (Math.abs(outstanding) > 0.01) {
                const label = outstanding < 0
                    ? `Advance ₹${Math.abs(outstanding)}`
                    : `Udhar ₹${outstanding}`;
                throw new apiResponse_1.AppError(`Is customer ka abhi ${label} balance hai. Pehle View Ledger me jakar entry delete karein ya balance ₹0 clear karein.`, 400, 'NON_ZERO_BALANCE');
            }
            const [hasSales, hasOrders] = await Promise.all([
                models_1.Sale.exists({ organizationId: req.scope.organizationId, shopId, customerId: customerDoc._id }).session(session || null),
                models_1.Order.exists({ organizationId: req.scope.organizationId, assignedShopId: shopId, customerId: customerDoc._id }).session(session || null),
            ]);
            customerDoc.shopAccounts = customerDoc.shopAccounts.filter((a) => String(a.shopId) !== String(shopId));
            if (!hasSales && !hasOrders) {
                await models_1.CustomerLedger.deleteMany({
                    organizationId: req.scope.organizationId,
                    shopId,
                    customerId: customerDoc._id,
                }, session ? { session } : undefined);
            }
            if (!customerDoc.userId && customerDoc.shopAccounts.length === 0 && !hasSales && !hasOrders) {
                await models_1.Customer.deleteOne({ _id: customerDoc._id }, session ? { session } : undefined);
            }
            else {
                if (!customerDoc.userId && customerDoc.shopAccounts.length === 0) {
                    customerDoc.isActive = false;
                }
                await customerDoc.save(session ? { session } : undefined);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                shopId,
                action: 'DELETE_CUSTOMER_LEDGER',
                entityType: 'Customer',
                entityId: String(customerDoc._id),
                beforeData: { name: customerDoc.name, phone: customerDoc.phone },
            }, session);
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Customer removed from shop ledger');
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
