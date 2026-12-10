import mongoose, { ClientSession } from 'mongoose';
import { GalaAccount, GalaTransaction, GalaTransactionType, IGalaAccount } from '../models';
import { AppError } from '../utils/apiResponse';
import { GALA_TYPES } from '../utils/constants';

export async function ensureLocationGalaAccounts(
  organizationId: string,
  locationType: 'PLANT' | 'SHOP',
  plantId: string | null,
  shopId: string | null,
  session?: ClientSession | null
): Promise<{ cashGala: IGalaAccount; onlineGala: IGalaAccount }> {
  const filterBase = {
    organizationId: new mongoose.Types.ObjectId(organizationId),
    locationType,
    plantId: plantId ? new mongoose.Types.ObjectId(plantId) : null,
    shopId: shopId ? new mongoose.Types.ObjectId(shopId) : null,
  };

  let cashGala = await GalaAccount.findOne({ ...filterBase, accountType: GALA_TYPES.CASH_GALA }).session(session || null);
  if (!cashGala) {
    const [created] = await GalaAccount.create(
      [{ ...filterBase, accountType: GALA_TYPES.CASH_GALA, openingBalance: 0, currentBalance: 0 }],
      session ? { session } : undefined
    );
    cashGala = created;
  }

  let onlineGala = await GalaAccount.findOne({ ...filterBase, accountType: GALA_TYPES.ONLINE_GALA }).session(session || null);
  if (!onlineGala) {
    const [created] = await GalaAccount.create(
      [{ ...filterBase, accountType: GALA_TYPES.ONLINE_GALA, openingBalance: 0, currentBalance: 0 }],
      session ? { session } : undefined
    );
    onlineGala = created;
  }

  return { cashGala, onlineGala };
}

export interface RecordGalaInput {
  organizationId: string;
  locationType: 'PLANT' | 'SHOP';
  plantId?: string | null;
  shopId?: string | null;
  accountType: (typeof GALA_TYPES)[keyof typeof GALA_TYPES];
  idempotencyKey?: string;
  transactionType: GalaTransactionType;
  direction: 'IN' | 'OUT';
  amount: number;
  referenceType: string;
  referenceId?: string | null;
  reason?: string;
  createdBy?: string | null;
}

export async function recordGalaTransaction(
  input: RecordGalaInput,
  session?: ClientSession | null
) {
  if (input.amount <= 0) {
    throw new AppError('Gala transaction amount must be positive', 400, 'INVALID_AMOUNT');
  }

  if (input.idempotencyKey) {
    const existing = await GalaTransaction.findOne({
      organizationId: input.organizationId,
      idempotencyKey: input.idempotencyKey,
    }).session(session || null);
    if (existing) {
      return existing;
    }
  }

  const { cashGala, onlineGala } = await ensureLocationGalaAccounts(
    input.organizationId,
    input.locationType,
    input.plantId || null,
    input.shopId || null,
    session
  );

  const account = input.accountType === GALA_TYPES.CASH_GALA ? cashGala : onlineGala;
  const delta = input.direction === 'IN' ? input.amount : -input.amount;

  const updatedAccount = await GalaAccount.findOneAndUpdate(
    { _id: account._id },
    {
      $inc: { currentBalance: delta },
      $set: { updatedBy: input.createdBy || null },
    },
    { new: true, session: session || undefined }
  );

  if (!updatedAccount) {
    throw new AppError('Failed to update Gala account', 500, 'GALA_UPDATE_FAILED');
  }

  const balanceAfter = Number(updatedAccount.currentBalance.toFixed(2));
  const balanceBefore = Number((balanceAfter - delta).toFixed(2));

  const [tx] = await GalaTransaction.create(
    [
      {
        organizationId: input.organizationId,
        galaAccountId: account._id,
        locationType: input.locationType,
        plantId: input.plantId || null,
        shopId: input.shopId || null,
        accountType: input.accountType,
        idempotencyKey: input.idempotencyKey,
        transactionType: input.transactionType,
        direction: input.direction,
        amount: input.amount,
        balanceBefore,
        balanceAfter,
        referenceType: input.referenceType,
        referenceId: input.referenceId || null,
        reason: input.reason || '',
        createdBy: input.createdBy || null,
      },
    ],
    session ? { session } : undefined
  );

  return tx;
}
