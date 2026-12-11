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
async function ensureLocationGalaAccounts(organizationId, locationType, plantId, shopId, session) {
    const filterBase = {
        organizationId: new mongoose_1.default.Types.ObjectId(organizationId),
        locationType,
        plantId: plantId ? new mongoose_1.default.Types.ObjectId(plantId) : null,
        shopId: shopId ? new mongoose_1.default.Types.ObjectId(shopId) : null,
    };
    let cashGala = await models_1.GalaAccount.findOne({ ...filterBase, accountType: constants_1.GALA_TYPES.CASH_GALA }).session(session || null);
    if (!cashGala) {
        const [created] = await models_1.GalaAccount.create([{ ...filterBase, accountType: constants_1.GALA_TYPES.CASH_GALA, openingBalance: 0, currentBalance: 0 }], session ? { session } : undefined);
        cashGala = created;
    }
    let onlineGala = await models_1.GalaAccount.findOne({ ...filterBase, accountType: constants_1.GALA_TYPES.ONLINE_GALA }).session(session || null);
    if (!onlineGala) {
        const [created] = await models_1.GalaAccount.create([{ ...filterBase, accountType: constants_1.GALA_TYPES.ONLINE_GALA, openingBalance: 0, currentBalance: 0 }], session ? { session } : undefined);
        onlineGala = created;
    }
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
    const updatedAccount = await models_1.GalaAccount.findOneAndUpdate({ _id: account._id }, {
        $inc: { currentBalance: delta },
        $set: { updatedBy: input.createdBy || null },
    }, { new: true, session: session || undefined });
    if (!updatedAccount) {
        throw new apiResponse_1.AppError('Failed to update Gala account', 500, 'GALA_UPDATE_FAILED');
    }
    const balanceAfter = Number(updatedAccount.currentBalance.toFixed(2));
    const balanceBefore = Number((balanceAfter - delta).toFixed(2));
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
