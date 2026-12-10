import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { Expense, GalaAccount, GalaTransaction } from '../models';
import { recordAuditLog } from '../services/auditService';
import { ensureLocationGalaAccounts, recordGalaTransaction } from '../services/galaService';
import { AppError, parsePagination, sendSuccess } from '../utils/apiResponse';
import { GALA_TYPES, ROLES } from '../utils/constants';
import { runInTransaction } from '../utils/transaction';

export const galaAdjustmentSchema = z.object({
  locationType: z.enum(['PLANT', 'SHOP']).optional(),
  plantId: z.string().nullable().optional(),
  shopId: z.string().nullable().optional(),
  accountType: z.enum([GALA_TYPES.CASH_GALA, GALA_TYPES.ONLINE_GALA]),
  actionType: z.enum(['OPENING_BALANCE', 'MANUAL_ADJUSTMENT_IN', 'MANUAL_ADJUSTMENT_OUT', 'HANDOVER', 'CLOSING']),
  amount: z.coerce.number().min(0),
  reason: z.string().min(2),
});

export const createExpenseSchema = z.object({
  locationType: z.enum(['PLANT', 'SHOP', 'HEAD_OFFICE']).optional(),
  plantId: z.string().nullable().optional(),
  shopId: z.string().nullable().optional(),
  category: z.string().min(2),
  title: z.string().min(2),
  description: z.string().optional().default(''),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['CASH', 'UPI', 'BANK']),
  expenseDate: z.string().optional(),
  receiptUrl: z.string().optional().default(''),
});

function resolveGalaLocation(req: Request): {
  locationType: 'PLANT' | 'SHOP';
  plantId: string | null;
  shopId: string | null;
} {
  if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
    return { locationType: 'PLANT', plantId: req.scope!.plantId, shopId: null };
  }
  if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
    return { locationType: 'SHOP', plantId: null, shopId: req.scope!.shopId };
  }
  const plantId = (req.body?.plantId || req.query?.plantId) as string | undefined;
  const shopId = (req.body?.shopId || req.query?.shopId) as string | undefined;
  if (shopId) return { locationType: 'SHOP', plantId: null, shopId };
  if (plantId) return { locationType: 'PLANT', plantId, shopId: null };
  throw new AppError('plantId or shopId is required', 400, 'LOCATION_REQUIRED');
}

export async function getGalaSummary(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.user!.role === ROLES.SUPER_ADMIN && !req.query.plantId && !req.query.shopId) {
      const accounts = await GalaAccount.find({ organizationId: req.scope!.organizationId })
        .populate('plantId', 'name code')
        .populate('shopId', 'name code')
        .lean();
      return sendSuccess(res, { accounts });
    }

    const loc = resolveGalaLocation(req);
    const { cashGala, onlineGala } = await ensureLocationGalaAccounts(
      req.scope!.organizationId,
      loc.locationType,
      loc.plantId,
      loc.shopId
    );
    return sendSuccess(res, { cashGala, onlineGala, accounts: [cashGala, onlineGala] });
  } catch (err) {
    next(err);
  }
}

