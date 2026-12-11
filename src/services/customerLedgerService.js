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
    if (input.idempotencyKey) {
        const existing = await models_1.CustomerLedger.findOne({
            shopId: input.shopId,
            idempotencyKey: input.idempotencyKey,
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
    let accountIndex = customer.shopAccounts.findIndex((acc) => String(acc.shopId) === String(input.shopId));
    if (accountIndex === -1) {
        customer.shopAccounts.push({
            shopId: new mongoose_1.default.Types.ObjectId(input.shopId),
            openingBalance: 0,
            currentOutstanding: 0,
            creditLimit: 5000,
            dueDate: null,
            lastPaymentDate: null,
        });
        accountIndex = customer.shopAccounts.length - 1;
    }
    const debit = input.debitAmount || 0;
    const credit = input.creditAmount || 0;
    const current = customer.shopAccounts[accountIndex].currentOutstanding;
    const balanceAfter = Number((current + debit - credit).toFixed(2));
    customer.shopAccounts[accountIndex].currentOutstanding = balanceAfter;
    if (input.entryType === 'PAYMENT') {
        customer.shopAccounts[accountIndex].lastPaymentDate = new Date();
    }
    await customer.save(session ? { session } : undefined);
    const [ledger] = await models_1.CustomerLedger.create([
        {
            organizationId: input.organizationId,
            shopId: input.shopId,
            customerId: input.customerId,
            idempotencyKey: input.idempotencyKey,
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
