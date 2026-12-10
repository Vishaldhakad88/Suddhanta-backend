import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { Customer, Organization, Plant, Shop, User } from '../models';
import { recordAuditLog } from '../services/auditService';
import { AppError, sendSuccess } from '../utils/apiResponse';
import { ROLES } from '../utils/constants';
import { hashToken, signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { runInTransaction } from '../utils/transaction';

export const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  phone: z.string().min(8).max(15),
  password: z.string().min(6).max(100),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(6).max(100),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(100),
});

function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie('sd_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

async function issueSessionTokens(userId: string) {
  const user = await User.findById(userId).select('+refreshTokens');
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

  const jti = uuidv4();
  const accessToken = signAccessToken({
    sub: String(user._id),
    organizationId: String(user.organizationId),
    role: user.role,
    plantId: user.plantId ? String(user.plantId) : null,
    shopId: user.shopId ? String(user.shopId) : null,
    customerId: user.customerId ? String(user.customerId) : null,
  });
  const refreshToken = signRefreshToken({ sub: String(user._id), jti });

  const now = new Date();
  user.refreshTokens = [
    ...user.refreshTokens.filter((rt) => rt.expiresAt > now).slice(-4),
    {
      tokenHash: hashToken(refreshToken),
      jti,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: now,
    },
  ];
  user.lastLoginAt = now;
  await user.save();

  return { accessToken, refreshToken, user };
}

export async function registerCustomer(req: Request, res: Response, next: NextFunction) {
  try {
    const { name, email, phone, password } = req.body;
    const normalizedEmail = email.toLowerCase().trim();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return next(new AppError('Email is already registered', 409, 'EMAIL_EXISTS'));
    }

    const org = await Organization.findOne({ isActive: true }).sort({ createdAt: 1 });
    if (!org) {
      return next(new AppError('No active organization configured', 500, 'ORG_MISSING'));
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const { userId } = await runInTransaction(async (session) => {
      const [customer] = await Customer.create(
        [
          {
            organizationId: org._id,
            name: name.trim(),
            phone: phone.trim(),
            email: normalizedEmail,
          },
        ],
        session ? { session } : undefined
      );

      const [user] = await User.create(
        [
          {
            organizationId: org._id,
            name: name.trim(),
            email: normalizedEmail,
            phone: phone.trim(),
            passwordHash,
            role: ROLES.CUSTOMER,
            customerId: customer._id,
          },
        ],
        session ? { session } : undefined
      );

      customer.userId = user._id as typeof customer.userId;
      await customer.save(session ? { session } : undefined);

      return { userId: String(user._id) };
    });

    const { accessToken, refreshToken, user } = await issueSessionTokens(userId);
    setRefreshCookie(res, refreshToken);

    return sendSuccess(
      res,
      {
        accessToken,
        refreshToken,
        user: {
          id: user._id,
          organizationId: user.organizationId,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          customerId: user.customerId,
        },
      },
      'Customer account registered',
      201
    );
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email.toLowerCase().trim(), isDeleted: false }).select('+passwordHash');

    if (!user) {
      return next(new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
    }
    if (!user.isActive) {
      return next(new AppError('Your account has been deactivated. Contact administrator.', 403, 'ACCOUNT_INACTIVE'));
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return next(new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
    }

    const { accessToken, refreshToken } = await issueSessionTokens(String(user._id));
    setRefreshCookie(res, refreshToken);

    const [plant, shop] = await Promise.all([
      user.plantId ? Plant.findById(user.plantId).select('name code city').lean() : null,
      user.shopId ? Shop.findById(user.shopId).select('name code city upiId').lean() : null,
    ]);

    await recordAuditLog({
      organizationId: String(user.organizationId),
      actorUserId: String(user._id),
      actorRole: user.role,
      plantId: user.plantId ? String(user.plantId) : null,
      shopId: user.shopId ? String(user.shopId) : null,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: String(user._id),
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return sendSuccess(res, {
      accessToken,
      refreshToken,
      user: {
        id: user._id,
        organizationId: user.organizationId,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        plantId: user.plantId,
        shopId: user.shopId,
        customerId: user.customerId,
        plant,
        shop,
      },
    }, 'Login successful');
  } catch (err) {
    next(err);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const incomingToken = req.cookies?.sd_refresh_token || req.body?.refreshToken;
    if (!incomingToken) {
      return next(new AppError('Refresh token missing', 401, 'REFRESH_MISSING'));
    }

    const decoded = verifyRefreshToken(incomingToken);
    const user = await User.findById(decoded.sub).select('+refreshTokens');
    if (!user || user.isDeleted || !user.isActive) {
      return next(new AppError('Invalid refresh session', 401, 'INVALID_REFRESH'));
    }

    const tokenHash = hashToken(incomingToken);
    const matched = user.refreshTokens.find(
      (rt) => rt.tokenHash === tokenHash && rt.jti === decoded.jti && rt.expiresAt > new Date()
    );

    if (!matched) {
      // Potential token reuse attack: revoke all active sessions for this user
      user.refreshTokens = [];
      await user.save();
      return next(new AppError('Refresh token reuse or expiration detected. Please login again.', 401, 'REFRESH_REVOKED'));
    }

    // Rotate token
    user.refreshTokens = user.refreshTokens.filter((rt) => rt.tokenHash !== tokenHash);
    await user.save();

    const { accessToken, refreshToken } = await issueSessionTokens(String(user._id));
    setRefreshCookie(res, refreshToken);

    return sendSuccess(res, { accessToken, refreshToken }, 'Token refreshed');
  } catch {
    next(new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH'));
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    const incomingToken = req.cookies?.sd_refresh_token || req.body?.refreshToken;
    if (incomingToken && req.user) {
      const tokenHash = hashToken(incomingToken);
      await User.updateOne(
        { _id: req.user.id },
        { $pull: { refreshTokens: { tokenHash } } }
      );
    }
    res.clearCookie('sd_refresh_token');
    return sendSuccess(res, null, 'Logged out successfully');
  } catch (err) {
    next(err);
  }
}

export async function getMe(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) return next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'));
    const [plant, shop] = await Promise.all([
      req.user.plantId ? Plant.findById(req.user.plantId).select('name code city address phone').lean() : null,
      req.user.shopId ? Shop.findById(req.user.shopId).select('name code city address phone upiId').lean() : null,
    ]);
    return sendSuccess(res, { ...req.user, plant, shop });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await User.findOne({ email: req.body.email.toLowerCase().trim(), isDeleted: false });
    if (!user) {
      // Do not reveal user existence
      return sendSuccess(res, { emailSent: true }, 'If an account exists, reset instructions were generated');
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    user.resetPasswordTokenHash = hashToken(rawToken);
    user.resetPasswordExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();

    return sendSuccess(
      res,
      {
        emailSent: true,
        // Returned in non-production for local testing when SMTP is not configured
        ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
      },
      'Password reset token generated'
    );
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const tokenHash = hashToken(req.body.token);
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
      isDeleted: false,
    }).select('+resetPasswordTokenHash +resetPasswordExpiresAt +passwordHash +refreshTokens');

    if (!user) {
      return next(new AppError('Invalid or expired password reset token', 400, 'INVALID_RESET_TOKEN'));
    }

    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    user.refreshTokens = [];
    await user.save();

    return sendSuccess(res, null, 'Password reset successful. Please login.');
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) return next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'));
    const user = await User.findById(req.user.id).select('+passwordHash');
    if (!user) return next(new AppError('User not found', 404, 'USER_NOT_FOUND'));

    const valid = await bcrypt.compare(req.body.currentPassword, user.passwordHash);
    if (!valid) {
      return next(new AppError('Current password is incorrect', 400, 'INVALID_PASSWORD'));
    }

    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    await user.save();

    return sendSuccess(res, null, 'Password updated successfully');
  } catch (err) {
    next(err);
  }
}
