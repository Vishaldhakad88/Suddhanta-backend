"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createExpenseSchema = exports.galaAdjustmentSchema = void 0;
exports.getGalaSummary = getGalaSummary;
exports.listGalaTransactions = listGalaTransactions;
exports.postGalaAction = postGalaAction;
exports.listExpenses = listExpenses;
exports.createExpense = createExpense;
exports.reverseExpense = reverseExpense;
const zod_1 = require("zod");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const galaService_1 = require("../services/galaService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
exports.galaAdjustmentSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    accountType: zod_1.z.enum([constants_1.GALA_TYPES.CASH_GALA, constants_1.GALA_TYPES.ONLINE_GALA]),
    actionType: zod_1.z.enum(['OPENING_BALANCE', 'MANUAL_ADJUSTMENT_IN', 'MANUAL_ADJUSTMENT_OUT', 'HANDOVER', 'CLOSING']),
    amount: zod_1.z.coerce.number().min(0),
    reason: zod_1.z.string().min(2),
    idempotencyKey: zod_1.z.string().optional(),
});
exports.createExpenseSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP', 'HEAD_OFFICE']).optional(),
    plantId: zod_1.z.string().nullable().optional(),
    shopId: zod_1.z.string().nullable().optional(),
    category: zod_1.z.string().min(2),
    title: zod_1.z.string().min(2),
    description: zod_1.z.string().optional().default(''),
    amount: zod_1.z.coerce.number().positive(),
    paymentMethod: zod_1.z.enum(['CASH', 'UPI', 'BANK']),
    expenseDate: zod_1.z.string().optional(),
    receiptUrl: zod_1.z.string().optional().default(''),
    idempotencyKey: zod_1.z.string().optional(),
});
function resolveGalaLocation(req) {
    if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
        return { locationType: 'PLANT', plantId: req.scope.plantId, shopId: null };
    }
    if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
        return { locationType: 'SHOP', plantId: null, shopId: req.scope.shopId };
    }
    const plantId = (req.body?.plantId || req.query?.plantId);
    const shopId = (req.body?.shopId || req.query?.shopId);
    if (shopId)
        return { locationType: 'SHOP', plantId: null, shopId };
    if (plantId)
        return { locationType: 'PLANT', plantId, shopId: null };
    throw new apiResponse_1.AppError('plantId or shopId is required', 400, 'LOCATION_REQUIRED');
}
async function getGalaSummary(req, res, next) {
    try {
        if (req.user.role === constants_1.ROLES.SUPER_ADMIN && !req.query.plantId && !req.query.shopId) {
            const accounts = await models_1.GalaAccount.find({ organizationId: req.scope.organizationId })
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .lean();
            return (0, apiResponse_1.sendSuccess)(res, { accounts });
        }
        const loc = resolveGalaLocation(req);
        const { cashGala, onlineGala } = await (0, galaService_1.ensureLocationGalaAccounts)(req.scope.organizationId, loc.locationType, loc.plantId, loc.shopId);
        return (0, apiResponse_1.sendSuccess)(res, { cashGala, onlineGala, accounts: [cashGala, onlineGala] });
    }
    catch (err) {
        next(err);
    }
}
async function listGalaTransactions(req, res, next) {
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
        if (req.query.accountType)
            filter.accountType = req.query.accountType;
        const [rows, total] = await Promise.all([
            models_1.GalaTransaction.find(filter)
                .populate('createdBy', 'name role')
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.GalaTransaction.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Gala transactions fetched', 200, {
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
async function postGalaAction(req, res, next) {
    try {
        const loc = resolveGalaLocation(req);
        const { accountType, actionType, amount, reason, idempotencyKey } = req.body;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (idempotencyKey) {
                const existingTx = await models_1.GalaTransaction.findOne({
                    organizationId: req.scope.organizationId,
                    idempotencyKey,
                }).session(session || null);
                if (existingTx) {
                    return { transaction: existingTx, duplicatePrevented: true };
                }
            }
            const { cashGala, onlineGala } = await (0, galaService_1.ensureLocationGalaAccounts)(req.scope.organizationId, loc.locationType, loc.plantId, loc.shopId, session);
            const account = accountType === constants_1.GALA_TYPES.CASH_GALA ? cashGala : onlineGala;
            if (actionType === 'CLOSING') {
                account.lastClosedAt = new Date();
                account.lastClosedBalance = account.currentBalance;
                account.updatedBy = req.user.id;
                await account.save(session ? { session } : undefined);
                const [tx] = await models_1.GalaTransaction.create([
                    {
                        organizationId: req.scope.organizationId,
                        galaAccountId: account._id,
                        locationType: loc.locationType,
                        plantId: loc.plantId,
                        shopId: loc.shopId,
                        accountType,
                        idempotencyKey: idempotencyKey || undefined,
                        transactionType: 'CLOSING_SNAPSHOT',
                        direction: 'IN',
                        amount: 0,
                        balanceBefore: account.currentBalance,
                        balanceAfter: account.currentBalance,
                        referenceType: 'CLOSING',
                        reason,
                        createdBy: req.user.id,
                    },
                ], session ? { session } : undefined);
                await (0, auditService_1.recordAuditLog)({
                    organizationId: req.scope.organizationId,
                    actorUserId: req.user.id,
                    actorRole: req.user.role,
                    plantId: loc.plantId,
                    shopId: loc.shopId,
                    action: 'GALA_CLOSING',
                    entityType: 'GalaAccount',
                    entityId: String(account._id),
                    afterData: { accountType, balance: account.currentBalance, reason },
                }, session);
                return { account, transaction: tx };
            }
            if (amount <= 0) {
                throw new apiResponse_1.AppError('Amount must be greater than 0', 400, 'INVALID_AMOUNT');
            }
            const direction = actionType === 'OPENING_BALANCE' || actionType === 'MANUAL_ADJUSTMENT_IN' ? 'IN' : 'OUT';
            const tx = await (0, galaService_1.recordGalaTransaction)({
                organizationId: req.scope.organizationId,
                locationType: loc.locationType,
                plantId: loc.plantId,
                shopId: loc.shopId,
                accountType,
                idempotencyKey: idempotencyKey || undefined,
                transactionType: actionType,
                direction,
                amount,
                referenceType: 'GALA_ACTION',
                reason,
                createdBy: req.user.id,
            }, session);
            if (actionType === 'OPENING_BALANCE') {
                await models_1.GalaAccount.updateOne({ _id: account._id }, { $inc: { openingBalance: amount } }, session ? { session } : undefined);
            }
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: loc.plantId,
                shopId: loc.shopId,
                action: `GALA_${actionType}`,
                entityType: 'GalaAccount',
                entityId: String(account._id),
                afterData: { accountType, amount, reason },
            }, session);
            return { transaction: tx, duplicatePrevented: false };
        });
        return (0, apiResponse_1.sendSuccess)(res, result, 'Gala entry recorded', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
// ==================== EXPENSES ====================
async function listExpenses(req, res, next) {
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
            if (req.query.locationType)
                filter.locationType = req.query.locationType;
        }
        if (req.query.category)
            filter.category = req.query.category;
        const [rows, total] = await Promise.all([
            models_1.Expense.find(filter)
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .populate('createdBy', 'name')
                .sort({ expenseDate: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.Expense.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, rows, 'Expenses fetched', 200, {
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
async function createExpense(req, res, next) {
    try {
        const data = req.body;
        let locationType = data.locationType || 'SHOP';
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
            if (data.locationType === 'PLANT' || (!data.locationType && data.plantId && !data.shopId)) {
                if (!data.plantId)
                    return next(new apiResponse_1.AppError('plantId is required for PLANT expense', 400, 'PLANT_REQUIRED'));
                locationType = 'PLANT';
                plantId = data.plantId;
                shopId = null;
            }
            else if (data.locationType === 'SHOP' || (!data.locationType && data.shopId)) {
                if (!data.shopId)
                    return next(new apiResponse_1.AppError('shopId is required for SHOP expense', 400, 'SHOP_REQUIRED'));
                locationType = 'SHOP';
                shopId = data.shopId;
                plantId = null;
            }
            else {
                locationType = 'HEAD_OFFICE';
                plantId = null;
                shopId = null;
            }
        }
        const galaType = data.paymentMethod === 'CASH' ? constants_1.GALA_TYPES.CASH_GALA : constants_1.GALA_TYPES.ONLINE_GALA;
        const result = await (0, transaction_1.runInTransaction)(async (session) => {
            if (data.idempotencyKey) {
                const existingExp = await models_1.Expense.findOne({
                    organizationId: req.scope.organizationId,
                    idempotencyKey: data.idempotencyKey,
                }).session(session || null);
                if (existingExp)
                    return { expense: existingExp, duplicatePrevented: true };
            }
            const [created] = await models_1.Expense.create([
                {
                    organizationId: req.scope.organizationId,
                    locationType,
                    plantId,
                    shopId,
                    category: data.category,
                    title: data.title,
                    description: data.description || '',
                    amount: data.amount,
                    paymentMethod: data.paymentMethod,
                    galaType,
                    expenseDate: data.expenseDate ? new Date(data.expenseDate) : new Date(),
                    receiptUrl: data.receiptUrl || '',
                    idempotencyKey: data.idempotencyKey || undefined,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            if (locationType === 'PLANT' || locationType === 'SHOP') {
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType,
                    plantId,
                    shopId,
                    accountType: galaType,
                    idempotencyKey: data.idempotencyKey ? `EXP:${data.idempotencyKey}` : undefined,
                    transactionType: 'EXPENSE_OUT',
                    direction: 'OUT',
                    amount: data.amount,
                    referenceType: 'EXPENSE',
                    referenceId: String(created._id),
                    reason: `Expense: ${data.title} (${data.category})`,
                    createdBy: req.user.id,
                }, session);
            }
            return { expense: created, duplicatePrevented: false };
        });
        return (0, apiResponse_1.sendSuccess)(res, result.expense, 'Expense recorded and Gala updated', result.duplicatePrevented ? 200 : 201);
    }
    catch (err) {
        next(err);
    }
}
async function reverseExpense(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
        };
        if (req.scope.plantId) {
            filter.locationType = 'PLANT';
            filter.plantId = req.scope.plantId;
        }
        if (req.scope.shopId) {
            filter.locationType = 'SHOP';
            filter.shopId = req.scope.shopId;
        }
        const reversed = await (0, transaction_1.runInTransaction)(async (session) => {
            const expense = await models_1.Expense.findOne(filter).session(session || null);
            if (!expense)
                throw new apiResponse_1.AppError('Expense not found', 404, 'EXPENSE_NOT_FOUND');
            if (expense.status === 'REVERSED')
                throw new apiResponse_1.AppError('Expense already reversed', 400, 'ALREADY_REVERSED');
            expense.status = 'REVERSED';
            await expense.save(session ? { session } : undefined);
            if (expense.locationType === 'PLANT' || expense.locationType === 'SHOP') {
                await (0, galaService_1.recordGalaTransaction)({
                    organizationId: req.scope.organizationId,
                    locationType: expense.locationType,
                    plantId: expense.plantId ? String(expense.plantId) : null,
                    shopId: expense.shopId ? String(expense.shopId) : null,
                    accountType: expense.galaType,
                    idempotencyKey: `REVERSAL:EXPENSE:${expense._id}`,
                    transactionType: 'REVERSAL',
                    direction: 'IN',
                    amount: expense.amount,
                    referenceType: 'EXPENSE',
                    referenceId: String(expense._id),
                    reason: `Reversed Expense: ${expense.title}`,
                    createdBy: req.user.id,
                }, session);
            }
            return expense;
        });
        return (0, apiResponse_1.sendSuccess)(res, reversed, 'Expense reversed');
    }
    catch (err) {
        next(err);
    }
}
