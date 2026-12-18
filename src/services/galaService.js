"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureLocationGalaAccounts = ensureLocationGalaAccounts;
exports.recordGalaTransaction = recordGalaTransaction;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
async function upsertGalaAccountSafe(filter, defaults, session) {
    try {
        return await models_1.GalaAccount.findOneAndUpdate(filter, { $setOnInsert: defaults }, { new: true, upsert: true, session: session || undefined });
    }
    catch (err) {
        if (err && err.code === 11000) {
            const existing = await models_1.GalaAccount.findOne(filter).session(session || null);
            if (existing)
                return existing;
        }
        throw err;
    }
}
async function ensureLocationGalaAccounts(organizationId, locationType, plantId, shopId, session) {
    const filterBase = {
        organizationId: new mongoose_1.default.Types.ObjectId(organizationId),
        locationType,
        plantId: plantId ? new mongoose_1.default.Types.ObjectId(plantId) : null,
        shopId: shopId ? new mongoose_1.default.Types.ObjectId(shopId) : null,
    };
    const cashGala = await upsertGalaAccountSafe({ ...filterBase, accountType: constants_1.GALA_TYPES.CASH_GALA }, { ...filterBase, accountType: constants_1.GALA_TYPES.CASH_GALA, openingBalance: 0, currentBalance: 0 }, session);
    const onlineGala = await upsertGalaAccountSafe({ ...filterBase, accountType: constants_1.GALA_TYPES.ONLINE_GALA }, { ...filterBase, accountType: constants_1.GALA_TYPES.ONLINE_GALA, openingBalance: 0, currentBalance: 0 }, session);
    return { cashGala, onlineGala };
}
async function recordGalaTransaction(input, session) {
    if (input.amount <= 0) {
        throw new apiResponse_1.AppError('Gala transaction amount must be positive', 400, 'INVALID_AMOUNT');
    }
    if (input.idempotencyKey) {
        const existing = await models_1.GalaTransaction.findOne({
            organizationId: input.organizationId,
            idempotencyKey: input.idempotencyKey,
        }).session(session || null);
        if (existing) {
            return existing;
        }
    }
    const { cashGala, onlineGala } = await ensureLocationGalaAccounts(input.organizationId, input.locationType, input.plantId || null, input.shopId || null, session);
    const account = input.accountType === constants_1.GALA_TYPES.CASH_GALA ? cashGala : onlineGala;
    const delta = input.direction === 'IN' ? input.amount : -input.amount;
    const query = input.direction === 'OUT'
        ? { _id: account._id, currentBalance: { $gte: input.amount } }
        : { _id: account._id };
    const updatedAccount = await models_1.GalaAccount.findOneAndUpdate(query, {
        $inc: { currentBalance: delta },
        $set: { updatedBy: input.createdBy || null },
    }, { new: true, session: session || undefined });
    if (!updatedAccount) {
        if (input.direction === 'OUT') {
            throw new apiResponse_1.AppError(`Insufficient balance in ${input.accountType.replace('_', ' ')} (Available: ₹${account.currentBalance}, Required: ₹${input.amount})`, 400, 'INSUFFICIENT_GALA_BALANCE');
        }
        throw new apiResponse_1.AppError('Failed to update Gala account', 500, 'GALA_UPDATE_FAILED');
    }
    const balanceAfter = Number(updatedAccount.currentBalance.toFixed(2));
    const balanceBefore = Number((balanceAfter - delta).toFixed(2));
    try {
        const [tx] = await models_1.GalaTransaction.create([
            {
                organizationId: input.organizationId,
                galaAccountId: account._id,
                locationType: input.locationType,
                plantId: input.plantId || null,
                shopId: input.shopId || null,
                accountType: input.accountType,
                idempotencyKey: input.idempotencyKey,
                transactionType: input.transactionType,
                direction: input.direction,
                amount: input.amount,
                balanceBefore,
                balanceAfter,
                referenceType: input.referenceType,
                referenceId: input.referenceId || null,
                reason: input.reason || '',
                createdBy: input.createdBy || null,
            },
        ], session ? { session } : undefined);
        return tx;
    }
    catch (err) {
        if (err && err.code === 11000 && input.idempotencyKey) {
            await models_1.GalaAccount.updateOne({ _id: account._id }, { $inc: { currentBalance: -delta } }, session ? { session } : undefined);
            const existing = await models_1.GalaTransaction.findOne({
                organizationId: input.organizationId,
                idempotencyKey: input.idempotencyKey,
            }).session(session || null);
            if (existing)
                return existing;
        }
        throw err;
    }
}
