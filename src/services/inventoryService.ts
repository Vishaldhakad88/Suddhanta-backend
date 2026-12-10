import mongoose, { ClientSession } from 'mongoose';
import {
  Inventory,
  InventoryReservation,
  Product,
  StockMovement,
  StockMovementType,
} from '../models';
import { AppError } from '../utils/apiResponse';

export interface AddStockInput {
  organizationId: string;
  locationType: 'PLANT' | 'SHOP';
  plantId?: string | null;
  shopId?: string | null;
  productId: string;
  batchNumber?: string;
  manufacturedDate?: Date | null;
  expiryDate?: Date | null;
  quantity: number;
  costPrice?: number;
  movementType: StockMovementType;
  referenceType: string;
  referenceId?: string | null;
  reason?: string;
  createdBy?: string | null;
}

export async function addStock(input: AddStockInput, session?: ClientSession | null) {
  if (input.quantity <= 0) {
    throw new AppError('Stock quantity must be greater than 0', 400, 'INVALID_QUANTITY');
  }

  const batchNumber = (input.batchNumber || 'GENERAL').toUpperCase().trim();
  const filter = {
    organizationId: new mongoose.Types.ObjectId(input.organizationId),
    locationType: input.locationType,
    plantId: input.plantId ? new mongoose.Types.ObjectId(input.plantId) : null,
    shopId: input.shopId ? new mongoose.Types.ObjectId(input.shopId) : null,
    productId: new mongoose.Types.ObjectId(input.productId),
    batchNumber,
  };

  let inv = await Inventory.findOne(filter).session(session || null);
  if (!inv) {
    const [created] = await Inventory.create(
      [
        {
          ...filter,
          manufacturedDate: input.manufacturedDate || new Date(),
          expiryDate: input.expiryDate || null,
          quantityOnHand: input.quantity,
          quantityReserved: 0,
          costPrice: input.costPrice ?? 0,
        },
      ],
      session ? { session } : undefined
    );
    inv = created;
  } else {
    inv = await Inventory.findOneAndUpdate(
      { _id: inv._id },
      {
        $inc: { quantityOnHand: input.quantity },
        ...(input.expiryDate ? { $set: { expiryDate: input.expiryDate } } : {}),
        ...(input.costPrice !== undefined ? { $set: { costPrice: input.costPrice } } : {}),
      },
      { new: true, session: session || undefined }
    );
  }

  if (!inv) {
    throw new AppError('Failed to add stock', 500, 'INVENTORY_ERROR');
  }

  await StockMovement.create(
    [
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
    ],
    session ? { session } : undefined
  );

  return inv;
}

export interface DeductStockInput {
  organizationId: string;
  locationType: 'PLANT' | 'SHOP';
  plantId?: string | null;
  shopId?: string | null;
  productId: string;
  batchNumber?: string;
  quantity: number;
  movementType: StockMovementType;
  referenceType: string;
  referenceId?: string | null;
  reason?: string;
  createdBy?: string | null;
}

export async function deductStockFEFO(
  input: DeductStockInput,
  session?: ClientSession | null
): Promise<Array<{ inventoryId: string; batchNumber: string; quantity: number; costPrice: number; expiryDate: Date | null }>> {
  if (input.quantity <= 0) {
    throw new AppError('Deduction quantity must be positive', 400, 'INVALID_QUANTITY');
  }

  const query: Record<string, unknown> = {
    organizationId: new mongoose.Types.ObjectId(input.organizationId),
    locationType: input.locationType,
    plantId: input.plantId ? new mongoose.Types.ObjectId(input.plantId) : null,
    shopId: input.shopId ? new mongoose.Types.ObjectId(input.shopId) : null,
    productId: new mongoose.Types.ObjectId(input.productId),
    $expr: { $gt: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, 0] },
  };
  if (input.batchNumber) {
    query.batchNumber = input.batchNumber.toUpperCase().trim();
  }

  // FEFO ordering: earliest expiry first, nulls last, then oldest created
  const batches = await Inventory.find(query)
    .sort({ expiryDate: 1, createdAt: 1 })
    .session(session || null);

  let remaining = input.quantity;
  const totalAvailable = batches.reduce(
    (sum, b) => sum + Math.max(0, b.quantityOnHand - b.quantityReserved),
    0
  );

  if (totalAvailable < remaining - 1e-6) {
    const product = await Product.findById(input.productId).lean();
    throw new AppError(
      `Insufficient available stock for ${product?.name || 'product'}. Available: ${totalAvailable}, Required: ${input.quantity}`,
      400,
      'INSUFFICIENT_STOCK'
    );
  }

  const allocations: Array<{
    inventoryId: string;
    batchNumber: string;
    quantity: number;
    costPrice: number;
    expiryDate: Date | null;
  }> = [];

  for (const batch of batches) {
    if (remaining <= 0) break;
    const available = batch.quantityOnHand - batch.quantityReserved;
    if (available <= 0) continue;

    const take = Math.min(remaining, available);
    const updated = await Inventory.findOneAndUpdate(
      {
        _id: batch._id,
        $expr: { $gte: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, take] },
      },
      { $inc: { quantityOnHand: -take } },
      { new: true, session: session || undefined }
    );

    if (!updated) {
      throw new AppError('Concurrent stock modification detected, please retry', 409, 'STOCK_CONFLICT');
    }

    await StockMovement.create(
      [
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
      ],
      session ? { session } : undefined
    );

    allocations.push({
      inventoryId: String(batch._id),
      batchNumber: batch.batchNumber,
      quantity: take,
      costPrice: batch.costPrice,
      expiryDate: batch.expiryDate,
    });
    remaining = Number((remaining - take).toFixed(4));
  }

  return allocations;
}

