"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordCustomerLedgerEntry = recordCustomerLedgerEntry;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
async function recordCustomerLedgerEntry(input, session) {
    const isPlant = input.locationType === 'PLANT' || (!input.shopId && Boolean(input.plantId));
    const locType = isPlant ? 'PLANT' : 'SHOP';
    const shopId = isPlant ? null : input.shopId;
    const plantId = isPlant ? input.plantId : null;
    const resolvedIdempKey = input.idempotencyKey
        ? (isPlant && !String(input.idempotencyKey).startsWith('PLANT:') ? `PLANT:${plantId}:${input.idempotencyKey}` : input.idempotencyKey)
        : undefined;
    if (resolvedIdempKey) {
        const existing = await models_1.CustomerLedger.findOne({
            ...(isPlant ? { plantId } : { shopId }),
            idempotencyKey: resolvedIdempKey,
        }).session(session || null);
        if (existing)
            return existing;
    }
    const customer = await models_1.Customer.findOne({
        _id: input.customerId,
        organizationId: input.organizationId,
    }).session(session || null);
    if (!customer) {
        throw new apiResponse_1.AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
    }
    const debit = input.debitAmount || 0;
    const credit = input.creditAmount || 0;
    let balanceAfter = 0;
    if (isPlant) {
        if (!Array.isArray(customer.plantAccounts))
            customer.plantAccounts = [];
        let accountIndex = customer.plantAccounts.findIndex((acc) => String(acc.plantId) === String(plantId));
        if (accountIndex === -1) {
            customer.plantAccounts.push({
                plantId: new mongoose_1.default.Types.ObjectId(plantId),
                openingBalance: 0,
                currentOutstanding: 0,
                creditLimit: 5000,
                dueDate: null,
                lastPaymentDate: null,
            });
            accountIndex = customer.plantAccounts.length - 1;
        }
        const current = customer.plantAccounts[accountIndex].currentOutstanding;
        balanceAfter = Number((current + debit - credit).toFixed(2));
        customer.plantAccounts[accountIndex].currentOutstanding = balanceAfter;
        if (input.entryType === 'PAYMENT') {
            customer.plantAccounts[accountIndex].lastPaymentDate = new Date();
        }
    }
    else {
        let accountIndex = customer.shopAccounts.findIndex((acc) => String(acc.shopId) === String(shopId));
        if (accountIndex === -1) {
            customer.shopAccounts.push({
                shopId: new mongoose_1.default.Types.ObjectId(shopId),
                openingBalance: 0,
                currentOutstanding: 0,
                creditLimit: 5000,
                dueDate: null,
                lastPaymentDate: null,
            });
            accountIndex = customer.shopAccounts.length - 1;
        }
        const current = customer.shopAccounts[accountIndex].currentOutstanding;
        balanceAfter = Number((current + debit - credit).toFixed(2));
        customer.shopAccounts[accountIndex].currentOutstanding = balanceAfter;
        if (input.entryType === 'PAYMENT') {
            customer.shopAccounts[accountIndex].lastPaymentDate = new Date();
        }
    }
    await customer.save(session ? { session } : undefined);
    const [ledger] = await models_1.CustomerLedger.create([
        {
            organizationId: input.organizationId,
            locationType: locType,
            shopId,
            plantId,
            customerId: input.customerId,
            idempotencyKey: resolvedIdempKey,
            entryType: input.entryType,
            referenceType: input.referenceType,
            referenceId: input.referenceId || null,
            debitAmount: debit,
            creditAmount: credit,
            balanceAfter,
            paymentMethod: input.paymentMethod || '',
            note: input.note || '',
            createdBy: input.createdBy || null,
        },
    ], session ? { session } : undefined);
    return ledger;
}
