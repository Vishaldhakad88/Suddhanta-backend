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
exports.Invoice = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const invoiceSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['SHOP', 'PLANT'], default: 'SHOP' },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    invoiceNumber: { type: String, required: true, uppercase: true, trim: true },
    saleId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Sale', default: null },
    orderId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Order', default: null },
    customerId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Customer', default: null },
    customerSnapshot: {
        name: { type: String, default: 'Walk-in Customer' },
        phone: { type: String, default: '' },
        address: { type: String, default: '' },
    },
    itemsSnapshot: { type: mongoose_1.Schema.Types.Mixed, default: [] },
    subtotal: { type: Number, required: true },
    deliveryCharge: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    paymentMethod: { type: String, required: true },
    status: { type: String, enum: ['ISSUED', 'CANCELLED'], default: 'ISSUED' },
    issuedAt: { type: Date, default: Date.now },
}, { timestamps: true, collection: 'invoices' });
invoiceSchema.index({ organizationId: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ saleId: 1 });
invoiceSchema.index({ orderId: 1 });
exports.Invoice = mongoose_1.default.model('Invoice', invoiceSchema);