export async function reserveStockFEFO(
  params: {
    organizationId: string;
    shopId: string;
    orderId: string;
    productId: string;
    quantity: number;
    createdBy?: string | null;
  },
  session?: ClientSession | null
): Promise<void> {
  const batches = await Inventory.find({
    organizationId: new mongoose.Types.ObjectId(params.organizationId),
    locationType: 'SHOP',
    shopId: new mongoose.Types.ObjectId(params.shopId),
    productId: new mongoose.Types.ObjectId(params.productId),
    $expr: { $gt: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, 0] },
  })
    .sort({ expiryDate: 1, createdAt: 1 })
    .session(session || null);

  const totalAvailable = batches.reduce(
    (sum, b) => sum + Math.max(0, b.quantityOnHand - b.quantityReserved),
    0
  );

  if (totalAvailable < params.quantity - 1e-6) {
    const product = await Product.findById(params.productId).lean();
    throw new AppError(
      `Insufficient shop stock to reserve ${product?.name || 'product'}. Available: ${totalAvailable}, Required: ${params.quantity}`,
      400,
      'INSUFFICIENT_STOCK'
    );
  }

  let remaining = params.quantity;
  for (const batch of batches) {
    if (remaining <= 0) break;
    const available = batch.quantityOnHand - batch.quantityReserved;
    if (available <= 0) continue;

    const take = Math.min(remaining, available);
    const updated = await Inventory.findOneAndUpdate(
      {
        _id: batch._id,
        $expr: { $gte: [{ $subtract: ['$quantityOnHand', '$quantityReserved'] }, take] },
      },
      { $inc: { quantityReserved: take } },
      { new: true, session: session || undefined }
    );

    if (!updated) {
      throw new AppError('Stock reservation conflict, please retry', 409, 'STOCK_CONFLICT');
    }

    await InventoryReservation.create(
      [
        {
          organizationId: params.organizationId,
          shopId: params.shopId,
          orderId: params.orderId,
          productId: params.productId,
          inventoryId: batch._id,
          batchNumber: batch.batchNumber,
          quantity: take,
          status: 'RESERVED',
          createdBy: params.createdBy || null,
        },
      ],
      session ? { session } : undefined
    );

    await StockMovement.create(
      [
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: params.shopId,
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
      ],
      session ? { session } : undefined
    );

    remaining = Number((remaining - take).toFixed(4));
  }
}

export async function releaseOrderReservations(
  params: { organizationId: string; orderId: string; createdBy?: string | null; reason?: string },
  session?: ClientSession | null
): Promise<void> {
  const reservations = await InventoryReservation.find({
    orderId: params.orderId,
    status: 'RESERVED',
  }).session(session || null);

  for (const resv of reservations) {
    const updated = await Inventory.findOneAndUpdate(
      { _id: resv.inventoryId, quantityReserved: { $gte: resv.quantity } },
      { $inc: { quantityReserved: -resv.quantity } },
      { new: true, session: session || undefined }
    );

    resv.status = 'RELEASED';
    await resv.save(session ? { session } : undefined);

    await StockMovement.create(
      [
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: resv.shopId,
          productId: resv.productId,
          batchNumber: resv.batchNumber,
          movementType: 'RELEASE',
          quantityChange: 0,
          balanceAfter: updated ? updated.quantityOnHand : 0,
          referenceType: 'ORDER',
          referenceId: params.orderId,
          reason: params.reason || 'Released reserved stock',
          createdBy: params.createdBy || null,
        },
      ],
      session ? { session } : undefined
    );
  }
}

export async function commitOrderReservations(
  params: { organizationId: string; orderId: string; createdBy?: string | null },
  session?: ClientSession | null
): Promise<void> {
  const reservations = await InventoryReservation.find({
    orderId: params.orderId,
    status: 'RESERVED',
  }).session(session || null);

  for (const resv of reservations) {
    const updated = await Inventory.findOneAndUpdate(
      {
        _id: resv.inventoryId,
        quantityOnHand: { $gte: resv.quantity },
        quantityReserved: { $gte: resv.quantity },
      },
      {
        $inc: {
          quantityOnHand: -resv.quantity,
          quantityReserved: -resv.quantity,
        },
      },
      { new: true, session: session || undefined }
    );

    if (!updated) {
      throw new AppError('Failed to commit reserved stock for order', 409, 'RESERVATION_COMMIT_ERROR');
    }

    resv.status = 'COMMITTED';
    await resv.save(session ? { session } : undefined);

    await StockMovement.create(
      [
        {
          organizationId: params.organizationId,
          locationType: 'SHOP',
          shopId: resv.shopId,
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
      ],
      session ? { session } : undefined
    );
  }
}
