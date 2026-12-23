"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAndDispatchStockTransfer = createAndDispatchStockTransfer;
exports.receiveStockTransfer = receiveStockTransfer;
exports.recordShopTransferPayment = recordShopTransferPayment;
exports.recordTransferPayment = recordTransferPayment;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
const auditService_1 = require("./auditService");
const galaService_1 = require("./galaService");
const inventoryService_1 = require("./inventoryService");
async function syncTransferGala(params, session) {
    const accountType = params.paymentMethod === 'ONLINE' ? constants_1.GALA_TYPES.ONLINE_GALA : constants_1.GALA_TYPES.CASH_GALA;
    await (0, galaService_1.recordGalaTransaction)({
        organizationId: params.organizationId,
        locationType: 'SHOP',
        plantId: null,
        shopId: String(params.toShopId),
        accountType,
        idempotencyKey: `${params.idempotencyBase}:SHOP_OUT`,
        transactionType: 'TRANSFER_SETTLEMENT',
        direction: 'OUT',
        amount: params.amount,
        referenceType: 'STOCK_TRANSFER',
        referenceId: String(params.transferId),
        reason: `Stock transfer payment sent (${params.challanNumber})`,
        createdBy: params.userId,
    }, session);
    await (0, galaService_1.recordGalaTransaction)({
        organizationId: params.organizationId,
        locationType: 'PLANT',
        plantId: String(params.fromPlantId),
        shopId: null,
        accountType,
        idempotencyKey: `${params.idempotencyBase}:PLANT_IN`,
        transactionType: 'TRANSFER_SETTLEMENT',
        direction: 'IN',
        amount: params.amount,
        referenceType: 'STOCK_TRANSFER',
        referenceId: String(params.transferId),
        reason: `Stock transfer payment received (${params.challanNumber})`,
        createdBy: params.userId,
    }, session);
}
async function createAndDispatchStockTransfer(params) {
    if (!params.items.length) {
        throw new apiResponse_1.AppError('Transfer must contain at least one product', 400, 'EMPTY_TRANSFER');
    }
    if (params.idempotencyKey) {
        const existing = await models_1.StockTransfer.findOne({
            organizationId: params.organizationId,
            idempotencyKey: params.idempotencyKey,
        }).lean();
        if (existing) {
            const existingItems = await models_1.StockTransferItem.find({ stockTransferId: existing._id }).lean();
            return { transfer: existing, items: existingItems, duplicatePrevented: true };
        }
    }
    let result;
    result = await (0, transaction_1.runInTransaction)(async (session) => {
        const [plant, shop] = await Promise.all([
            models_1.Plant.findOne({ _id: params.fromPlantId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null),
            models_1.Shop.findOne({ _id: params.toShopId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null),
        ]);
        if (!plant)
            throw new apiResponse_1.AppError('Source plant not found or inactive', 404, 'PLANT_NOT_FOUND');
        if (!shop)
            throw new apiResponse_1.AppError('Destination shop not found or inactive', 404, 'SHOP_NOT_FOUND');
        const requestedPaid = Number(params.paidAmount || 0);
        if (requestedPaid > 0 && params.updateGala) {
            const { cashGala, onlineGala } = await (0, galaService_1.ensureLocationGalaAccounts)(params.organizationId, 'SHOP', null, params.toShopId, session);
            const shopAcc = params.paymentMethod === 'ONLINE' ? onlineGala : cashGala;
            if ((shopAcc?.currentBalance || 0) < requestedPaid) {
                throw new apiResponse_1.AppError(`Insufficient balance in Shop ${(params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH')} Gala (Available: ₹${shopAcc?.currentBalance || 0}, Required: ₹${requestedPaid})`, 400, 'INSUFFICIENT_GALA_BALANCE');
            }
        }
        const challanNumber = `TRN-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 899)}`;
        const transferObjectId = new mongoose_1.default.Types.ObjectId();
        const transferItemsData = [];
        for (const item of params.items) {
            const product = await models_1.Product.findOne({
                _id: item.productId,
                organizationId: params.organizationId,
                isDeleted: false,
            }).session(session || null);
            if (!product) {
                throw new apiResponse_1.AppError(`Product not found: ${item.productId}`, 404, 'PRODUCT_NOT_FOUND');
            }
            const allocations = await (0, inventoryService_1.deductStockFEFO)({
                organizationId: params.organizationId,
                locationType: 'PLANT',
                plantId: params.fromPlantId,
                productId: item.productId,
                batchNumber: item.batchNumber,
                quantity: item.quantity,
                movementType: 'TRANSFER_OUT',
                referenceType: 'STOCK_TRANSFER',
                referenceId: String(transferObjectId),
                reason: `Dispatched to ${shop.name} (${challanNumber})`,
                createdBy: params.userId,
            }, session);
            for (const alloc of allocations) {
                const unitCost = Number((alloc.costPrice || product.purchasePrice || 0).toFixed(2));
                const unitRate = item.unitRate !== undefined && item.unitRate !== null && Number(item.unitRate) >= 0
                    ? Number(Number(item.unitRate).toFixed(2))
                    : Number((product.purchasePrice || alloc.costPrice || product.defaultSellingPrice || 0).toFixed(2));
                const lineTotal = Number((alloc.quantity * unitRate).toFixed(2));
                transferItemsData.push({
                    organizationId: params.organizationId,
                    stockTransferId: transferObjectId,
                    productId: product._id,
                    batchNumber: alloc.batchNumber,
                    expiryDate: alloc.expiryDate,
                    sentQuantity: alloc.quantity,
                    unitCost,
                    unitRate,
                    lineTotal,
                });
            }
        }
        const totalAmount = Number(transferItemsData.reduce((sum, it) => sum + Number(it.lineTotal || 0), 0).toFixed(2));
        const rawPaid = Number(params.paidAmount || 0);
        if (rawPaid < 0) {
            throw new apiResponse_1.AppError('Paid amount cannot be negative', 400, 'INVALID_PAYMENT_AMOUNT');
        }
        if (rawPaid > totalAmount + 0.01) {
            throw new apiResponse_1.AppError(`Paid amount (₹${rawPaid.toFixed(2)}) cannot exceed total transfer bill (₹${totalAmount.toFixed(2)})`, 400, 'INVALID_PAYMENT_AMOUNT');
        }
        const paidAmount = Number(Math.min(totalAmount, rawPaid).toFixed(2));
        const pendingAmount = Number(Math.max(0, totalAmount - paidAmount).toFixed(2));
        const paymentStatus = totalAmount <= 0
            ? 'PAID'
            : pendingAmount <= 0.009
                ? 'PAID'
                : paidAmount > 0
                    ? 'PARTIAL'
                    : 'UNPAID';
        const initialPayments = paidAmount > 0
            ? [
                {
                    amount: paidAmount,
                    paymentMethod: params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH',
                    note: params.paymentNote || 'Paid at dispatch',
                    idempotencyKey: params.idempotencyKey ? `${params.idempotencyKey}:init` : null,
                    paidAt: new Date(),
                    recordedBy: params.userId,
                },
            ]
            : [];
        const [transfer] = await models_1.StockTransfer.create([
            {
                _id: transferObjectId,
                organizationId: params.organizationId,
                challanNumber,
                fromPlantId: params.fromPlantId,
                toShopId: params.toShopId,
                status: constants_1.TRANSFER_STATUS.DISPATCHED,
                totalAmount,
                paidAmount,
                pendingAmount,
                paymentStatus,
                payments: initialPayments,
                idempotencyKey: params.idempotencyKey || undefined,
                dispatchedBy: params.userId,
                dispatchedAt: new Date(),
                notes: params.notes || '',
                createdBy: params.userId,
            },
        ], session ? { session } : undefined);
        const transferItems = await models_1.StockTransferItem.insertMany(transferItemsData, { session: session || undefined });
        if (paidAmount > 0 && params.updateGala) {
            await syncTransferGala({
                organizationId: params.organizationId,
                fromPlantId: params.fromPlantId,
                toShopId: params.toShopId,
                transferId: transfer._id,
                challanNumber,
                amount: paidAmount,
                paymentMethod: params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH',
                idempotencyBase: `TRN-PAY:${transfer._id}:INIT`,
                userId: params.userId,
            }, session);
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.userId,
            actorRole: params.userRole,
            plantId: params.fromPlantId,
            shopId: params.toShopId,
            action: 'DISPATCH_STOCK_TRANSFER',
            entityType: 'StockTransfer',
            entityId: String(transfer._id),
            afterData: { challanNumber, itemCount: transferItems.length, totalAmount, paidAmount, pendingAmount },
        }, session);
        return { transfer, items: transferItems, plantName: plant.name, challanNumber };
    });
    await (0, auditService_1.createNotification)({
        organizationId: params.organizationId,
        shopId: params.toShopId,
        title: 'Incoming Stock Dispatch',
        message: `Transfer challan ${result.challanNumber} dispatched from ${result.plantName} (Bill: ₹${result.transfer.totalAmount.toFixed(2)}, Due: ₹${result.transfer.pendingAmount.toFixed(2)})`,
        type: 'TRANSFER',
        referenceType: 'STOCK_TRANSFER',
        referenceId: String(result.transfer._id),
    });
    return { transfer: result.transfer, items: result.items };
}
async function receiveStockTransfer(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const transfer = await models_1.StockTransfer.findOne({
            _id: params.transferId,
            organizationId: params.organizationId,
            toShopId: params.shopId,
        }).session(session || null);
        if (!transfer) {
            throw new apiResponse_1.AppError('Stock transfer not found for this shop', 404, 'TRANSFER_NOT_FOUND');
        }
        if (![constants_1.TRANSFER_STATUS.DISPATCHED, constants_1.TRANSFER_STATUS.PARTIAL_RECEIVED].includes(transfer.status)) {
            throw new apiResponse_1.AppError(`Transfer cannot be received in status ${transfer.status}`, 400, 'INVALID_TRANSFER_STATUS');
        }
        const shopDoc = await models_1.Shop.findOne({
            _id: params.shopId,
            organizationId: params.organizationId,
            isActive: true,
            isDeleted: false,
        }).session(session || null);
        if (!shopDoc) {
            throw new apiResponse_1.AppError('Shop is inactive or not found', 403, 'SHOP_INACTIVE');
        }
        const seenItemIds = new Set();
        for (const it of params.items || []) {
            const key = String(it.transferItemId);
            if (seenItemIds.has(key)) {
                throw new apiResponse_1.AppError('Duplicate transfer item in request', 400, 'DUPLICATE_ITEM');
            }
            seenItemIds.add(key);
        }
        const dbItems = await models_1.StockTransferItem.find({ stockTransferId: transfer._id }).session(session || null);
        let anyRemaining = false;
        let anyQtyChanged = false;
        for (const dbItem of dbItems) {
            const inputItem = params.items.find((i) => String(i.transferItemId) === String(dbItem._id));
            const addReceived = inputItem ? Number(inputItem.receivedQuantity || 0) : 0;
            const addDamaged = inputItem ? Number(inputItem.damagedQuantity || 0) : 0;
            const addShortage = inputItem ? Number(inputItem.shortageQuantity || 0) : 0;
            const nextReceived = Number(((dbItem.receivedQuantity || 0) + addReceived).toFixed(4));
            const nextDamaged = Number(((dbItem.damagedQuantity || 0) + addDamaged).toFixed(4));
            const nextShortage = Number(((dbItem.shortageQuantity || 0) + addShortage).toFixed(4));
            const totalAccounted = Number((nextReceived + nextDamaged + nextShortage).toFixed(4));
            if (totalAccounted > dbItem.sentQuantity + 1e-6) {
                throw new apiResponse_1.AppError('Received + damaged + shortage cannot exceed sent quantity', 400, 'INVALID_RECEIVE_QTY');
            }
            if (totalAccounted < dbItem.sentQuantity - 1e-6) {
                anyRemaining = true;
            }
            if (addReceived > 0 || addDamaged > 0 || addShortage > 0) {
                anyQtyChanged = true;
                dbItem.receivedQuantity = nextReceived;
                dbItem.damagedQuantity = nextDamaged;
                dbItem.shortageQuantity = nextShortage;
                await dbItem.save(session ? { session } : undefined);
            }
            if (addReceived > 0) {
                await (0, inventoryService_1.addStock)({
                    organizationId: params.organizationId,
                    locationType: 'SHOP',
                    shopId: params.shopId,
                    productId: String(dbItem.productId),
                    batchNumber: dbItem.batchNumber,
                    expiryDate: dbItem.expiryDate,
                    quantity: addReceived,
                    costPrice: dbItem.unitCost,
                    movementType: 'TRANSFER_IN',
                    referenceType: 'STOCK_TRANSFER',
                    referenceId: String(transfer._id),
                    reason: `Received via Challan ${transfer.challanNumber}`,
                    createdBy: params.userId,
                }, session);
            }
            if (addDamaged > 0 || addShortage > 0) {
                await models_1.StockMovement.create([
                    {
                        organizationId: params.organizationId,
                        locationType: 'SHOP',
                        shopId: params.shopId,
                        productId: dbItem.productId,
                        batchNumber: dbItem.batchNumber,
                        movementType: addDamaged > 0 ? 'DAMAGE' : 'ADJUSTMENT',
                        quantityChange: 0,
                        balanceAfter: 0,
                        referenceType: 'STOCK_TRANSFER',
                        referenceId: String(transfer._id),
                        reason: `Transfer discrepancy on Challan ${transfer.challanNumber}: damaged ${addDamaged}, shortage ${addShortage}`,
                        createdBy: params.userId,
                    },
                ], session ? { session } : undefined);
            }
        }
        if (!anyQtyChanged) {
            throw new apiResponse_1.AppError('Please enter valid received, damaged, or shortage quantities', 400, 'NO_ITEMS_RECEIVED');
        }
        transfer.status = anyRemaining ? constants_1.TRANSFER_STATUS.PARTIAL_RECEIVED : constants_1.TRANSFER_STATUS.RECEIVED;
        transfer.receivedBy = new mongoose_1.default.Types.ObjectId(params.userId);
        transfer.receivedAt = new Date();
        transfer.approvedBy = new mongoose_1.default.Types.ObjectId(params.userId);
        transfer.approvedAt = new Date();
        if (params.notes) {
            transfer.notes = `${transfer.notes ? `${transfer.notes} | ` : ''}${params.notes}`;
        }
        await transfer.save(session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.userId,
            actorRole: params.userRole,
            plantId: String(transfer.fromPlantId),
            shopId: params.shopId,
            action: 'RECEIVE_STOCK_TRANSFER',
            entityType: 'StockTransfer',
            entityId: String(transfer._id),
            afterData: { status: transfer.status },
        }, session);
        return { transfer, items: dbItems };
    });
}
async function recordTransferPayment(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const filter = {
            _id: params.transferId,
            organizationId: params.organizationId,
        };
        if (params.plantId) {
            filter.fromPlantId = params.plantId;
        }
        if (params.shopId) {
            filter.toShopId = params.shopId;
        }
        const transfer = await models_1.StockTransfer.findOne(filter).session(session || null);
        if (!transfer) {
            throw new apiResponse_1.AppError('Stock transfer not found', 404, 'TRANSFER_NOT_FOUND');
        }
        if ([constants_1.TRANSFER_STATUS.CANCELLED, constants_1.TRANSFER_STATUS.REJECTED, constants_1.TRANSFER_STATUS.DRAFT].includes(transfer.status)) {
            throw new apiResponse_1.AppError(`Payments cannot be recorded for transfer in status ${transfer.status}`, 400, 'INVALID_TRANSFER_STATUS');
        }
        if (params.idempotencyKey && (transfer.payments || []).some((p) => p.idempotencyKey === params.idempotencyKey)) {
            const populated = await models_1.StockTransfer.findById(transfer._id)
                .populate('fromPlantId', 'name code')
                .populate('toShopId', 'name code')
                .populate('payments.recordedBy', 'name role')
                .session(session || null)
                .lean();
            return { transfer: populated || transfer, duplicatePrevented: true };
        }
        const totalAmount = Number((transfer.totalAmount || 0).toFixed(2));
        const currentPaid = Number((transfer.paidAmount || 0).toFixed(2));
        const currentPending = Number(Math.max(0, totalAmount - currentPaid).toFixed(2));
        if (currentPending <= 0.009) {
            throw new apiResponse_1.AppError('This transfer challan is already fully paid', 400, 'TRANSFER_ALREADY_PAID');
        }
        const amount = Number(Number(params.amount || 0).toFixed(2));
        if (amount <= 0) {
            throw new apiResponse_1.AppError('Payment amount must be greater than zero', 400, 'INVALID_PAYMENT_AMOUNT');
        }
        if (amount > currentPending + 0.01) {
            throw new apiResponse_1.AppError(`Payment amount (₹${amount.toFixed(2)}) exceeds pending balance (₹${currentPending.toFixed(2)})`, 400, 'EXCEEDS_PENDING_BALANCE');
        }
        const appliedAmount = Number(Math.min(amount, currentPending).toFixed(2));
        const nextPaid = Number((currentPaid + appliedAmount).toFixed(2));
        const nextPending = Number(Math.max(0, totalAmount - nextPaid).toFixed(2));
        const nextPaymentStatus = nextPending <= 0.009 ? 'PAID' : 'PARTIAL';
        const paymentSubId = new mongoose_1.default.Types.ObjectId();
        if (params.updateGala) {
            await syncTransferGala({
                organizationId: params.organizationId,
                fromPlantId: transfer.fromPlantId,
                toShopId: transfer.toShopId,
                transferId: transfer._id,
                challanNumber: transfer.challanNumber,
                amount: appliedAmount,
                paymentMethod: params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH',
                idempotencyBase: `TRN-PAY:${transfer._id}:${paymentSubId}`,
                userId: params.userId,
            }, session);
        }
        transfer.payments.push({
            _id: paymentSubId,
            amount: appliedAmount,
            paymentMethod: params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH',
            note: params.note || 'Transfer settlement payment',
            idempotencyKey: params.idempotencyKey || null,
            paidAt: new Date(),
            recordedBy: params.userId,
        });
        transfer.paidAmount = nextPaid;
        transfer.pendingAmount = nextPending;
        transfer.paymentStatus = nextPaymentStatus;
        await transfer.save(session ? { session } : undefined);
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.userId,
            actorRole: params.userRole,
            plantId: String(transfer.fromPlantId),
            shopId: String(transfer.toShopId),
            action: 'RECORD_TRANSFER_PAYMENT',
            entityType: 'StockTransfer',
            entityId: String(transfer._id),
            afterData: {
                challanNumber: transfer.challanNumber,
                paidNow: appliedAmount,
                paidAmount: nextPaid,
                pendingAmount: nextPending,
                paymentStatus: nextPaymentStatus,
            },
        }, session);
        const populated = await models_1.StockTransfer.findById(transfer._id)
            .populate('fromPlantId', 'name code')
            .populate('toShopId', 'name code')
            .populate('payments.recordedBy', 'name role')
            .session(session || null)
            .lean();
        return { transfer: populated || transfer, duplicatePrevented: false };
    });
}
async function recordShopTransferPayment(params) {
    return (0, transaction_1.runInTransaction)(async (session) => {
        const filter = {
            organizationId: params.organizationId,
            toShopId: params.toShopId,
            status: { $nin: [constants_1.TRANSFER_STATUS.CANCELLED, constants_1.TRANSFER_STATUS.REJECTED, constants_1.TRANSFER_STATUS.DRAFT] },
        };
        if (params.fromPlantId) {
            filter.fromPlantId = params.fromPlantId;
        }
        if (params.idempotencyKey) {
            const existingDup = await models_1.StockTransfer.findOne({
                ...filter,
                'payments.idempotencyKey': params.idempotencyKey,
            })
                .select('_id challanNumber')
                .session(session || null)
                .lean();
            if (existingDup) {
                return { settledTransfers: [], totalApplied: 0, remainingShopPending: 0, duplicatePrevented: true };
            }
        }
        const rawTransfers = await models_1.StockTransfer.find(filter)
            .sort({ createdAt: 1, _id: 1 })
            .session(session || null);
        const pendingTransfers = rawTransfers.filter((tr) => {
            const total = Number((tr.totalAmount || 0).toFixed(2));
            const paid = Number((tr.paidAmount || 0).toFixed(2));
            return total - paid > 0.009;
        });
        if (!pendingTransfers.length) {
            throw new apiResponse_1.AppError('No pending transfer balance due for this shop', 400, 'NO_PENDING_BALANCE');
        }
        if (params.priorityTransferId) {
            const pIdx = pendingTransfers.findIndex((tr) => String(tr._id) === String(params.priorityTransferId));
            if (pIdx > 0) {
                const [priority] = pendingTransfers.splice(pIdx, 1);
                pendingTransfers.unshift(priority);
            }
        }
        const totalShopPending = Number(pendingTransfers.reduce((sum, tr) => {
            const total = Number((tr.totalAmount || 0).toFixed(2));
            const paid = Number((tr.paidAmount || 0).toFixed(2));
            return sum + Math.max(0, total - paid);
        }, 0).toFixed(2));
        const amount = Number(Number(params.amount || 0).toFixed(2));
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new apiResponse_1.AppError('Payment amount must be greater than zero', 400, 'INVALID_PAYMENT_AMOUNT');
        }
        if (amount > totalShopPending + 0.01) {
            throw new apiResponse_1.AppError(`Payment amount (₹${amount.toFixed(2)}) exceeds shop total pending balance (₹${totalShopPending.toFixed(2)})`, 400, 'EXCEEDS_PENDING_BALANCE');
        }
        let remaining = Number(Math.min(amount, totalShopPending).toFixed(2));
        const settledTransfers = [];
        const method = params.paymentMethod === 'ONLINE' ? 'ONLINE' : 'CASH';
        const batchNote = params.note ? String(params.note).trim() : '';
        for (const transfer of pendingTransfers) {
            if (remaining <= 0.009)
                break;
            const totalAmount = Number((transfer.totalAmount || 0).toFixed(2));
            const currentPaid = Number((transfer.paidAmount || 0).toFixed(2));
            const currentPending = Number(Math.max(0, totalAmount - currentPaid).toFixed(2));
            if (currentPending <= 0.009)
                continue;
            const appliedAmount = Number(Math.min(remaining, currentPending).toFixed(2));
            const nextPaid = Number((currentPaid + appliedAmount).toFixed(2));
            const nextPending = Number(Math.max(0, totalAmount - nextPaid).toFixed(2));
            const nextPaymentStatus = nextPending <= 0.009 ? 'PAID' : 'PARTIAL';
            const paymentSubId = new mongoose_1.default.Types.ObjectId();
            if (params.updateGala) {
                await syncTransferGala({
                    organizationId: params.organizationId,
                    fromPlantId: transfer.fromPlantId,
                    toShopId: transfer.toShopId,
                    transferId: transfer._id,
                    challanNumber: transfer.challanNumber,
                    amount: appliedAmount,
                    paymentMethod: method,
                    idempotencyBase: `TRN-PAY:${transfer._id}:${paymentSubId}`,
                    userId: params.userId,
                }, session);
            }
            transfer.payments.push({
                _id: paymentSubId,
                amount: appliedAmount,
                paymentMethod: method,
                note: batchNote || 'Shop total transfer settlement (auto-adjusted)',
                idempotencyKey: params.idempotencyKey || null,
                paidAt: new Date(),
                recordedBy: params.userId,
            });
            transfer.paidAmount = nextPaid;
            transfer.pendingAmount = nextPending;
            transfer.paymentStatus = nextPaymentStatus;
            await transfer.save(session ? { session } : undefined);
            await (0, auditService_1.recordAuditLog)({
                organizationId: params.organizationId,
                actorUserId: params.userId,
                actorRole: params.userRole,
                plantId: String(transfer.fromPlantId),
                shopId: String(transfer.toShopId),
                action: 'RECORD_TRANSFER_PAYMENT',
                entityType: 'StockTransfer',
                entityId: String(transfer._id),
                afterData: {
                    challanNumber: transfer.challanNumber,
                    paidNow: appliedAmount,
                    paidAmount: nextPaid,
                    pendingAmount: nextPending,
                    paymentStatus: nextPaymentStatus,
                    autoAdjustedFromShopTotal: true,
                },
            }, session);
            settledTransfers.push({
                _id: transfer._id,
                challanNumber: transfer.challanNumber,
                appliedAmount,
                paidAmount: nextPaid,
                pendingAmount: nextPending,
                paymentStatus: nextPaymentStatus,
            });
            remaining = Number((remaining - appliedAmount).toFixed(2));
        }
        const totalApplied = Number(settledTransfers.reduce((s, t) => s + t.appliedAmount, 0).toFixed(2));
        const remainingShopPending = Number(Math.max(0, totalShopPending - totalApplied).toFixed(2));
        return { settledTransfers, totalApplied, remainingShopPending, duplicatePrevented: false };
    });
}
