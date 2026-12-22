"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.GalaTransaction = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const constants_1 = require("../utils/constants");
const galaTransactionSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    galaAccountId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'GalaAccount', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    accountType: { type: String, enum: Object.values(constants_1.GALA_TYPES), required: true },
    idempotencyKey: { type: String, default: undefined },
    transactionType: {
        type: String,
        enum: [
            'OPENING_BALANCE',
            'SALE_IN',
            'CUSTOMER_PAYMENT_IN',
            'ORDER_PAYMENT_IN',
            'EXPENSE_OUT',
            'PURCHASE_OUT',
            'SUPPLIER_OUT',
            'MANUAL_ADJUSTMENT_IN',
            'MANUAL_ADJUSTMENT_OUT',
            'HANDOVER',
            'CLOSING_SNAPSHOT',
            'REVERSAL',
            'TRANSFER_SETTLEMENT',
        ],
        required: true,
    },
    direction: { type: String, enum: ['IN', 'OUT'], required: true },
    amount: { type: Number, required: true, min: 0 },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    referenceType: { type: String, default: '' },
    referenceId: { type: mongoose_1.Schema.Types.ObjectId, default: null },
    reason: { type: String, default: '' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'galaTransactions' });
galaTransactionSchema.index({ galaAccountId: 1, createdAt: -1 });
galaTransactionSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
galaTransactionSchema.index({ shopId: 1, plantId: 1, createdAt: -1 });
exports.GalaTransaction = mongoose_1.default.model('GalaTransaction', galaTransactionSchema);
