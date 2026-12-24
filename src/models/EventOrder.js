"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventOrder = void 0;
const mongoose_1 = __importDefault(require("mongoose"));

const eventOrderItemSchema = new mongoose_1.default.Schema({
    productId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Product', default: null },
    productName: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0.01 },
    unit: { type: String, default: 'kg', trim: true },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
}, { _id: false });

const eventPaymentSchema = new mongoose_1.default.Schema({
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['CASH', 'ONLINE'], default: 'CASH' },
    note: { type: String, default: '', trim: true },
    paidAt: { type: Date, default: Date.now },
    recordedBy: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User', default: null },
}, { _id: true });

const eventOrderSchema = new mongoose_1.default.Schema({
    organizationId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Organization', required: true },
    locationType: { type: String, enum: ['PLANT', 'SHOP', 'ALL'], default: 'ALL' },
    plantId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Plant', default: null },
    shopId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Shop', default: null },
    bookingNumber: { type: String, required: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    eventType: { type: String, enum: ['WEDDING', 'PARTY', 'RELIGIOUS', 'CORPORATE', 'OTHER'], default: 'WEDDING' },
    eventDate: { type: String, required: true, trim: true }, // YYYY-MM-DD
    eventTime: { type: String, default: '10:00', trim: true }, // HH:MM
    venue: { type: String, default: '', trim: true },
    items: { type: [eventOrderItemSchema], default: [] },
    totalAmount: { type: Number, required: true, min: 0, default: 0 },
    advancePaid: { type: Number, required: true, min: 0, default: 0 },
    pendingBalance: { type: Number, required: true, min: 0, default: 0 },
    payments: { type: [eventPaymentSchema], default: [] },
    status: { type: String, enum: ['BOOKED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED'], default: 'BOOKED' },
    notes: { type: String, default: '', trim: true },
    lastEveningReminderDate: { type: String, default: '' },
    lastMorningReminderDate: { type: String, default: '' },
    createdBy: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User', default: null },
    isDeleted: { type: Boolean, default: false },
}, { timestamps: true, collection: 'eventOrders' });

eventOrderSchema.index({ organizationId: 1, eventDate: 1, eventTime: 1 });
eventOrderSchema.index({ organizationId: 1, status: 1, eventDate: 1 });
eventOrderSchema.index({ organizationId: 1, bookingNumber: 1 });

exports.EventOrder = mongoose_1.default.model('EventOrder', eventOrderSchema);
