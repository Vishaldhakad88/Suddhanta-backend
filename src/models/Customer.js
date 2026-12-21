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
exports.Customer = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const customerShopAccountSchema = new mongoose_1.Schema({
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', required: true },
    openingBalance: { type: Number, default: 0 },
    currentOutstanding: { type: Number, default: 0 },
    creditLimit: { type: Number, default: 5000, min: 0 },
    dueDate: { type: Date, default: null },
    lastPaymentDate: { type: Date, default: null },
}, { _id: false });
const customerPlantAccountSchema = new mongoose_1.Schema({
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', required: true },
    openingBalance: { type: Number, default: 0 },
    currentOutstanding: { type: Number, default: 0 },
    creditLimit: { type: Number, default: 5000, min: 0 },
    dueDate: { type: Date, default: null },
    lastPaymentDate: { type: Date, default: null },
}, { _id: false });
const customerSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    userId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
    createdByShopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    createdByPlantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', lowercase: true, trim: true },
    address: { type: String, default: '', trim: true },
    shopAccounts: { type: [customerShopAccountSchema], default: [] },
    plantAccounts: { type: [customerPlantAccountSchema], default: [] },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'customers' });
customerSchema.index({ organizationId: 1, phone: 1 });
customerSchema.index({ organizationId: 1, userId: 1 });
customerSchema.index({ organizationId: 1, 'shopAccounts.shopId': 1 });
customerSchema.index({ organizationId: 1, 'plantAccounts.plantId': 1 });
exports.Customer = mongoose_1.default.model('Customer', customerSchema);
