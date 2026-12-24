"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = authenticate;
exports.optionalAuthenticate = optionalAuthenticate;
exports.authorizeRoles = authorizeRoles;
exports.enforceLocationScope = enforceLocationScope;
const models_1 = require("../models");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const jwt_1 = require("../utils/jwt");
async function authenticate(req, _res, next) {
    try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
        if (!token) {
            return next(new apiResponse_1.AppError('Authentication required', 401, 'UNAUTHORIZED'));
        }
        const decoded = (0, jwt_1.verifyAccessToken)(token);
        const user = await models_1.User.findById(decoded.sub).lean();
        if (!user || user.isDeleted || !user.isActive) {
            return next(new apiResponse_1.AppError('Account is inactive or does not exist', 401, 'UNAUTHORIZED'));
        }
        let effectiveRole = user.role;
        let effectivePlantId = user.plantId ? String(user.plantId) : null;
        let effectiveShopId = user.shopId ? String(user.shopId) : null;
        let isImpersonating = false;
        let originalRole = user.role;
        if (user.role === constants_1.ROLES.SUPER_ADMIN &&
            decoded.actingRole &&
            [constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.SHOP_ADMIN].includes(decoded.actingRole)) {
            if (decoded.actingRole === constants_1.ROLES.PLANT_ADMIN && decoded.plantId) {
                effectiveRole = constants_1.ROLES.PLANT_ADMIN;
                effectivePlantId = String(decoded.plantId);
                effectiveShopId = null;
                isImpersonating = true;
                originalRole = constants_1.ROLES.SUPER_ADMIN;
            }
            else if (decoded.actingRole === constants_1.ROLES.SHOP_ADMIN && decoded.shopId) {
                effectiveRole = constants_1.ROLES.SHOP_ADMIN;
                effectivePlantId = null;
                effectiveShopId = String(decoded.shopId);
                isImpersonating = true;
                originalRole = constants_1.ROLES.SUPER_ADMIN;
            }
        }
        const isAuthSwitchOrExit = req.originalUrl?.includes('/auth/exit-location') || req.originalUrl?.includes('/auth/switch-location');
        if (!isAuthSwitchOrExit && effectiveShopId) {
            const shop = await models_1.Shop.findOne({ _id: effectiveShopId, organizationId: user.organizationId }).select('isActive isDeleted').lean();
            if (!shop || shop.isDeleted || !shop.isActive) {
                return next(new apiResponse_1.AppError('Your assigned shop has been deactivated', 401, 'SHOP_INACTIVE'));
            }
        }
        if (!isAuthSwitchOrExit && effectivePlantId) {
            const plant = await models_1.Plant.findOne({ _id: effectivePlantId, organizationId: user.organizationId }).select('isActive isDeleted').lean();
            if (!plant || plant.isDeleted || !plant.isActive) {
                return next(new apiResponse_1.AppError('Your assigned plant has been deactivated', 401, 'PLANT_INACTIVE'));
            }
        }
        req.user = {
            id: String(user._id),
            organizationId: String(user.organizationId),
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: effectiveRole,
            plantId: effectivePlantId,
            shopId: effectiveShopId,
            customerId: user.customerId ? String(user.customerId) : null,
            twoFactorEnabled: Boolean(user.twoFactorEnabled),
            isImpersonating,
            originalRole,
        };
        next();
    }
    catch {
        next(new apiResponse_1.AppError('Invalid or expired access token', 401, 'TOKEN_INVALID'));
    }
}
async function optionalAuthenticate(req, _res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        return next();
    }
    return authenticate(req, _res, (err) => {
        if (err) {
            req.user = undefined;
        }
        next();
    });
}
function authorizeRoles(...allowedRoles) {
    return (req, _res, next) => {
        if (!req.user) {
            return next(new apiResponse_1.AppError('Authentication required', 401, 'UNAUTHORIZED'));
        }
        if (!allowedRoles.includes(req.user.role)) {
            return next(new apiResponse_1.AppError('You do not have permission to perform this action', 403, 'FORBIDDEN'));
        }
        next();
    };
}
/**
 * Enforces strict backend location isolation.
 * Never trusts plantId/shopId/customerId from client requests for scoped roles.
 */
function enforceLocationScope(req, _res, next) {
    if (!req.user) {
        return next(new apiResponse_1.AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    const requestedShopId = req.params.shopId ||
        req.query.shopId ||
        req.body?.shopId ||
        null;
    const requestedPlantId = req.params.plantId ||
        req.query.plantId ||
        req.body?.plantId ||
        null;
    const { role, organizationId, plantId, shopId, customerId, id } = req.user;
    if (role === constants_1.ROLES.SUPER_ADMIN) {
        req.scope = {
            organizationId,
            plantId: requestedPlantId || null,
            shopId: requestedShopId || null,
            customerId: null,
            deliveryBoyId: null,
        };
        return next();
    }
    if (role === constants_1.ROLES.SHOP_ADMIN || role === constants_1.ROLES.SHOP_STAFF) {
        if (!shopId) {
            return next(new apiResponse_1.AppError('User is not assigned to any shop', 403, 'NO_SHOP_ASSIGNED'));
        }
        if (requestedShopId && String(requestedShopId) !== String(shopId)) {
            return next(new apiResponse_1.AppError('Cross-shop access is strictly forbidden', 403, 'CROSS_SHOP_FORBIDDEN'));
        }
        if (requestedPlantId) {
            return next(new apiResponse_1.AppError('Shop users cannot access plant data directly', 403, 'FORBIDDEN'));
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
    if (role === constants_1.ROLES.PLANT_ADMIN || role === constants_1.ROLES.PLANT_STAFF) {
        if (!plantId) {
            return next(new apiResponse_1.AppError('User is not assigned to any plant', 403, 'NO_PLANT_ASSIGNED'));
        }
        if (requestedPlantId && String(requestedPlantId) !== String(plantId)) {
            return next(new apiResponse_1.AppError('Cross-plant access is strictly forbidden', 403, 'CROSS_PLANT_FORBIDDEN'));
        }
        if (requestedShopId) {
            return next(new apiResponse_1.AppError('Plant users cannot query shop-scoped resources directly', 403, 'FORBIDDEN'));
        }
        req.scope = {
            organizationId,
            plantId,
            shopId: null,
            customerId: null,
            deliveryBoyId: null,
        };
        return next();
    }
    if (role === constants_1.ROLES.DELIVERY_BOY) {
        if (requestedPlantId || (requestedShopId && String(requestedShopId) !== String(shopId))) {
            return next(new apiResponse_1.AppError('Cross-location access is strictly forbidden', 403, 'FORBIDDEN'));
        }
        req.scope = {
            organizationId,
            plantId: null,
            shopId: shopId || null,
            customerId: null,
            deliveryBoyId: id,
        };
        return next();
    }
    if (role === constants_1.ROLES.CUSTOMER) {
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
    return next(new apiResponse_1.AppError('Unsupported role', 403, 'FORBIDDEN'));
}
