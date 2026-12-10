import mongoose from 'mongoose';
import { Plant, Product, Shop, StockTransfer, StockTransferItem } from '../models';
import { AppError } from '../utils/apiResponse';
import { TRANSFER_STATUS } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';
import { createNotification, recordAuditLog } from './auditService';
import { addStock, deductStockFEFO } from './inventoryService';

export async function createAndDispatchStockTransfer(params: {
  organizationId: string;
  fromPlantId: string;
  toShopId: string;
  userId: string;
  userRole: string;
  notes?: string;
  items: Array<{ productId: string; quantity: number; batchNumber?: string }>;
}) {
  if (!params.items.length) {
    throw new AppError('Transfer must contain at least one product', 400, 'EMPTY_TRANSFER');
  }

  return runInTransaction(async (session) => {
    const [plant, shop] = await Promise.all([
      Plant.findOne({ _id: params.fromPlantId, organizationId: params.organizationId, isDeleted: false }).session(
        session || null
      ),
      Shop.findOne({ _id: params.toShopId, organizationId: params.organizationId, isDeleted: false }).session(
        session || null
      ),
    ]);

    if (!plant) throw new AppError('Source plant not found', 404, 'PLANT_NOT_FOUND');
    if (!shop) throw new AppError('Destination shop not found', 404, 'SHOP_NOT_FOUND');

    const challanNumber = `TRN-${Date.now().toString().slice(-7)}`;
    const transferObjectId = new mongoose.Types.ObjectId();

    const transferItemsData: Array<{
      organizationId: string;
      stockTransferId: mongoose.Types.ObjectId;
      productId: mongoose.Types.ObjectId;
      batchNumber: string;
      expiryDate: Date | null;
      sentQuantity: number;
      unitCost: number;
    }> = [];

    for (const item of params.items) {
      const product = await Product.findOne({
        _id: item.productId,
        organizationId: params.organizationId,
      }).session(session || null);
      if (!product) {
        throw new AppError(`Product not found: ${item.productId}`, 404, 'PRODUCT_NOT_FOUND');
      }

      const allocations = await deductStockFEFO(
        {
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
        },
        session
      );

      for (const alloc of allocations) {
        transferItemsData.push({
          organizationId: params.organizationId,
          stockTransferId: transferObjectId,
          productId: product._id as mongoose.Types.ObjectId,
          batchNumber: alloc.batchNumber,
          expiryDate: alloc.expiryDate,
          sentQuantity: alloc.quantity,
          unitCost: alloc.costPrice || product.purchasePrice,
        });
      }
    }

    const [transfer] = await StockTransfer.create(
      [
        {
          _id: transferObjectId,
          organizationId: params.organizationId,
          challanNumber,
          fromPlantId: params.fromPlantId,
          toShopId: params.toShopId,
          status: TRANSFER_STATUS.DISPATCHED,
          dispatchedBy: params.userId,
          dispatchedAt: new Date(),
          notes: params.notes || '',
          createdBy: params.userId,
        },
      ],
      session ? { session } : undefined
    );

    const transferItems = await StockTransferItem.insertMany(transferItemsData, { session: session || undefined });

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.userId,
        actorRole: params.userRole,
        plantId: params.fromPlantId,
        shopId: params.toShopId,
        action: 'DISPATCH_STOCK_TRANSFER',
        entityType: 'StockTransfer',
        entityId: String(transfer._id),
        afterData: { challanNumber, itemCount: transferItems.length },
      },
      session
    );

    await createNotification({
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

export async function receiveStockTransfer(params: {
  organizationId: string;
  transferId: string;
  shopId: string;
  userId: string;
  userRole: string;
  notes?: string;
  items: Array<{
    transferItemId: string;
    receivedQuantity: number;
    damagedQuantity?: number;
    shortageQuantity?: number;
  }>;
}) {
  return runInTransaction(async (session) => {
    const transfer = await StockTransfer.findOne({
      _id: params.transferId,
      organizationId: params.organizationId,
      toShopId: params.shopId,
    }).session(session || null);

    if (!transfer) {
      throw new AppError('Stock transfer not found for this shop', 404, 'TRANSFER_NOT_FOUND');
    }

    if (transfer.status !== TRANSFER_STATUS.DISPATCHED) {
      throw new AppError(`Transfer cannot be received in status ${transfer.status}`, 400, 'INVALID_TRANSFER_STATUS');
    }

    const dbItems = await StockTransferItem.find({ stockTransferId: transfer._id }).session(session || null);
    let anyDiscrepancy = false;

    for (const dbItem of dbItems) {
      const inputItem = params.items.find((i) => String(i.transferItemId) === String(dbItem._id));
      const received = inputItem ? inputItem.receivedQuantity : dbItem.sentQuantity;
      const damaged = inputItem ? inputItem.damagedQuantity || 0 : 0;
      const shortage = inputItem ? inputItem.shortageQuantity || 0 : 0;

      if (received + damaged + shortage > dbItem.sentQuantity + 0.001) {
        throw new AppError('Received + damaged + shortage cannot exceed sent quantity', 400, 'INVALID_RECEIVE_QTY');
      }
      if (damaged > 0 || shortage > 0 || received < dbItem.sentQuantity) {
        anyDiscrepancy = true;
      }

      dbItem.receivedQuantity = received;
      dbItem.damagedQuantity = damaged;
      dbItem.shortageQuantity = shortage;
      await dbItem.save(session ? { session } : undefined);

      if (received > 0) {
        await addStock(
          {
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
          },
          session
        );
      }
    }

    transfer.status = anyDiscrepancy ? TRANSFER_STATUS.PARTIAL_RECEIVED : TRANSFER_STATUS.RECEIVED;
    transfer.receivedBy = new mongoose.Types.ObjectId(params.userId);
    transfer.receivedAt = new Date();
    transfer.approvedBy = new mongoose.Types.ObjectId(params.userId);
    transfer.approvedAt = new Date();
    if (params.notes) {
      transfer.notes = `${transfer.notes ? `${transfer.notes} | ` : ''}${params.notes}`;
    }
    await transfer.save(session ? { session } : undefined);

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorUserId: params.userId,
        actorRole: params.userRole,
        plantId: String(transfer.fromPlantId),
        shopId: params.shopId,
        action: 'RECEIVE_STOCK_TRANSFER',
        entityType: 'StockTransfer',
        entityId: String(transfer._id),
        afterData: { status: transfer.status },
      },
      session
    );

    return { transfer, items: dbItems };
  });
}
