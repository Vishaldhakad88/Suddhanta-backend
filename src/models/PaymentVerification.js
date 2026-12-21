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
exports.PaymentVerification = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const paymentVerificationSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    paymentId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Payment', default: null },
    orderId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Order', required: true },
    locationType: { type: String, enum: ['SHOP', 'PLANT'], default: null },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    upiIdUsed: { type: String, required: true },
    expectedAmount: { type: Number, required: true },
    submittedAmount: { type: Number, required: true },
    utrNumber: { type: String, required: true, trim: true },
    screenshotUrl: { type: String, default: '' },
    submittedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['SUBMITTED', 'VERIFIED', 'REJECTED'], default: 'SUBMITTED' },
    reviewedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
}, { timestamps: true, collection: 'paymentVerifications' });
paymentVerificationSchema.index({ orderId: 1 });
paymentVerificationSchema.index({ shopId: 1, status: 1 });
paymentVerificationSchema.index({ utrNumber: 1 });
exports.PaymentVerification = mongoose_1.default.model('PaymentVerification', paymentVerificationSchema);
