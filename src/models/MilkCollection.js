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
exports.MilkCollection = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const milkCollectionSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP'], default: 'PLANT' },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    supplierId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    milkProductId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Product', default: null },
    idempotencyKey: { type: String, default: undefined },
    collectionDate: { type: Date, default: Date.now },
    shift: { type: String, enum: ['MORNING', 'EVENING'], default: 'MORNING' },
    milkType: { type: String, enum: ['COW', 'BUFFALO', 'MIXED'], default: 'COW' },
    quantityLitres: { type: Number, required: true, min: 0.01 },
    fatPercent: { type: Number, required: true, min: 0, max: 15 },
    snfPercent: { type: Number, required: true, min: 0, max: 15 },
    temperature: { type: Number, default: 4.5 },
    lactometerReading: { type: Number, default: 28 },
    qualityStatus: { type: String, enum: ['ACCEPTED', 'REJECTED'], default: 'ACCEPTED' },
    ratePerFat: { type: Number, default: 0, min: 0 },
    ratePerLitre: { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, enum: ['CASH', 'ONLINE', 'CREDIT'], default: 'CREDIT' },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'UNPAID' },
    notes: { type: String, default: '' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'milkCollections' });
milkCollectionSchema.index({ organizationId: 1, plantId: 1, collectionDate: -1 });
milkCollectionSchema.index({ organizationId: 1, shopId: 1, collectionDate: -1 });
milkCollectionSchema.index({ supplierId: 1, collectionDate: -1 });
milkCollectionSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
exports.MilkCollection = mongoose_1.default.model('MilkCollection', milkCollectionSchema);
