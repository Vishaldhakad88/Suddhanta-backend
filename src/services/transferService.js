"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAndDispatchStockTransfer = createAndDispatchStockTransfer;
exports.receiveStockTransfer = receiveStockTransfer;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
const auditService_1 = require("./auditService");
const inventoryService_1 = require("./inventoryService");
async function createAndDispatchStockTransfer(params) {
    if (!params.items.length) {
        throw new apiResponse_1.AppError('Transfer must contain at least one product', 400, 'EMPTY_TRANSFER');
    }
    return (0, transaction_1.runInTransaction)(async (session) => {
        const [plant, shop] = await Promise.all([
            models_1.Plant.findOne({ _id: params.fromPlantId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null),
            models_1.Shop.findOne({ _id: params.toShopId, organizationId: params.organizationId, isActive: true, isDeleted: false }).session(session || null),
        ]);
        if (!plant)
            throw new apiResponse_1.AppError('Source plant not found or inactive', 404, 'PLANT_NOT_FOUND');
        if (!shop)
            throw new apiResponse_1.AppError('Destination shop not found or inactive', 404, 'SHOP_NOT_FOUND');
        const challanNumber = `TRN-${Date.now().toString().slice(-7)}`;
        const transferObjectId = new mongoose_1.default.Types.ObjectId();
        const transferItemsData = [];
        for (const item of params.items) {
            const product = await models_1.Product.findOne({
                _id: item.productId,
                organizationId: params.organizationId,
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
                transferItemsData.push({
                    organizationId: params.organizationId,
                    stockTransferId: transferObjectId,
                    productId: product._id,
                    batchNumber: alloc.batchNumber,
                    expiryDate: alloc.expiryDate,
                    sentQuantity: alloc.quantity,
                    unitCost: alloc.costPrice || product.purchasePrice,
                });
            }
        }
        const [transfer] = await models_1.StockTransfer.create([
            {
                _id: transferObjectId,
                organizationId: params.organizationId,
                challanNumber,
                fromPlantId: params.fromPlantId,
                toShopId: params.toShopId,
                status: constants_1.TRANSFER_STATUS.DISPATCHED,
                dispatchedBy: params.userId,
                dispatchedAt: new Date(),
                notes: params.notes || '',
                createdBy: params.userId,
            },
        ], session ? { session } : undefined);
        const transferItems = await models_1.StockTransferItem.insertMany(transferItemsData, { session: session || undefined });
        await (0, auditService_1.recordAuditLog)({
            organizationId: params.organizationId,
            actorUserId: params.userId,
            actorRole: params.userRole,
            plantId: params.fromPlantId,
            shopId: params.toShopId,
            action: 'DISPATCH_STOCK_TRANSFER',
            entityType: 'StockTransfer',
            entityId: String(transfer._id),
            afterData: { challanNumber, itemCount: transferItems.length },
        }, session);
        await (0, auditService_1.createNotification)({
            organizationId: params.organizationId,
            shopId: params.toShopId,
            title: 'Incoming Stock Dispatch',
            message: `Transfer challan ${challanNumber} dispatched from ${plant.name}`,
            type: 'TRANSFER',
            referenceType: 'STOCK_TRANSFER',
            referenceId: String(transfer._id),
        });
        return { transfer, items: transferItems };
    });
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
        if (transfer.status !== constants_1.TRANSFER_STATUS.DISPATCHED) {
            throw new apiResponse_1.AppError(`Transfer cannot be received in status ${transfer.status}`, 400, 'INVALID_TRANSFER_STATUS');
        }
        const dbItems = await models_1.StockTransferItem.find({ stockTransferId: transfer._id }).session(session || null);
        let anyDiscrepancy = false;
        for (const dbItem of dbItems) {
            const inputItem = params.items.find((i) => String(i.transferItemId) === String(dbItem._id));
            const received = inputItem ? inputItem.receivedQuantity : dbItem.sentQuantity;
            const damaged = inputItem ? inputItem.damagedQuantity || 0 : 0;
            const shortage = inputItem ? inputItem.shortageQuantity || 0 : 0;
            if (received + damaged + shortage > dbItem.sentQuantity + 0.001) {
                throw new apiResponse_1.AppError('Received + damaged + shortage cannot exceed sent quantity', 400, 'INVALID_RECEIVE_QTY');
            }
            if (damaged > 0 || shortage > 0 || received < dbItem.sentQuantity) {
                anyDiscrepancy = true;
            }
            dbItem.receivedQuantity = received;
            dbItem.damagedQuantity = damaged;
            dbItem.shortageQuantity = shortage;
            await dbItem.save(session ? { session } : undefined);
            if (received > 0) {
                await (0, inventoryService_1.addStock)({
                    organizationId: params.organizationId,
                    locationType: 'SHOP',
                    shopId: params.shopId,
                    productId: String(dbItem.productId),
                    batchNumber: dbItem.batchNumber,
                    expiryDate: dbItem.expiryDate,
                    quantity: received,
                    costPrice: dbItem.unitCost,
                    movementType: 'TRANSFER_IN',
                    referenceType: 'STOCK_TRANSFER',
                    referenceId: String(transfer._id),
                    reason: `Received via Challan ${transfer.challanNumber}`,
                    createdBy: params.userId,
                }, session);
            }
        }
        transfer.status = anyDiscrepancy ? constants_1.TRANSFER_STATUS.PARTIAL_RECEIVED : constants_1.TRANSFER_STATUS.RECEIVED;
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
