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
exports.Production = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const inputMaterialSchema = new mongoose_1.Schema({
    productId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Product', default: null },
    materialName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, default: 'Litre' },
    cost: { type: Number, default: 0, min: 0 },
}, { _id: false });
const productionSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], default: 'PLANT' },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    batchNumber: { type: String, required: true, uppercase: true, trim: true },
    productId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Product', required: true },
    milkProductId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Product', default: null },
    productionDate: { type: Date, default: Date.now },
    expiryDate: { type: Date, required: true },
    inputMilkLitres: { type: Number, default: 0, min: 0 },
    milkCostPerLitre: { type: Number, default: 0, min: 0 },
    milkCost: { type: Number, default: 0, min: 0 },
    otherCost: { type: Number, default: 0, min: 0 },
    inputMaterials: { type: [inputMaterialSchema], default: [] },
    outputQuantity: { type: Number, required: true, min: 0.01 },
    wastageQuantity: { type: Number, default: 0, min: 0 },
    fatPercent: { type: Number, default: null, min: 0, max: 100 },
    snfPercent: { type: Number, default: null, min: 0, max: 100 },
    clrReading: { type: Number, default: null, min: 0, max: 100 },
    productionCost: { type: Number, default: 0, min: 0 },
    costPerUnit: { type: Number, default: 0, min: 0 },
    expectedSellingPrice: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], default: 'COMPLETED' },
    notes: { type: String, default: '' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'production' });
productionSchema.index({ organizationId: 1, locationType: 1, plantId: 1, shopId: 1, batchNumber: 1 }, { unique: true });
productionSchema.index({ plantId: 1, shopId: 1, productionDate: -1 });
exports.Production = mongoose_1.default.model('Production', productionSchema);
