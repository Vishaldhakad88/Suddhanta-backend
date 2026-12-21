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
exports.InventoryReservation = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const inventoryReservationSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['SHOP', 'PLANT'], default: 'SHOP' },
    shopId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Shop', default: null },
    plantId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Plant', default: null },
    orderId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Order', required: true },
    productId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Product', required: true },
    inventoryId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Inventory', required: true },
    batchNumber: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0.01 },
    status: { type: String, enum: ['RESERVED', 'COMMITTED', 'RELEASED'], default: 'RESERVED' },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'inventoryReservations' });
inventoryReservationSchema.index({ orderId: 1, status: 1 });
inventoryReservationSchema.index({ shopId: 1, productId: 1, status: 1 });
exports.InventoryReservation = mongoose_1.default.model('InventoryReservation', inventoryReservationSchema);
