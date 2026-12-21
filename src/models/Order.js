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
exports.Order = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const constants_1 = require("../utils/constants");
const orderSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    orderNumber: { type: String, required: true, uppercase: true, trim: true },
    idempotencyKey: { type: String, default: undefined },
    customerId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerUserId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedLocationType: { type: String, enum: ['SHOP', 'PLANT'], default: null },
    assignedShopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    assignedPlantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    acceptedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    acceptedAt: { type: Date, default: null },
    fulfillmentType: { type: String, enum: ['DELIVERY', 'PICKUP'], required: true },
    deliveryAddressSnapshot: { type: mongoose_1.Schema.Types.Mixed, default: null },
    subtotal: { type: Number, required: true, min: 0 },
    deliveryCharge: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ['COD', 'UPI'], required: true },
    paymentStatus: {
        type: String,
        enum: Object.values(constants_1.ORDER_PAYMENT_STATUS),
        default: constants_1.ORDER_PAYMENT_STATUS.UNPAID,
    },
    orderStatus: {
        type: String,
        enum: Object.values(constants_1.ORDER_STATUS),
        default: constants_1.ORDER_STATUS.PLACED,
    },
    pickupOtp: { type: String, default: null },
    deliveryOtp: { type: String, default: null },
    deliveryBoyId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, default: '' },
    cancellationReason: { type: String, default: '' },
    cancelledBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'orders' });
orderSchema.index({ organizationId: 1, orderNumber: 1 }, { unique: true });
orderSchema.index({ organizationId: 1, orderStatus: 1, assignedShopId: 1, assignedPlantId: 1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ organizationId: 1, customerId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
exports.Order = mongoose_1.default.model('Order', orderSchema);
