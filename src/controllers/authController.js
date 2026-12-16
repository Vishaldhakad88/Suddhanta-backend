"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.changePasswordSchema = exports.resetPasswordSchema = exports.forgotPasswordSchema = exports.loginSchema = exports.registerSchema = void 0;
exports.registerCustomer = registerCustomer;
exports.login = login;
exports.refresh = refresh;
exports.logout = logout;
exports.getMe = getMe;
exports.forgotPassword = forgotPassword;
exports.resetPassword = resetPassword;
exports.changePassword = changePassword;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const uuid_1 = require("uuid");
const zod_1 = require("zod");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const jwt_1 = require("../utils/jwt");
const transaction_1 = require("../utils/transaction");
exports.registerSchema = zod_1.z.object({
    name: zod_1.z.string().min(2).max(100),
    email: zod_1.z.string().email(),
    phone: zod_1.z.string().min(8).max(15),
    password: zod_1.z.string().min(6).max(100),
});
exports.loginSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
    password: zod_1.z.string().min(1),
});
exports.forgotPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
});
exports.resetPasswordSchema = zod_1.z.object({
    token: zod_1.z.string().min(10),
    newPassword: zod_1.z.string().min(6).max(100),
});
exports.changePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1),
    newPassword: zod_1.z.string().min(6).max(100),
});
function setRefreshCookie(res, refreshToken) {
    res.cookie('sd_refresh_token', refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 7 * 24 * 60 * 60 * 1000,
    });
}
async function issueSessionTokens(userId) {
    const user = await models_1.User.findById(userId).select('+refreshTokens');
    if (!user)
        throw new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND');
    const jti = (0, uuid_1.v4)();
    const accessToken = (0, jwt_1.signAccessToken)({
        sub: String(user._id),
        organizationId: String(user.organizationId),
        role: user.role,
        plantId: user.plantId ? String(user.plantId) : null,
        shopId: user.shopId ? String(user.shopId) : null,
        customerId: user.customerId ? String(user.customerId) : null,
    });
    const refreshToken = (0, jwt_1.signRefreshToken)({ sub: String(user._id), jti });
    const now = new Date();
    user.refreshTokens = [
        ...user.refreshTokens.filter((rt) => rt.expiresAt > now).slice(-4),
        {
            tokenHash: (0, jwt_1.hashToken)(refreshToken),
            jti,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            createdAt: now,
        },
    ];
    user.lastLoginAt = now;
    await user.save();
    return { accessToken, refreshToken, user };
}
async function registerCustomer(req, res, next) {
    try {
        const { name, email, phone, password } = req.body;
        const normalizedEmail = email.toLowerCase().trim();
        const existing = await models_1.User.findOne({ email: normalizedEmail });
        if (existing) {
            return next(new apiResponse_1.AppError('Email is already registered', 409, 'EMAIL_EXISTS'));
        }
        const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 });
        if (!org) {
            return next(new apiResponse_1.AppError('No active organization configured', 500, 'ORG_MISSING'));
        }
        const passwordHash = await bcryptjs_1.default.hash(password, 12);
        const { userId } = await (0, transaction_1.runInTransaction)(async (session) => {
            const [customer] = await models_1.Customer.create([
                {
                    organizationId: org._id,
                    name: name.trim(),
                    phone: phone.trim(),
                    email: normalizedEmail,
                },
            ], session ? { session } : undefined);
            const [user] = await models_1.User.create([
                {
                    organizationId: org._id,
                    name: name.trim(),
                    email: normalizedEmail,
                    phone: phone.trim(),
                    passwordHash,
                    role: constants_1.ROLES.CUSTOMER,
                    customerId: customer._id,
                },
            ], session ? { session } : undefined);
            customer.userId = user._id;
            await customer.save(session ? { session } : undefined);
            return { userId: String(user._id) };
        });
        const { accessToken, refreshToken, user } = await issueSessionTokens(userId);
        setRefreshCookie(res, refreshToken);
        return (0, apiResponse_1.sendSuccess)(res, {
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
        }, 'Customer account registered', 201);
    }
    catch (err) {
        next(err);
    }
}
async function login(req, res, next) {
    try {
        const { email, password } = req.body;
        const user = await models_1.User.findOne({ email: email.toLowerCase().trim(), isDeleted: false }).select('+passwordHash');
        if (!user) {
            return next(new apiResponse_1.AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
        }
        if (!user.isActive) {
            return next(new apiResponse_1.AppError('Your account has been deactivated. Contact administrator.', 403, 'ACCOUNT_INACTIVE'));
        }
        const isValid = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!isValid) {
            return next(new apiResponse_1.AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
        }
        const [plant, shop] = await Promise.all([
            user.plantId ? models_1.Plant.findById(user.plantId).select('name code city isActive isDeleted').lean() : null,
            user.shopId ? models_1.Shop.findById(user.shopId).select('name code city upiId isActive isDeleted').lean() : null,
        ]);
        if (user.shopId && (!shop || shop.isDeleted || !shop.isActive)) {
            return next(new apiResponse_1.AppError('Your assigned shop has been deactivated. Contact Super Admin.', 403, 'SHOP_INACTIVE'));
        }
        if (user.plantId && (!plant || plant.isDeleted || !plant.isActive)) {
            return next(new apiResponse_1.AppError('Your assigned plant has been deactivated. Contact Super Admin.', 403, 'PLANT_INACTIVE'));
        }
        const { accessToken, refreshToken } = await issueSessionTokens(String(user._id));
        setRefreshCookie(res, refreshToken);
        await (0, auditService_1.recordAuditLog)({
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
        return (0, apiResponse_1.sendSuccess)(res, {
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
    }
    catch (err) {
        next(err);
    }
}
async function refresh(req, res, next) {
    try {
        const incomingToken = req.cookies?.sd_refresh_token || req.body?.refreshToken;
        if (!incomingToken) {
            return next(new apiResponse_1.AppError('Refresh token missing', 401, 'REFRESH_MISSING'));
        }
        const decoded = (0, jwt_1.verifyRefreshToken)(incomingToken);
        const user = await models_1.User.findById(decoded.sub).select('+refreshTokens');
        if (!user || user.isDeleted || !user.isActive) {
            return next(new apiResponse_1.AppError('Invalid refresh session', 401, 'INVALID_REFRESH'));
        }
        if (user.shopId) {
            const shop = await models_1.Shop.findById(user.shopId).select('isActive isDeleted').lean();
            if (!shop || shop.isDeleted || !shop.isActive) {
                return next(new apiResponse_1.AppError('Assigned shop is deactivated', 401, 'SHOP_INACTIVE'));
            }
        }
        if (user.plantId) {
            const plant = await models_1.Plant.findById(user.plantId).select('isActive isDeleted').lean();
            if (!plant || plant.isDeleted || !plant.isActive) {
                return next(new apiResponse_1.AppError('Assigned plant is deactivated', 401, 'PLANT_INACTIVE'));
            }
        }
        const tokenHash = (0, jwt_1.hashToken)(incomingToken);
        const matched = user.refreshTokens.find((rt) => rt.tokenHash === tokenHash && rt.jti === decoded.jti && rt.expiresAt > new Date());
        if (!matched) {
            // Potential token reuse attack: revoke all active sessions for this user
            user.refreshTokens = [];
            await user.save();
            return next(new apiResponse_1.AppError('Refresh token reuse or expiration detected. Please login again.', 401, 'REFRESH_REVOKED'));
        }
        // Rotate token
        user.refreshTokens = user.refreshTokens.filter((rt) => rt.tokenHash !== tokenHash);
        await user.save();
        const { accessToken, refreshToken } = await issueSessionTokens(String(user._id));
        setRefreshCookie(res, refreshToken);
        return (0, apiResponse_1.sendSuccess)(res, { accessToken, refreshToken }, 'Token refreshed');
    }
    catch {
        next(new apiResponse_1.AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH'));
    }
}
async function logout(req, res, next) {
    try {
        const incomingToken = req.cookies?.sd_refresh_token || req.body?.refreshToken;
        if (incomingToken) {
            const tokenHash = (0, jwt_1.hashToken)(incomingToken);
            if (req.user) {
                await models_1.User.updateOne({ _id: req.user.id }, { $pull: { refreshTokens: { tokenHash } } });
            }
            else {
                await models_1.User.updateOne({ 'refreshTokens.tokenHash': tokenHash }, { $pull: { refreshTokens: { tokenHash } } });
            }
        }
        res.clearCookie('sd_refresh_token', {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Logged out successfully');
    }
    catch (err) {
        next(err);
    }
}
async function getMe(req, res, next) {
    try {
        if (!req.user)
            return next(new apiResponse_1.AppError('Unauthorized', 401, 'UNAUTHORIZED'));
        const [plant, shop] = await Promise.all([
            req.user.plantId ? models_1.Plant.findById(req.user.plantId).select('name code city address phone').lean() : null,
            req.user.shopId ? models_1.Shop.findById(req.user.shopId).select('name code city address phone upiId').lean() : null,
        ]);
        return (0, apiResponse_1.sendSuccess)(res, { ...req.user, plant, shop });
    }
    catch (err) {
        next(err);
    }
}
async function forgotPassword(req, res, next) {
    try {
        const user = await models_1.User.findOne({ email: req.body.email.toLowerCase().trim(), isDeleted: false });
        if (!user) {
            return (0, apiResponse_1.sendSuccess)(res, { emailSent: true }, 'If an account exists, reset instructions were generated');
        }
        const rawToken = crypto_1.default.randomBytes(24).toString('hex');
        user.resetPasswordTokenHash = (0, jwt_1.hashToken)(rawToken);
        user.resetPasswordExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await user.save();
        return (0, apiResponse_1.sendSuccess)(res, {
            emailSent: true,
            // Returned in non-production for local testing when SMTP is not configured
            ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
        }, 'If an account exists, reset instructions were generated');
    }
    catch (err) {
        next(err);
    }
}
async function resetPassword(req, res, next) {
    try {
        const tokenHash = (0, jwt_1.hashToken)(req.body.token);
        const user = await models_1.User.findOne({
            resetPasswordTokenHash: tokenHash,
            resetPasswordExpiresAt: { $gt: new Date() },
            isDeleted: false,
        }).select('+resetPasswordTokenHash +resetPasswordExpiresAt +passwordHash +refreshTokens');
        if (!user) {
            return next(new apiResponse_1.AppError('Invalid or expired password reset token', 400, 'INVALID_RESET_TOKEN'));
        }
        user.passwordHash = await bcryptjs_1.default.hash(req.body.newPassword, 12);
        user.resetPasswordTokenHash = null;
        user.resetPasswordExpiresAt = null;
        user.refreshTokens = [];
        await user.save();
        return (0, apiResponse_1.sendSuccess)(res, null, 'Password reset successful. Please login.');
    }
    catch (err) {
        next(err);
    }
}
async function changePassword(req, res, next) {
    try {
        if (!req.user)
            return next(new apiResponse_1.AppError('Unauthorized', 401, 'UNAUTHORIZED'));
        const user = await models_1.User.findById(req.user.id).select('+passwordHash +refreshTokens');
        if (!user)
            return next(new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND'));
        const valid = await bcryptjs_1.default.compare(req.body.currentPassword, user.passwordHash);
        if (!valid) {
            return next(new apiResponse_1.AppError('Current password is incorrect', 400, 'INVALID_PASSWORD'));
        }
        user.passwordHash = await bcryptjs_1.default.hash(req.body.newPassword, 12);
        user.refreshTokens = [];
        await user.save();
        return (0, apiResponse_1.sendSuccess)(res, null, 'Password updated successfully');
    }
    catch (err) {
        next(err);
    }
}
