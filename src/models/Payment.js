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
exports.Payment = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const paymentSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], required: true },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    referenceType: {
        type: String,
        enum: ['SALE', 'ORDER', 'CUSTOMER_LEDGER', 'PURCHASE', 'MILK_PROCUREMENT', 'FARMER_SETTLEMENT'],
        required: true,
    },
    referenceId: { type: mongoose_1.Schema.Types.ObjectId, required: true },
    idempotencyKey: { type: String, default: undefined },
    customerId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Customer', default: null },
    supplierId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Supplier', default: null },
    paymentMethod: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER'], required: true },
    direction: { type: String, enum: ['IN', 'OUT'], default: 'IN' },
    amount: { type: Number, required: true, min: 0.01 },
    status: {
        type: String,
        enum: ['PENDING', 'SUBMITTED', 'VERIFIED', 'COMPLETED', 'REJECTED', 'REFUNDED'],
        default: 'COMPLETED',
    },
    galaType: { type: String, enum: ['CASH_GALA', 'ONLINE_GALA'], required: true },
    utrNumber: { type: String, default: '' },
    screenshotUrl: { type: String, default: '' },
    collectedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'payments' });
paymentSchema.index({ organizationId: 1, shopId: 1, plantId: 1, createdAt: -1 });
paymentSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
paymentSchema.index({ referenceType: 1, referenceId: 1 });
exports.Payment = mongoose_1.default.model('Payment', paymentSchema);
