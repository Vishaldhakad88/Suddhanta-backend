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
exports.StockTransfer = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const constants_1 = require("../utils/constants");
const transferPaymentSchema = new mongoose_1.Schema({
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['CASH', 'ONLINE'], default: 'CASH' },
    note: { type: String, default: '' },
    idempotencyKey: { type: String, default: null },
    paidAt: { type: Date, default: Date.now },
    recordedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { _id: true });
const stockTransferSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    challanNumber: { type: String, required: true, uppercase: true, trim: true },
    fromPlantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', required: true },
    toShopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', required: true },
    status: { type: String, enum: Object.values(constants_1.TRANSFER_STATUS), default: constants_1.TRANSFER_STATUS.DISPATCHED },
    totalAmount: { type: Number, default: 0, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    pendingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'UNPAID' },
    payments: { type: [transferPaymentSchema], default: [] },
    idempotencyKey: { type: String, default: undefined },
    dispatchedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    dispatchedAt: { type: Date, default: null },
    receivedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    receivedAt: { type: Date, default: null },
    approvedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'stockTransfers' });
stockTransferSchema.index({ organizationId: 1, challanNumber: 1 }, { unique: true });
stockTransferSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
stockTransferSchema.index({ fromPlantId: 1, status: 1 });
stockTransferSchema.index({ toShopId: 1, status: 1 });
exports.StockTransfer = mongoose_1.default.model('StockTransfer', stockTransferSchema);