export async function listGalaTransactions(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.locationType = 'PLANT';
      filter.plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.locationType = 'SHOP';
      filter.shopId = req.scope!.shopId;
    } else {
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
    }

    if (req.query.accountType) filter.accountType = req.query.accountType;

    const [rows, total] = await Promise.all([
      GalaTransaction.find(filter)
        .populate('createdBy', 'name role')
        .populate('plantId', 'name code')
        .populate('shopId', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      GalaTransaction.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Gala transactions fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function postGalaAction(req: Request, res: Response, next: NextFunction) {
  try {
    const loc = resolveGalaLocation(req);
    const { accountType, actionType, amount, reason } = req.body;

    const result = await runInTransaction(async (session) => {
      const { cashGala, onlineGala } = await ensureLocationGalaAccounts(
        req.scope!.organizationId,
        loc.locationType,
        loc.plantId,
        loc.shopId,
        session
      );
      const account = accountType === GALA_TYPES.CASH_GALA ? cashGala : onlineGala;

      if (actionType === 'CLOSING') {
        account.lastClosedAt = new Date();
        account.lastClosedBalance = account.currentBalance;
        account.updatedBy = req.user!.id as unknown as typeof account.updatedBy;
        await account.save(session ? { session } : undefined);

        const [tx] = await GalaTransaction.create(
          [
            {
              organizationId: req.scope!.organizationId,
              galaAccountId: account._id,
              locationType: loc.locationType,
              plantId: loc.plantId,
              shopId: loc.shopId,
              accountType,
              transactionType: 'CLOSING_SNAPSHOT',
              direction: 'IN',
              amount: 0,
              balanceBefore: account.currentBalance,
              balanceAfter: account.currentBalance,
              referenceType: 'CLOSING',
              reason,
              createdBy: req.user!.id,
            },
          ],
          session ? { session } : undefined
        );
        return { account, transaction: tx };
      }

      if (amount <= 0) {
        throw new AppError('Amount must be greater than 0', 400, 'INVALID_AMOUNT');
      }

      const direction =
        actionType === 'OPENING_BALANCE' || actionType === 'MANUAL_ADJUSTMENT_IN' ? 'IN' : 'OUT';

      const tx = await recordGalaTransaction(
        {
          organizationId: req.scope!.organizationId,
          locationType: loc.locationType,
          plantId: loc.plantId,
          shopId: loc.shopId,
          accountType,
          transactionType: actionType,
          direction,
          amount,
          referenceType: 'GALA_ACTION',
          reason,
          createdBy: req.user!.id,
        },
        session
      );

      if (actionType === 'OPENING_BALANCE') {
        await GalaAccount.updateOne(
          { _id: account._id },
          { $inc: { openingBalance: amount } },
          session ? { session } : undefined
        );
      }

      await recordAuditLog(
        {
          organizationId: req.scope!.organizationId,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          plantId: loc.plantId,
          shopId: loc.shopId,
          action: `GALA_${actionType}`,
          entityType: 'GalaAccount',
          entityId: String(account._id),
          afterData: { accountType, amount, reason },
        },
        session
      );

      return { transaction: tx };
    });

    return sendSuccess(res, result, 'Gala entry recorded', 201);
  } catch (err) {
    next(err);
  }
}

// ==================== EXPENSES ====================
export async function listExpenses(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { organizationId: req.scope!.organizationId };

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      filter.locationType = 'PLANT';
      filter.plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      filter.locationType = 'SHOP';
      filter.shopId = req.scope!.shopId;
    } else {
      if (req.query.plantId) filter.plantId = req.query.plantId;
      if (req.query.shopId) filter.shopId = req.query.shopId;
      if (req.query.locationType) filter.locationType = req.query.locationType;
    }
    if (req.query.category) filter.category = req.query.category;

    const [rows, total] = await Promise.all([
      Expense.find(filter)
        .populate('plantId', 'name code')
        .populate('shopId', 'name code')
        .populate('createdBy', 'name')
        .sort({ expenseDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Expense.countDocuments(filter),
    ]);

    return sendSuccess(res, rows, 'Expenses fetched', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    next(err);
  }
}

export async function createExpense(req: Request, res: Response, next: NextFunction) {
  try {
    const data = req.body;
    let locationType: 'PLANT' | 'SHOP' | 'HEAD_OFFICE' = data.locationType || 'SHOP';
    let plantId: string | null = null;
    let shopId: string | null = null;

    if (req.user!.role === ROLES.PLANT_ADMIN || req.user!.role === ROLES.PLANT_STAFF) {
      locationType = 'PLANT';
      plantId = req.scope!.plantId;
    } else if (req.user!.role === ROLES.SHOP_ADMIN || req.user!.role === ROLES.SHOP_STAFF) {
      locationType = 'SHOP';
      shopId = req.scope!.shopId;
    } else {
      plantId = data.plantId || null;
      shopId = data.shopId || null;
      locationType = shopId ? 'SHOP' : plantId ? 'PLANT' : 'HEAD_OFFICE';
    }

    const galaType = data.paymentMethod === 'CASH' ? GALA_TYPES.CASH_GALA : GALA_TYPES.ONLINE_GALA;

    const expense = await runInTransaction(async (session) => {
      const [created] = await Expense.create(
        [
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            category: data.category,
            title: data.title,
            description: data.description || '',
            amount: data.amount,
            paymentMethod: data.paymentMethod,
            galaType,
            expenseDate: data.expenseDate ? new Date(data.expenseDate) : new Date(),
            receiptUrl: data.receiptUrl || '',
            createdBy: req.user!.id,
          },
        ],
        session ? { session } : undefined
      );

      if (locationType === 'PLANT' || locationType === 'SHOP') {
        await recordGalaTransaction(
          {
            organizationId: req.scope!.organizationId,
            locationType,
            plantId,
            shopId,
            accountType: galaType,
            transactionType: 'EXPENSE_OUT',
            direction: 'OUT',
            amount: data.amount,
            referenceType: 'EXPENSE',
            referenceId: String(created._id),
            reason: `Expense: ${data.title} (${data.category})`,
            createdBy: req.user!.id,
          },
          session
        );
      }

      return created;
    });

    return sendSuccess(res, expense, 'Expense recorded and Gala updated', 201);
  } catch (err) {
    next(err);
  }
}

export async function reverseExpense(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {
      _id: req.params.id,
      organizationId: req.scope!.organizationId,
    };
    if (req.scope!.plantId) filter.plantId = req.scope!.plantId;
    if (req.scope!.shopId) filter.shopId = req.scope!.shopId;

    const reversed = await runInTransaction(async (session) => {
      const expense = await Expense.findOne(filter).session(session || null);
      if (!expense) throw new AppError('Expense not found', 404, 'EXPENSE_NOT_FOUND');
      if (expense.status === 'REVERSED') throw new AppError('Expense already reversed', 400, 'ALREADY_REVERSED');

      expense.status = 'REVERSED';
      await expense.save(session ? { session } : undefined);

      if (expense.locationType === 'PLANT' || expense.locationType === 'SHOP') {
        await recordGalaTransaction(
          {
            organizationId: req.scope!.organizationId,
            locationType: expense.locationType,
            plantId: expense.plantId ? String(expense.plantId) : null,
            shopId: expense.shopId ? String(expense.shopId) : null,
            accountType: expense.galaType,
            idempotencyKey: `REVERSAL:EXPENSE:${expense._id}`,
            transactionType: 'REVERSAL',
            direction: 'IN',
            amount: expense.amount,
            referenceType: 'EXPENSE',
            referenceId: String(expense._id),
            reason: `Reversed Expense: ${expense.title}`,
            createdBy: req.user!.id,
          },
          session
        );
      }

      return expense;
    });

    return sendSuccess(res, reversed, 'Expense reversed');
  } catch (err) {
    next(err);
  }
}
