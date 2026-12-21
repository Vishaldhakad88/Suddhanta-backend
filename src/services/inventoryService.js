"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.addStock = addStock;
exports.deductStockFEFO = deductStockFEFO;
exports.reserveStockFEFO = reserveStockFEFO;
exports.releaseOrderReservations = releaseOrderReservations;
exports.commitOrderReservations = commitOrderReservations;
const mongoose_1 = __importDefault(require("mongoose"));
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
async function addStock(input, session) {
    if (input.quantity <= 0) {
        throw new apiResponse_1.AppError('Stock quantity must be greater than 0', 400, 'INVALID_QUANTITY');
    }
    const batchNumber = (input.batchNumber || 'GENERAL').toUpperCase().trim();
    const filter = {
        organizationId: new mongoose_1.default.Types.ObjectId(input.organizationId),
        locationType: input.locationType,
        plantId: input.plantId ? new mongoose_1.default.Types.ObjectId(input.plantId) : null,
        shopId: input.shopId ? new mongoose_1.default.Types.ObjectId(input.shopId) : null,
        productId: new mongoose_1.default.Types.ObjectId(input.productId),
        batchNumber,
    };
    let effectiveCostPrice = input.costPrice;
    if (input.costPrice !== undefined && input.costPrice >= 0) {
        const existingInv = await models_1.Inventory.findOne(filter).session(session || null).lean();
        if (existingInv && existingInv.quantityOnHand > 0 && (existingInv.costPrice ?? 0) >= 0) {
            const totalQty = existingInv.quantityOnHand + input.quantity;
            effectiveCostPrice = totalQty > 0
                ? Number((((existingInv.quantityOnHand * (existingInv.costPrice || 0)) + (input.quantity * input.costPrice)) / totalQty).toFixed(2))
                : input.costPrice;
        }
    }
    const setOnInsertFields = {
        ...filter,
        manufacturedDate: input.manufacturedDate || new Date(),
        expiryDate: input.expiryDate || null,
        quantityReserved: 0,
        ...(effectiveCostPrice === undefined ? { costPrice: 0 } : {}),
    };
    let inv = await models_1.Inventory.findOneAndUpdate(filter, {
        $inc: { quantityOnHand: input.quantity },
        $setOnInsert: setOnInsertFields,
        ...(effectiveCostPrice !== undefined ? { $set: { costPrice: effectiveCostPrice } } : {}),
    }, { new: true, upsert: true, session: session || undefined });
    if (inv && !inv.expiryDate && input.expiryDate) {
        inv = await models_1.Inventory.findOneAndUpdate({ _id: inv._id }, { $set: { expiryDate: input.expiryDate } }, { new: true, session: session || undefined });
    }
    if (!inv) {
        throw new apiResponse_1.AppError('Failed to add stock', 500, 'INVENTORY_ERROR');
    }
    await models_1.StockMovement.create([
        {
            organizationId: input.organizationId,
            locationType: input.locationType,
            plantId: input.plantId || null,
            shopId: input.shopId || null,
            productId: input.productId,
            batchNumber,
            movementType: input.movementType,
            quantityChange: input.quantity,
            balanceAfter: inv.quantityOnHand,
            referenceType: input.referenceType,
            referenceId: input.referenceId || null,
            reason: input.reason || '',
            createdBy: input.createdBy || null,
        },
    ], session ? { session } : undefined);
    return inv;
}
function sortBatchesFEFO(batches) {
    return [...batches].sort((a, b) => {
        const expA = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.POSITIVE_INFINITY;
        const expB = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.POSITIVE_INFINITY;
        if (expA !== expB)
            return expA - expB;
        const crtA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const crtB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return crtA - crtB;
    });
}
async function deductStockFEFO(input, session) {
    if (input.quantity <= 0) {
        throw new apiResponse_1.AppError('Deduction quantity must be positive', 400, 'INVALID_QUANTITY');
    }
    const query = {
        organizationId: new mongoose_1.default.Types.ObjectId(input.organizationId),
        locationType: input.locationType,
        plantId: input.plantId ? new mongoose_1.default.Types.ObjectId(input.plantId) : null,
        shopId: input.shopId ? new mongoose_1.default.Types.ObjectId(input.shopId) : null,
        productId: new mongoose_1.default.Types.ObjectId(input.productId),
        $expr: { $gt: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, 0] },
    };
    if (input.batchNumber) {
        query.batchNumber = input.batchNumber.toUpperCase().trim();
    }
    // FEFO ordering: earliest expiry first, nulls last, then oldest created
    const rawBatches = await models_1.Inventory.find(query)
        .sort({ createdAt: 1 })
        .session(session || null);
    const batches = sortBatchesFEFO(rawBatches);
    let remaining = input.quantity;
    const totalAvailable = batches.reduce((sum, b) => sum + Math.max(0, b.quantityOnHand - b.quantityReserved), 0);
    if (totalAvailable < remaining - 1e-6) {
        const product = await models_1.Product.findById(input.productId).lean();
        throw new apiResponse_1.AppError(`Insufficient available stock for ${product?.name || 'product'}. Available: ${totalAvailable}, Required: ${input.quantity}`, 400, 'INSUFFICIENT_STOCK');
    }
    const allocations = [];
    for (const batch of batches) {
        if (remaining <= 0)
            break;
        const available = batch.quantityOnHand - batch.quantityReserved;
        if (available <= 0)
            continue;
        const take = Math.min(remaining, available);
        const updated = await models_1.Inventory.findOneAndUpdate({
            _id: batch._id,
            $expr: { $gte: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, take] },
        }, { $inc: { quantityOnHand: -take } }, { new: true, session: session || undefined });
        if (!updated) {
            throw new apiResponse_1.AppError('Concurrent stock modification detected, please retry', 409, 'STOCK_CONFLICT');
        }
        await models_1.StockMovement.create([
            {
                organizationId: input.organizationId,
                locationType: input.locationType,
                plantId: input.plantId || null,
                shopId: input.shopId || null,
                productId: input.productId,
                batchNumber: batch.batchNumber,
                movementType: input.movementType,
                quantityChange: -take,
                balanceAfter: updated.quantityOnHand,
                referenceType: input.referenceType,
                referenceId: input.referenceId || null,
                reason: input.reason || '',
                createdBy: input.createdBy || null,
            },
        ], session ? { session } : undefined);
        allocations.push({
            inventoryId: String(batch._id),
            batchNumber: batch.batchNumber,
            quantity: take,
            costPrice: batch.costPrice,
            expiryDate: batch.expiryDate,
        });
        await models_1.ProductionBatch.findOneAndUpdate({
            organizationId: input.organizationId,
            locationType: input.locationType,
            plantId: input.plantId || null,
            shopId: input.shopId || null,
            productId: input.productId,
            batchNumber: batch.batchNumber,
            remainingQuantity: { $gte: take },
        }, { $inc: { remainingQuantity: -take } }, { new: true, session: session || undefined }).then(async (pb) => {
            if (pb && pb.remainingQuantity <= 0.0001) {
                await models_1.ProductionBatch.updateOne({ _id: pb._id }, { $set: { remainingQuantity: 0, status: 'DEPLETED' } }, session ? { session } : undefined);
            }
        });
        remaining = Number((remaining - take).toFixed(4));
    }
    if (remaining > 1e-4) {
        throw new apiResponse_1.AppError('Insufficient stock to fulfill full deduction quantity', 400, 'INSUFFICIENT_STOCK');
    }
    return allocations;
}
async function reserveStockFEFO(params, session) {
    const locationType = params.locationType || (params.plantId ? 'PLANT' : 'SHOP');
    const locMatch = locationType === 'PLANT'
        ? { locationType: 'PLANT', plantId: new mongoose_1.default.Types.ObjectId(params.plantId), shopId: null }
        : { locationType: 'SHOP', shopId: new mongoose_1.default.Types.ObjectId(params.shopId), plantId: null };
    const rawBatches = await models_1.Inventory.find({
        organizationId: new mongoose_1.default.Types.ObjectId(params.organizationId),
        ...locMatch,
        productId: new mongoose_1.default.Types.ObjectId(params.productId),
        $expr: { $gt: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, 0] },
    })
        .sort({ createdAt: 1 })
        .session(session || null);
    const batches = sortBatchesFEFO(rawBatches);
    const totalAvailable = batches.reduce((sum, b) => sum + Math.max(0, b.quantityOnHand - b.quantityReserved), 0);
    if (totalAvailable < params.quantity - 1e-6) {
        const product = await models_1.Product.findById(params.productId).lean();
        const locLabel = locationType === 'PLANT' ? 'plant' : 'shop';
        throw new apiResponse_1.AppError(`Insufficient ${locLabel} stock to reserve ${product?.name || 'product'}. Available: ${totalAvailable}, Required: ${params.quantity}`, 400, 'INSUFFICIENT_STOCK');
    }
    let remaining = params.quantity;
    for (const batch of batches) {
        if (remaining <= 0)
            break;
        const available = batch.quantityOnHand - batch.quantityReserved;
        if (available <= 0)
            continue;
        const take = Math.min(remaining, available);
        const updated = await models_1.Inventory.findOneAndUpdate({
            _id: batch._id,
            $expr: { $gte: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, take] },
        }, { $inc: { quantityReserved: take } }, { new: true, session: session || undefined });
        if (!updated) {
            throw new apiResponse_1.AppError('Stock reservation conflict, please retry', 409, 'STOCK_CONFLICT');
        }
        await models_1.InventoryReservation.create([
            {
                organizationId: params.organizationId,
                locationType,
                shopId: locationType === 'SHOP' ? params.shopId : null,
                plantId: locationType === 'PLANT' ? params.plantId : null,
                orderId: params.orderId,
                productId: params.productId,
                inventoryId: batch._id,
                batchNumber: batch.batchNumber,
                quantity: take,
                status: 'RESERVED',
                createdBy: params.createdBy || null,
            },
        ], session ? { session } : undefined);
        await models_1.StockMovement.create([
            {
                organizationId: params.organizationId,
                locationType,
                shopId: locationType === 'SHOP' ? params.shopId : null,
                plantId: locationType === 'PLANT' ? params.plantId : null,
                productId: params.productId,
                batchNumber: batch.batchNumber,
                movementType: 'RESERVE',
                quantityChange: 0,
                balanceAfter: updated.quantityOnHand,
                referenceType: 'ORDER',
                referenceId: params.orderId,
                reason: `Reserved ${take} for online order`,
                createdBy: params.createdBy || null,
            },
        ], session ? { session } : undefined);
        remaining = Number((remaining - take).toFixed(4));
    }
}
async function releaseOrderReservations(params, session) {
    const reservations = await models_1.InventoryReservation.find({
        organizationId: params.organizationId,
        orderId: params.orderId,
        status: 'RESERVED',
    }).session(session || null);
    for (const resv of reservations) {
        const updated = await models_1.Inventory.findOneAndUpdate({ _id: resv.inventoryId, quantityReserved: { $gte: resv.quantity } }, { $inc: { quantityReserved: -resv.quantity } }, { new: true, session: session || undefined });
        if (!updated) {
            throw new apiResponse_1.AppError('Failed to release reserved stock for order', 409, 'RESERVATION_RELEASE_ERROR');
        }
        resv.status = 'RELEASED';
        await resv.save(session ? { session } : undefined);
        const resvLocType = resv.locationType || (resv.plantId ? 'PLANT' : 'SHOP');
        await models_1.StockMovement.create([
            {
                organizationId: params.organizationId,
                locationType: resvLocType,
                shopId: resvLocType === 'SHOP' ? resv.shopId : null,
                plantId: resvLocType === 'PLANT' ? resv.plantId : null,
                productId: resv.productId,
                batchNumber: resv.batchNumber,
                movementType: 'RELEASE',
                quantityChange: 0,
                balanceAfter: updated.quantityOnHand,
                referenceType: 'ORDER',
                referenceId: params.orderId,
                reason: params.reason || 'Released reserved stock',
                createdBy: params.createdBy || null,
            },
        ], session ? { session } : undefined);
    }
}
async function commitOrderReservations(params, session) {
    const reservations = await models_1.InventoryReservation.find({
        organizationId: params.organizationId,
        orderId: params.orderId,
        status: 'RESERVED',
    }).session(session || null);
    for (const resv of reservations) {
        const updated = await models_1.Inventory.findOneAndUpdate({
            _id: resv.inventoryId,
            quantityOnHand: { $gte: resv.quantity },
            quantityReserved: { $gte: resv.quantity },
        }, {
            $inc: {
                quantityOnHand: -resv.quantity,
                quantityReserved: -resv.quantity,
            },
        }, { new: true, session: session || undefined });
        if (!updated) {
            throw new apiResponse_1.AppError('Failed to commit reserved stock for order', 409, 'RESERVATION_COMMIT_ERROR');
        }
        const resvLocType = resv.locationType || (resv.plantId ? 'PLANT' : 'SHOP');
        await models_1.ProductionBatch.findOneAndUpdate({
            organizationId: params.organizationId,
            locationType: resvLocType,
            shopId: resvLocType === 'SHOP' ? resv.shopId : null,
            plantId: resvLocType === 'PLANT' ? resv.plantId : null,
            productId: resv.productId,
            batchNumber: resv.batchNumber,
            remainingQuantity: { $gte: resv.quantity },
        }, { $inc: { remainingQuantity: -resv.quantity } }, { new: true, session: session || undefined }).then(async (pb) => {
            if (pb && pb.remainingQuantity <= 0.0001) {
                await models_1.ProductionBatch.updateOne({ _id: pb._id }, { $set: { remainingQuantity: 0, status: 'DEPLETED' } }, session ? { session } : undefined);
            }
        });
        resv.status = 'COMMITTED';
        await resv.save(session ? { session } : undefined);
        await models_1.StockMovement.create([
            {
                organizationId: params.organizationId,
                locationType: resvLocType,
                shopId: resvLocType === 'SHOP' ? resv.shopId : null,
                plantId: resvLocType === 'PLANT' ? resv.plantId : null,
                productId: resv.productId,
                batchNumber: resv.batchNumber,
                movementType: 'ORDER_COMMIT',
                quantityChange: -resv.quantity,
                balanceAfter: updated.quantityOnHand,
                referenceType: 'ORDER',
                referenceId: params.orderId,
                reason: 'Committed stock on order completion',
                createdBy: params.createdBy || null,
            },
        ], session ? { session } : undefined);
    }
}
