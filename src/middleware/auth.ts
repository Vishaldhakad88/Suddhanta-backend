import { NextFunction, Request, Response } from 'express';
import { User } from '../models';
import { AppError } from '../utils/apiResponse';
import { ROLES, UserRole } from '../utils/constants';
import { verifyAccessToken } from '../utils/jwt';

export interface AuthUser {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  plantId: string | null;
  shopId: string | null;
  customerId: string | null;
}

export interface LocationScope {
  organizationId: string;
  plantId: string | null;
  shopId: string | null;
  customerId: string | null;
  deliveryBoyId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      scope?: LocationScope;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }

    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub).lean();

    if (!user || user.isDeleted || !user.isActive) {
      return next(new AppError('Account is inactive or does not exist', 401, 'UNAUTHORIZED'));
    }

    req.user = {
      id: String(user._id),
      organizationId: String(user.organizationId),
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      plantId: user.plantId ? String(user.plantId) : null,
      shopId: user.shopId ? String(user.shopId) : null,
      customerId: user.customerId ? String(user.customerId) : null,
    };

    next();
  } catch {
    next(new AppError('Invalid or expired access token', 401, 'TOKEN_INVALID'));
  }
}

export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return next();
  }
  return authenticate(req, _res, next);
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403, 'FORBIDDEN'));
    }
    next();
  };
}

/**
 * Enforces strict backend location isolation.
 * Never trusts plantId/shopId/customerId from client requests for scoped roles.
 */
export function enforceLocationScope(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
  }

  const requestedShopId =
    (req.params.shopId as string) ||
    (req.query.shopId as string) ||
    (req.body?.shopId as string) ||
    null;

  const requestedPlantId =
    (req.params.plantId as string) ||
    (req.query.plantId as string) ||
    (req.body?.plantId as string) ||
    null;

  const { role, organizationId, plantId, shopId, customerId, id } = req.user;

  if (role === ROLES.SUPER_ADMIN) {
    req.scope = {
      organizationId,
      plantId: requestedPlantId || null,
      shopId: requestedShopId || null,
      customerId: null,
      deliveryBoyId: null,
    };
    return next();
  }

  if (role === ROLES.SHOP_ADMIN || role === ROLES.SHOP_STAFF) {
    if (!shopId) {
      return next(new AppError('User is not assigned to any shop', 403, 'NO_SHOP_ASSIGNED'));
    }
    if (requestedShopId && String(requestedShopId) !== String(shopId)) {
      return next(new AppError('Cross-shop access is strictly forbidden', 403, 'CROSS_SHOP_FORBIDDEN'));
    }
    if (requestedPlantId) {
      return next(new AppError('Shop users cannot access plant data directly', 403, 'FORBIDDEN'));
    }
    req.scope = {
      organizationId,
      plantId: null,
      shopId,
      customerId: null,
      deliveryBoyId: null,
    };
    return next();
  }

  if (role === ROLES.PLANT_ADMIN || role === ROLES.PLANT_STAFF) {
    if (!plantId) {
      return next(new AppError('User is not assigned to any plant', 403, 'NO_PLANT_ASSIGNED'));
    }
    if (requestedPlantId && String(requestedPlantId) !== String(plantId)) {
      return next(new AppError('Cross-plant access is strictly forbidden', 403, 'CROSS_PLANT_FORBIDDEN'));
    }
    req.scope = {
      organizationId,
      plantId,
      shopId: requestedShopId || null, // allowed as destination shop during plant->shop transfer
      customerId: null,
      deliveryBoyId: null,
    };
    return next();
  }

  if (role === ROLES.DELIVERY_BOY) {
    req.scope = {
      organizationId,
      plantId: null,
      shopId: shopId || null,
      customerId: null,
      deliveryBoyId: id,
    };
    return next();
  }

  if (role === ROLES.CUSTOMER) {
    if (requestedShopId || requestedPlantId) {
      // Customers can filter public products by shop if applicable, never private operational endpoints
    }
    req.scope = {
      organizationId,
      plantId: null,
      shopId: null,
      customerId: customerId || null,
      deliveryBoyId: null,
    };
    return next();
  }

  return next(new AppError('Unsupported role', 403, 'FORBIDDEN'));
}
