"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.changePasswordSchema = exports.resetPasswordSchema = exports.forgotPasswordSchema = exports.loginSchema = exports.registerSchema = exports.switchLocationSchema = void 0;
exports.registerCustomer = registerCustomer;
exports.login = login;
exports.refresh = refresh;
exports.logout = logout;
exports.getMe = getMe;
exports.switchLocation = switchLocation;
exports.exitLocation = exitLocation;
exports.forgotPassword = forgotPassword;
exports.resetPassword = resetPassword;
exports.changePassword = changePassword;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const uuid_1 = require("uuid");
const zod_1 = require("zod");
const env_1 = require("../config/env");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const emailService_1 = require("../services/emailService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const jwt_1 = require("../utils/jwt");
const transaction_1 = require("../utils/transaction");
exports.registerSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2).max(100),
    email: zod_1.z.string().trim().email(),
    phone: apiResponse_1.phoneZodSchema,
    password: zod_1.z.string().min(8, 'Password must be at least 8 characters').max(100),
});
exports.verifyTwoFactorSchema = zod_1.z.object({
    tempToken: zod_1.z.string().min(10),
    otp: zod_1.z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit 2FA OTP'),
});
exports.toggleTwoFactorSchema = zod_1.z.object({
    enabled: zod_1.z.boolean(),
    password: zod_1.z.string().optional().default(''),
});
exports.verifyTwoFactor = verifyTwoFactor;
exports.toggleTwoFactor = toggleTwoFactor;
exports.loginSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
    password: zod_1.z.string().min(1),
});
exports.forgotPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
});
exports.resetPasswordSchema = zod_1.z.object({
    token: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.string().trim().min(10).optional()),
    email: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.string().trim().email().optional()),
    otp: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP sent to your email').optional()),
    newPassword: zod_1.z.string().min(6).max(100),
}).refine((d) => Boolean(d.token || (d.email && d.otp)), {
    message: 'Provide either a reset token or your email and 6-digit OTP',
});
exports.changePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1),
    newPassword: zod_1.z.string().min(6).max(100),
});
exports.switchLocationSchema = zod_1.z.object({
    locationType: zod_1.z.enum(['PLANT', 'SHOP']),
    targetId: zod_1.z.string().min(1),
});
function setRefreshCookie(res, refreshToken) {
    res.cookie('sd_refresh_token', refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 7 * 24 * 60 * 60 * 1000,
    });
}
async function issueSessionTokens(userId, actingScope) {
    const user = await models_1.User.findById(userId).select('+refreshTokens');
    if (!user)
        throw new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND');
    const jti = (0, uuid_1.v4)();
    const hasActing = Boolean(actingScope && user.role === constants_1.ROLES.SUPER_ADMIN);
    const accessToken = (0, jwt_1.signAccessToken)({
        sub: String(user._id),
        organizationId: String(user.organizationId),
        role: hasActing ? actingScope.actingRole : user.role,
        plantId: hasActing ? actingScope.plantId : user.plantId ? String(user.plantId) : null,
        shopId: hasActing ? actingScope.shopId : user.shopId ? String(user.shopId) : null,
        customerId: user.customerId ? String(user.customerId) : null,
        ...(hasActing ? { actingRole: actingScope.actingRole } : {}),
    });
    const refreshToken = (0, jwt_1.signRefreshToken)({
        sub: String(user._id),
        jti,
        ...(hasActing ? { actingScope } : {}),
    });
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
        const normalizedPhone = (0, apiResponse_1.normalizePhone)(phone);
        const phoneRegex = (0, apiResponse_1.buildPhoneMatchRegex)(phone);
        const [existingEmail, existingPhoneUser] = await Promise.all([
            models_1.User.findOne({ email: normalizedEmail }).lean(),
            models_1.User.findOne({ phone: phoneRegex, isDeleted: false }).lean(),
        ]);
        if (existingEmail) {
            return next(new apiResponse_1.AppError('Email is already registered', 409, 'EMAIL_EXISTS'));
        }
        if (existingPhoneUser) {
            return next(new apiResponse_1.AppError(`An account is already registered with mobile number (${normalizedPhone})`, 409, 'PHONE_EXISTS'));
        }
        const org = await models_1.Organization.findOne({ isActive: true }).sort({ createdAt: 1 });
        if (!org) {
            return next(new apiResponse_1.AppError('No active organization configured', 500, 'ORG_MISSING'));
        }
        const passwordHash = await bcryptjs_1.default.hash(password, 12);
        const { userId } = await (0, transaction_1.runInTransaction)(async (session) => {
            const existingCustomer = await models_1.Customer.findOne({
                organizationId: org._id,
                phone: phoneRegex,
                isActive: { $ne: false },
            }).session(session || null);
            if (existingCustomer) {
                if (existingCustomer.userId || (existingCustomer.email && existingCustomer.email !== normalizedEmail)) {
                    throw new apiResponse_1.AppError(`Customer "${existingCustomer.name}" is already registered with mobile number (${normalizedPhone})`, 409, 'PHONE_EXISTS');
                }
            }
            const customer = existingCustomer
                ? existingCustomer
                : (await models_1.Customer.create([
                    {
                        organizationId: org._id,
                        name: name.trim(),
                        phone: normalizedPhone,
                        email: normalizedEmail,
                    },
                ], session ? { session } : undefined))[0];
            const [user] = await models_1.User.create([
                {
                    organizationId: org._id,
                    name: name.trim(),
                    email: normalizedEmail,
                    phone: normalizedPhone,
                    passwordHash,
                    role: constants_1.ROLES.CUSTOMER,
                    customerId: customer._id,
                },
            ], session ? { session } : undefined);
            customer.userId = user._id;
            if (!customer.email)
                customer.email = normalizedEmail;
            if (!customer.phone)
                customer.phone = normalizedPhone;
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
        const user = await models_1.User.findOne({ email: email.toLowerCase().trim(), isDeleted: false }).select('+passwordHash +failedLoginAttempts +lockUntil');
        if (!user) {
            return next(new apiResponse_1.AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
        }
        if (!user.isActive) {
            return next(new apiResponse_1.AppError('Your account has been deactivated. Contact administrator.', 403, 'ACCOUNT_INACTIVE'));
        }
        if (user.lockUntil && new Date(user.lockUntil).getTime() > Date.now()) {
            const minsLeft = Math.max(1, Math.ceil((new Date(user.lockUntil).getTime() - Date.now()) / 60000));
            return next(new apiResponse_1.AppError(`Account temporarily locked due to too many failed attempts. Try again in ${minsLeft} minute(s).`, 423, 'ACCOUNT_LOCKED'));
        }
        const isValid = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!isValid) {
            const attempts = Number(user.failedLoginAttempts || 0) + 1;
            const shouldLock = attempts >= 5;
            await models_1.User.updateOne({ _id: user._id }, {
                $set: {
                    failedLoginAttempts: shouldLock ? 0 : attempts,
                    lockUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
                },
            });
            await (0, auditService_1.recordAuditLog)({
                organizationId: String(user.organizationId),
                actorUserId: String(user._id),
                actorRole: user.role,
                plantId: user.plantId ? String(user.plantId) : null,
                shopId: user.shopId ? String(user.shopId) : null,
                action: shouldLock ? 'ACCOUNT_LOCKED' : 'FAILED_LOGIN',
                entityType: 'User',
                entityId: String(user._id),
                ipAddress: req.ip || '',
                userAgent: req.headers['user-agent'] || '',
            }).catch(() => {});
            if (shouldLock) {
                return next(new apiResponse_1.AppError('Account temporarily locked for 15 minutes due to 5 failed login attempts.', 423, 'ACCOUNT_LOCKED'));
            }
            return next(new apiResponse_1.AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS'));
        }
        if (user.failedLoginAttempts || user.lockUntil) {
            await models_1.User.updateOne({ _id: user._id }, { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } });
        }
        else {
            await models_1.User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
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
        if (user.twoFactorEnabled && [constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.SHOP_ADMIN].includes(user.role)) {
            const otp = (0, jwt_1.generateOtp)(6);
            await models_1.User.updateOne({ _id: user._id }, {
                $set: {
                    twoFactorOtpHash: (0, jwt_1.hashToken)(otp),
                    twoFactorOtpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
                    twoFactorOtpAttempts: 0,
                },
            });
            try {
                await (0, emailService_1.sendTwoFactorOtpEmail)({
                    to: user.email,
                    name: user.name,
                    otp,
                    expiresMinutes: 10,
                });
            }
            catch (mailErr) {
                console.error('2FA email send failed:', mailErr);
                return next(new apiResponse_1.AppError('Could not send 2FA OTP email. Check SMTP settings or try again.', 500, 'EMAIL_SEND_FAILED'));
            }
            const [local, domain] = String(user.email).split('@');
            const maskedEmail = domain ? `${local.slice(0, 2)}***@${domain}` : user.email;
            const tempToken = (0, jwt_1.signTwoFactorToken)(String(user._id));
            return (0, apiResponse_1.sendSuccess)(res, {
                requires2FA: true,
                email: maskedEmail,
                tempToken,
            }, '6-digit 2FA OTP sent to your registered email');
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
        if (decoded.actingScope && user.role === constants_1.ROLES.SUPER_ADMIN) {
            if (decoded.actingScope.shopId) {
                const shop = await models_1.Shop.findOne({ _id: decoded.actingScope.shopId, organizationId: user.organizationId }).select('isActive isDeleted').lean();
                if (!shop || shop.isDeleted || !shop.isActive) {
                    return next(new apiResponse_1.AppError('Switched shop is deactivated', 401, 'SHOP_INACTIVE'));
                }
            }
            if (decoded.actingScope.plantId) {
                const plant = await models_1.Plant.findOne({ _id: decoded.actingScope.plantId, organizationId: user.organizationId }).select('isActive isDeleted').lean();
                if (!plant || plant.isDeleted || !plant.isActive) {
                    return next(new apiResponse_1.AppError('Switched plant is deactivated', 401, 'PLANT_INACTIVE'));
                }
            }
        }
        const tokenHash = (0, jwt_1.hashToken)(incomingToken);
        const consumed = await models_1.User.findOneAndUpdate({
            _id: user._id,
            refreshTokens: {
                $elemMatch: {
                    tokenHash,
                    jti: decoded.jti,
                    expiresAt: { $gt: new Date() },
                },
            },
        }, { $pull: { refreshTokens: { tokenHash } } }, { new: true });
        if (!consumed) {
            // Potential token reuse attack: revoke all active sessions for this user
            await models_1.User.updateOne({ _id: user._id }, { $set: { refreshTokens: [] } });
            return next(new apiResponse_1.AppError('Refresh token reuse or expiration detected. Please login again.', 401, 'REFRESH_REVOKED'));
        }
        const { accessToken, refreshToken } = await issueSessionTokens(String(user._id), decoded.actingScope || undefined);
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
async function verifyTwoFactor(req, res, next) {
    try {
        const { tempToken, otp } = req.body;
        let decoded;
        try {
            decoded = (0, jwt_1.verifyTwoFactorToken)(tempToken);
        }
        catch {
            return next(new apiResponse_1.AppError('2FA session expired. Please login again.', 401, 'TWO_FA_EXPIRED'));
        }
        const user = await models_1.User.findOne({ _id: decoded.sub, isDeleted: false }).select('+twoFactorOtpHash +twoFactorOtpExpiresAt +twoFactorOtpAttempts');
        if (!user || !user.isActive) {
            return next(new apiResponse_1.AppError('Account is inactive or does not exist', 401, 'UNAUTHORIZED'));
        }
        if (!user.twoFactorOtpHash || !user.twoFactorOtpExpiresAt || new Date(user.twoFactorOtpExpiresAt).getTime() < Date.now()) {
            return next(new apiResponse_1.AppError('2FA OTP has expired. Please login again.', 401, 'OTP_EXPIRED'));
        }
        if (Number(user.twoFactorOtpAttempts || 0) >= 5) {
            return next(new apiResponse_1.AppError('Too many invalid OTP attempts. Please login again.', 429, 'OTP_ATTEMPTS_EXCEEDED'));
        }
        const hashed = (0, jwt_1.hashToken)(String(otp).trim());
        if (hashed !== user.twoFactorOtpHash) {
            await models_1.User.updateOne({ _id: user._id }, { $inc: { twoFactorOtpAttempts: 1 } });
            return next(new apiResponse_1.AppError('Invalid 2FA OTP code. Please try again.', 401, 'INVALID_OTP'));
        }
        await models_1.User.updateOne({ _id: user._id }, {
            $set: {
                twoFactorOtpHash: null,
                twoFactorOtpExpiresAt: null,
                twoFactorOtpAttempts: 0,
                lastLoginAt: new Date(),
            },
        });
        const [plant, shop] = await Promise.all([
            user.plantId ? models_1.Plant.findById(user.plantId).select('name code city isActive isDeleted').lean() : null,
            user.shopId ? models_1.Shop.findById(user.shopId).select('name code city upiId isActive isDeleted').lean() : null,
        ]);
        const { accessToken, refreshToken } = await issueSessionTokens(String(user._id));
        setRefreshCookie(res, refreshToken);
        await (0, auditService_1.recordAuditLog)({
            organizationId: String(user.organizationId),
            actorUserId: String(user._id),
            actorRole: user.role,
            plantId: user.plantId ? String(user.plantId) : null,
            shopId: user.shopId ? String(user.shopId) : null,
            action: 'USER_LOGIN_2FA',
            entityType: 'User',
            entityId: String(user._id),
            ipAddress: req.ip || '',
            userAgent: req.headers['user-agent'] || '',
        }).catch(() => {});
        return (0, apiResponse_1.sendSuccess)(res, {
            accessToken,
            refreshToken,
            user: {
                id: String(user._id),
                organizationId: String(user.organizationId),
                name: user.name,
                email: user.email,
                phone: user.phone,
                role: user.role,
                plantId: user.plantId ? String(user.plantId) : null,
                shopId: user.shopId ? String(user.shopId) : null,
                customerId: user.customerId ? String(user.customerId) : null,
                twoFactorEnabled: Boolean(user.twoFactorEnabled),
                plant: plant ? { id: String(plant._id), name: plant.name, code: plant.code, city: plant.city } : null,
                shop: shop ? { id: String(shop._id), name: shop.name, code: shop.code, city: shop.city, upiId: shop.upiId } : null,
            },
        }, '2FA verified. Login successful!');
    }
    catch (err) {
        next(err);
    }
}
async function toggleTwoFactor(req, res, next) {
    try {
        if (!req.user || ![constants_1.ROLES.SUPER_ADMIN, constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.SHOP_ADMIN].includes(req.user.role)) {
            return next(new apiResponse_1.AppError('Only Admin accounts can manage 2FA', 403, 'FORBIDDEN'));
        }
        const { enabled, password } = req.body;
        const user = await models_1.User.findById(req.user.id).select('+passwordHash');
        if (!user) {
            return next(new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND'));
        }
        if (enabled && !(0, env_1.isSmtpConfigured)()) {
            return next(new apiResponse_1.AppError('SMTP email service must be configured before enabling Email OTP 2FA', 400, 'SMTP_NOT_CONFIGURED'));
        }
        if (!enabled) {
            if (!password) {
                return next(new apiResponse_1.AppError('Enter your current password to disable 2FA', 400, 'PASSWORD_REQUIRED'));
            }
            const ok = await bcryptjs_1.default.compare(password, user.passwordHash);
            if (!ok) {
                return next(new apiResponse_1.AppError('Incorrect password', 401, 'INVALID_PASSWORD'));
            }
        }
        user.twoFactorEnabled = Boolean(enabled);
        await user.save();
        await (0, auditService_1.recordAuditLog)({
            organizationId: String(user.organizationId),
            actorUserId: String(user._id),
            actorRole: user.role,
            action: enabled ? 'ENABLE_2FA' : 'DISABLE_2FA',
            entityType: 'User',
            entityId: String(user._id),
            ipAddress: req.ip || '',
            userAgent: req.headers['user-agent'] || '',
        }).catch(() => {});
        return (0, apiResponse_1.sendSuccess)(res, { twoFactorEnabled: user.twoFactorEnabled }, enabled ? 'Two-Factor Authentication (Email OTP) enabled!' : 'Two-Factor Authentication disabled.');
    }
    catch (err) {
        next(err);
    }
}
async function switchLocation(req, res, next) {
    try {
        if (!req.user)
            return next(new apiResponse_1.AppError('Unauthorized', 401, 'UNAUTHORIZED'));
        const dbUser = await models_1.User.findById(req.user.id).lean();
        if (!dbUser || dbUser.isDeleted || !dbUser.isActive || dbUser.role !== constants_1.ROLES.SUPER_ADMIN) {
            return next(new apiResponse_1.AppError('Only active Super Admin can directly login into a Plant or Shop panel', 403, 'FORBIDDEN'));
        }
        const { locationType, targetId } = req.body;
        let plant = null;
        let shop = null;
        let actingRole = constants_1.ROLES.SHOP_ADMIN;
        if (locationType === 'PLANT') {
            plant = await models_1.Plant.findOne({ _id: targetId, organizationId: dbUser.organizationId, isDeleted: false })
                .select('name code city address phone isActive')
                .lean();
            if (!plant)
                return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
            if (!plant.isActive)
                return next(new apiResponse_1.AppError('Please activate this Plant before logging into its panel', 400, 'PLANT_INACTIVE'));
            actingRole = constants_1.ROLES.PLANT_ADMIN;
        }
        else {
            shop = await models_1.Shop.findOne({ _id: targetId, organizationId: dbUser.organizationId, isDeleted: false })
                .select('name code city address phone upiId isActive')
                .lean();
            if (!shop)
                return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
            if (!shop.isActive)
                return next(new apiResponse_1.AppError('Please activate this Shop before logging into its panel', 400, 'SHOP_INACTIVE'));
            actingRole = constants_1.ROLES.SHOP_ADMIN;
        }
        const actingScope = {
            actingRole,
            plantId: plant ? String(plant._id) : null,
            shopId: shop ? String(shop._id) : null,
        };
        const incomingRefresh = req.cookies?.sd_refresh_token || req.body?.refreshToken;
        if (incomingRefresh) {
            await models_1.User.updateOne({ _id: dbUser._id }, { $pull: { refreshTokens: { tokenHash: (0, jwt_1.hashToken)(incomingRefresh) } } });
        }
        const { accessToken, refreshToken } = await issueSessionTokens(String(dbUser._id), actingScope);
        setRefreshCookie(res, refreshToken);
        await (0, auditService_1.recordAuditLog)({
            organizationId: String(dbUser.organizationId),
            actorUserId: String(dbUser._id),
            actorRole: constants_1.ROLES.SUPER_ADMIN,
            plantId: actingScope.plantId,
            shopId: actingScope.shopId,
            action: locationType === 'PLANT' ? 'ADMIN_DIRECT_LOGIN_PLANT' : 'ADMIN_DIRECT_LOGIN_SHOP',
            entityType: locationType === 'PLANT' ? 'Plant' : 'Shop',
            entityId: targetId,
            afterData: { name: plant?.name || shop?.name, code: plant?.code || shop?.code },
        });
        return (0, apiResponse_1.sendSuccess)(res, {
            accessToken,
            refreshToken,
            user: {
                id: dbUser._id,
                organizationId: dbUser.organizationId,
                name: dbUser.name,
                email: dbUser.email,
                phone: dbUser.phone,
                role: actingRole,
                plantId: actingScope.plantId,
                shopId: actingScope.shopId,
                customerId: null,
                plant,
                shop,
                isImpersonating: true,
                originalRole: constants_1.ROLES.SUPER_ADMIN,
            },
        }, `Switched into ${plant?.name || shop?.name} panel`);
    }
    catch (err) {
        next(err);
    }
}
async function exitLocation(req, res, next) {
    try {
        if (!req.user)
            return next(new apiResponse_1.AppError('Unauthorized', 401, 'UNAUTHORIZED'));
        const dbUser = await models_1.User.findById(req.user.id).lean();
        if (!dbUser || dbUser.isDeleted || !dbUser.isActive || dbUser.role !== constants_1.ROLES.SUPER_ADMIN) {
            return next(new apiResponse_1.AppError('Forbidden', 403, 'FORBIDDEN'));
        }
        const incomingRefresh = req.cookies?.sd_refresh_token || req.body?.refreshToken;
        if (incomingRefresh) {
            await models_1.User.updateOne({ _id: dbUser._id }, { $pull: { refreshTokens: { tokenHash: (0, jwt_1.hashToken)(incomingRefresh) } } });
        }
        const { accessToken, refreshToken } = await issueSessionTokens(String(dbUser._id));
        setRefreshCookie(res, refreshToken);
        await (0, auditService_1.recordAuditLog)({
            organizationId: String(dbUser.organizationId),
            actorUserId: String(dbUser._id),
            actorRole: constants_1.ROLES.SUPER_ADMIN,
            action: 'ADMIN_EXIT_LOCATION_PANEL',
            entityType: 'User',
            entityId: String(dbUser._id),
        });
        return (0, apiResponse_1.sendSuccess)(res, {
            accessToken,
            refreshToken,
            user: {
                id: dbUser._id,
                organizationId: dbUser.organizationId,
                name: dbUser.name,
                email: dbUser.email,
                phone: dbUser.phone,
                role: dbUser.role,
                plantId: null,
                shopId: null,
                customerId: null,
                plant: null,
                shop: null,
                isImpersonating: false,
                originalRole: constants_1.ROLES.SUPER_ADMIN,
            },
        }, 'Returned to Super Admin panel');
    }
    catch (err) {
        next(err);
    }
}
async function forgotPassword(req, res, next) {
    try {
        const smtpReady = (0, env_1.isSmtpConfigured)();
        const allowDevFallback = process.env.ALLOW_DEV_RESET_TOKEN === 'true' && env_1.env.nodeEnv === 'development';
        if (!smtpReady && !allowDevFallback) {
            return next(new apiResponse_1.AppError('Password reset email service is not configured yet. Please configure SMTP settings on the server.', 503, 'EMAIL_NOT_CONFIGURED'));
        }
        const user = await models_1.User.findOne({ email: req.body.email.toLowerCase().trim(), isDeleted: false, isActive: true });
        if (!user) {
            return (0, apiResponse_1.sendSuccess)(res, { emailSent: true }, 'If an account exists with this email, a reset OTP and link have been sent');
        }
        const rawToken = crypto_1.default.randomBytes(24).toString('hex');
        const otp = String(crypto_1.default.randomInt(100000, 1000000));
        user.resetPasswordTokenHash = (0, jwt_1.hashToken)(rawToken);
        user.resetPasswordOtpHash = (0, jwt_1.hashToken)(`${user.email}:${otp}`);
        user.resetPasswordExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        user.resetPasswordAttempts = 0;
        await user.save();
        if (smtpReady) {
            const baseClientUrl = String(env_1.env.clientUrl || 'http://localhost:5173').replace(/\/+$/, '');
            const resetUrl = `${baseClientUrl}/forgot-password?token=${encodeURIComponent(rawToken)}`;
            try {
                await (0, emailService_1.sendPasswordResetEmail)({
                    to: user.email,
                    name: user.name,
                    otp,
                    resetUrl,
                    expiresMinutes: 30,
                });
            }
            catch (mailErr) {
                console.error('Failed to send password reset email:', mailErr);
                user.resetPasswordTokenHash = null;
                user.resetPasswordOtpHash = null;
                user.resetPasswordExpiresAt = null;
                user.resetPasswordAttempts = 0;
                await user.save();
                return next(new apiResponse_1.AppError('Failed to send reset email. Please check SMTP email settings or try again later.', 502, 'EMAIL_SEND_FAILED'));
            }
        }
        return (0, apiResponse_1.sendSuccess)(res, {
            emailSent: smtpReady,
            ...(allowDevFallback ? { devResetToken: rawToken, devOtp: otp } : {}),
        }, 'If an account exists with this email, a reset OTP and link have been sent');
    }
    catch (err) {
        next(err);
    }
}
async function resetPassword(req, res, next) {
    try {
        let user = null;
        if (req.body.token) {
            const tokenHash = (0, jwt_1.hashToken)(req.body.token);
            user = await models_1.User.findOne({
                resetPasswordTokenHash: tokenHash,
                resetPasswordExpiresAt: { $gt: new Date() },
                isDeleted: false,
                isActive: true,
            }).select('+resetPasswordTokenHash +resetPasswordOtpHash +resetPasswordExpiresAt +resetPasswordAttempts +passwordHash +refreshTokens');
            if (!user) {
                return next(new apiResponse_1.AppError('Invalid or expired password reset link or token', 400, 'INVALID_RESET_TOKEN'));
            }
        }
        else {
            const normalizedEmail = String(req.body.email || '').toLowerCase().trim();
            const otp = String(req.body.otp || '').trim();
            user = await models_1.User.findOne({
                email: normalizedEmail,
                resetPasswordExpiresAt: { $gt: new Date() },
                isDeleted: false,
                isActive: true,
            }).select('+resetPasswordTokenHash +resetPasswordOtpHash +resetPasswordExpiresAt +resetPasswordAttempts +passwordHash +refreshTokens');
            if (!user || !user.resetPasswordOtpHash) {
                return next(new apiResponse_1.AppError('Invalid or expired reset OTP. Please request a new one.', 400, 'INVALID_RESET_OTP'));
            }
            if ((user.resetPasswordAttempts || 0) >= 5) {
                user.resetPasswordTokenHash = null;
                user.resetPasswordOtpHash = null;
                user.resetPasswordExpiresAt = null;
                user.resetPasswordAttempts = 0;
                await user.save();
                return next(new apiResponse_1.AppError('Too many incorrect OTP attempts. Please request a new OTP.', 400, 'OTP_ATTEMPTS_EXCEEDED'));
            }
            const expectedOtpHash = (0, jwt_1.hashToken)(`${normalizedEmail}:${otp}`);
            if (expectedOtpHash !== user.resetPasswordOtpHash) {
                const updatedAttemptUser = await models_1.User.findOneAndUpdate(
                    { _id: user._id },
                    { $inc: { resetPasswordAttempts: 1 } },
                    { new: true }
                ).select('+resetPasswordAttempts');
                if ((updatedAttemptUser?.resetPasswordAttempts || 0) >= 5) {
                    await models_1.User.updateOne(
                        { _id: user._id },
                        {
                            $set: {
                                resetPasswordTokenHash: null,
                                resetPasswordOtpHash: null,
                                resetPasswordExpiresAt: null,
                                resetPasswordAttempts: 0,
                            },
                        }
                    );
                    return next(new apiResponse_1.AppError('Too many incorrect OTP attempts. Please request a new OTP.', 400, 'OTP_ATTEMPTS_EXCEEDED'));
                }
                return next(new apiResponse_1.AppError('Invalid OTP. Please check your email and try again.', 400, 'INVALID_RESET_OTP'));
            }
        }
        user.passwordHash = await bcryptjs_1.default.hash(req.body.newPassword, 12);
        user.resetPasswordTokenHash = null;
        user.resetPasswordOtpHash = null;
        user.resetPasswordExpiresAt = null;
        user.resetPasswordAttempts = 0;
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
        const actingScope = req.user.isImpersonating
            ? { actingRole: req.user.role, plantId: req.user.plantId, shopId: req.user.shopId }
            : undefined;
        const { accessToken, refreshToken } = await issueSessionTokens(String(user._id), actingScope);
        setRefreshCookie(res, refreshToken);
        return (0, apiResponse_1.sendSuccess)(res, { accessToken, refreshToken }, 'Password updated successfully');
    }
    catch (err) {
        next(err);
    }
}
