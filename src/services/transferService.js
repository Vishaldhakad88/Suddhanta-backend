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
        return { transfer, items: transferItems, plantName: plant.name, challanNumber };
    });
    await (0, auditService_1.createNotification)({
        organizationId: params.organizationId,
        shopId: params.toShopId,
        title: 'Incoming Stock Dispatch',
        message: `Transfer challan ${result.challanNumber} dispatched from ${result.plantName}`,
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
