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
exports.Product = void 0;
exports.resolveProductPriceForShop = resolveProductPriceForShop;
const mongoose_1 = __importStar(require("mongoose"));
const constants_1 = require("../utils/constants");
const shopPriceSchema = new mongoose_1.Schema({
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', required: true },
    sellingPrice: { type: Number, required: true, min: 0 },
}, { _id: false });
const productSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, uppercase: true, trim: true },
    barcode: { type: String, default: '', trim: true },
    categoryId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Category', required: true },
    description: { type: String, default: '' },
    images: { type: [String], default: [] },
    unit: { type: String, enum: constants_1.PRODUCT_UNITS, required: true },
    packSize: { type: Number, default: 1, min: 0.01 },
    purchasePrice: { type: Number, required: true, min: 0 },
    defaultSellingPrice: { type: Number, required: true, min: 0 },
    shopPrices: { type: [shopPriceSchema], default: [] },
    taxRate: { type: Number, default: 0, min: 0, max: 50 },
    minStock: { type: Number, default: 10, min: 0 },
    expiryTracking: { type: Boolean, default: true },
    batchTracking: { type: Boolean, default: true },
    shelfLifeDays: { type: Number, default: 3, min: 1 },
    sectionTag: {
        type: String,
        enum: ['FRESH_MILK', 'GHEE_PANEER', 'CURD_LASSI', 'SWEETS', 'OTHER'],
        default: 'OTHER',
    },
    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'products' });
productSchema.index({ organizationId: 1, sku: 1 }, { unique: true });
productSchema.index({ organizationId: 1, categoryId: 1, isActive: 1 });
productSchema.index({ organizationId: 1, barcode: 1 });
exports.Product = mongoose_1.default.model('Product', productSchema);
function resolveProductPriceForShop(product, shopId) {
    if (!shopId || !product.shopPrices?.length)
        return product.defaultSellingPrice;
    const override = product.shopPrices.find((sp) => String(sp.shopId) === String(shopId));
    return override ? override.sellingPrice : product.defaultSellingPrice;
}
