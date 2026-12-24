"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateBusinessSettingsSchema = exports.updateShopSchema = exports.updatePlantSchema = exports.toggleLocationStatusSchema = exports.resetUserPasswordSchema = exports.createStaffUserSchema = exports.createShopSchema = exports.createPlantSchema = void 0;
exports.listPlants = listPlants;
exports.createPlant = createPlant;
exports.updatePlant = updatePlant;
exports.togglePlantStatus = togglePlantStatus;
exports.deletePlant = deletePlant;
exports.listShops = listShops;
exports.createShop = createShop;
exports.updateShop = updateShop;
exports.toggleShopStatus = toggleShopStatus;
exports.deleteShop = deleteShop;
exports.listUsers = listUsers;
exports.createStaffUser = createStaffUser;
exports.toggleUserStatus = toggleUserStatus;
exports.deleteUser = deleteUser;
exports.resetUserPassword = resetUserPassword;
exports.getBusinessSettings = getBusinessSettings;
exports.updateBusinessSettings = updateBusinessSettings;
exports.listAuditLogs = listAuditLogs;
exports.inspectShopOverview = inspectShopOverview;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const zod_1 = require("zod");
const env_1 = require("../config/env");
const models_1 = require("../models");
const auditService_1 = require("../services/auditService");
const galaService_1 = require("../services/galaService");
const apiResponse_1 = require("../utils/apiResponse");
const constants_1 = require("../utils/constants");
const transaction_1 = require("../utils/transaction");
exports.createPlantSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    code: zod_1.z.string().min(2).max(20),
    address: zod_1.z.string().min(3),
    city: zod_1.z.string().min(2),
    state: zod_1.z.string().optional().default(''),
    pincode: zod_1.z.string().optional().default(''),
    phone: apiResponse_1.phoneZodSchema,
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    capacityLitresPerDay: zod_1.z.coerce.number().min(0).optional().default(5000),
    managerName: zod_1.z.string().optional().default(''),
});
exports.createShopSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    code: zod_1.z.string().min(2).max(20),
    address: zod_1.z.string().min(3),
    city: zod_1.z.string().min(2),
    state: zod_1.z.string().optional().default(''),
    pincode: zod_1.z.string().optional().default(''),
    phone: apiResponse_1.phoneZodSchema,
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')).default(''),
    linkedPlantId: zod_1.z.string().nullable().optional().default(null),
    upiId: zod_1.z.string().optional().default(''),
    deliveryChargeOverride: zod_1.z.coerce.number().min(0).nullable().optional().default(null),
    minOrderAmountOverride: zod_1.z.coerce.number().min(0).nullable().optional().default(null),
});
exports.createStaffUserSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    email: zod_1.z.string().email(),
    phone: apiResponse_1.phoneZodSchema,
    password: zod_1.z.string().min(8, 'Password must be at least 8 characters'),
    role: zod_1.z.enum([
        constants_1.ROLES.SUPER_ADMIN,
        constants_1.ROLES.PLANT_ADMIN,
        constants_1.ROLES.PLANT_STAFF,
        constants_1.ROLES.SHOP_ADMIN,
        constants_1.ROLES.SHOP_STAFF,
        constants_1.ROLES.DELIVERY_BOY,
    ]),
    plantId: zod_1.z.string().nullable().optional().default(null),
    shopId: zod_1.z.string().nullable().optional().default(null),
});
exports.toggleLocationStatusSchema = zod_1.z.object({
    isActive: zod_1.z.boolean().optional(),
});
exports.updatePlantSchema = exports.createPlantSchema.partial();
exports.updateShopSchema = exports.createShopSchema.partial();
exports.updateBusinessSettingsSchema = zod_1.z.object({
    companyName: zod_1.z.string().min(2).optional(),
    tagline: zod_1.z.string().optional(),
    logoUrl: zod_1.z.string().optional(),
    address: zod_1.z.string().optional(),
    phone: zod_1.z.string().optional(),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')),
    gstNumber: zod_1.z.string().optional(),
    taxEnabled: zod_1.z.boolean().optional(),
    defaultTaxRate: zod_1.z.coerce.number().min(0).max(50).optional(),
    defaultDeliveryCharge: zod_1.z.coerce.number().min(0).optional(),
    minOrderAmount: zod_1.z.coerce.number().min(0).optional(),
    freeDeliveryThreshold: zod_1.z.coerce.number().min(0).optional(),
    upiId: zod_1.z.string().optional(),
    upiDisplayName: zod_1.z.string().optional(),
    upiQrNote: zod_1.z.string().optional(),
    invoicePrefix: zod_1.z.string().trim().max(15).optional(),
    nextInvoiceNumber: zod_1.z.coerce.number().int().min(1).optional(),
    invoiceFooter: zod_1.z.string().optional(),
    businessOpenTime: zod_1.z.string().optional(),
    businessCloseTime: zod_1.z.string().optional(),
    lowStockThresholdDefault: zod_1.z.coerce.number().min(0).optional(),
    expiryAlertDays: zod_1.z.coerce.number().int().min(1).optional(),
});
exports.resetUserPasswordSchema = zod_1.z.object({
    newPassword: zod_1.z.string().min(6).max(100),
});
// ==================== PLANTS ====================
async function listPlants(req, res, next) {
    try {
        const filter = {
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.query.activeOnly === 'true')
            filter.isActive = true;
        const plants = await models_1.Plant.find(filter)
            .sort({ createdAt: -1 })
            .lean();
        return (0, apiResponse_1.sendSuccess)(res, plants);
    }
    catch (err) {
        next(err);
    }
}
async function createPlant(req, res, next) {
    try {
        const plant = await (0, transaction_1.runInTransaction)(async (session) => {
            const [created] = await models_1.Plant.create([
                {
                    ...req.body,
                    code: req.body.code.toUpperCase().trim(),
                    organizationId: req.scope.organizationId,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.ensureLocationGalaAccounts)(req.scope.organizationId, 'PLANT', String(created._id), null, session);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                plantId: String(created._id),
                action: 'CREATE_PLANT',
                entityType: 'Plant',
                entityId: String(created._id),
                afterData: created,
            }, session);
            return created;
        });
        return (0, apiResponse_1.sendSuccess)(res, plant, 'Plant created successfully', 201);
    }
    catch (err) {
        next(err);
    }
}
async function updatePlant(req, res, next) {
    try {
        const updateData = { ...req.body };
        if (updateData.code)
            updateData.code = updateData.code.toUpperCase().trim();
        const plant = await models_1.Plant.findOneAndUpdate({ _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: false }, { $set: updateData }, { new: true, runValidators: true });
        if (!plant)
            return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
        return (0, apiResponse_1.sendSuccess)(res, plant, 'Plant updated');
    }
    catch (err) {
        next(err);
    }
}
async function togglePlantStatus(req, res, next) {
    try {
        const plant = await models_1.Plant.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        });
        if (!plant)
            return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
        plant.isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : !plant.isActive;
        await plant.save();
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: String(plant._id),
            action: 'TOGGLE_PLANT_STATUS',
            entityType: 'Plant',
            entityId: String(plant._id),
            afterData: { isActive: plant.isActive },
        });
        return (0, apiResponse_1.sendSuccess)(res, plant, plant.isActive ? 'Plant activated successfully' : 'Plant deactivated successfully');
    }
    catch (err) {
        next(err);
    }
}
async function deletePlant(req, res, next) {
    try {
        const plant = await models_1.Plant.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        });
        if (!plant)
            return next(new apiResponse_1.AppError('Plant not found', 404, 'PLANT_NOT_FOUND'));
        if (plant.isActive)
            return next(new apiResponse_1.AppError('Deactivate the plant before removing it', 400, 'PLANT_ACTIVE'));
        const activeStaffCount = await models_1.User.countDocuments({
            plantId: plant._id,
            isDeleted: false,
            isActive: true,
        });
        if (activeStaffCount > 0)
            return next(new apiResponse_1.AppError('Deactivate or reassign active plant staff before removing this plant', 400, 'ACTIVE_STAFF_EXISTS'));
        const [milkCnt, prodCnt, purchCnt, transferCnt, invCnt, expCnt, galaTxCnt, saleCnt, orderCnt, ledgerCnt, custPlantCnt] = await Promise.all([
            models_1.MilkCollection.countDocuments({ plantId: plant._id }),
            models_1.Production.countDocuments({ plantId: plant._id }),
            models_1.Purchase.countDocuments({ plantId: plant._id }),
            models_1.StockTransfer.countDocuments({ fromPlantId: plant._id }),
            models_1.Inventory.countDocuments({ plantId: plant._id }),
            models_1.Expense.countDocuments({ plantId: plant._id }),
            models_1.GalaTransaction.countDocuments({ plantId: plant._id }),
            models_1.Sale.countDocuments({ plantId: plant._id }),
            models_1.Order.countDocuments({ assignedPlantId: plant._id }),
            models_1.CustomerLedger.countDocuments({ plantId: plant._id }),
            models_1.Customer.countDocuments({ 'plantAccounts.plantId': plant._id }),
        ]);
        const hasHistory = milkCnt + prodCnt + purchCnt + transferCnt + invCnt + expCnt + galaTxCnt + saleCnt + orderCnt + ledgerCnt + custPlantCnt > 0;
        if (hasHistory) {
            plant.isDeleted = true;
            plant.isActive = false;
            plant.code = `${plant.code}_DEL_${Date.now()}`;
            await plant.save();
            const inactiveUsers = await models_1.User.find({ plantId: plant._id, isActive: false, isDeleted: false });
            for (const u of inactiveUsers) {
                u.isDeleted = true;
                u.email = `deleted_${Date.now()}_${u.email}`;
                await u.save();
            }
        }
        else {
            await models_1.User.deleteMany({ plantId: plant._id, isActive: false });
            await models_1.GalaAccount.deleteMany({ plantId: plant._id, locationType: 'PLANT' });
            await models_1.Plant.deleteOne({ _id: plant._id });
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: String(plant._id),
            action: 'DELETE_PLANT',
            entityType: 'Plant',
            entityId: String(plant._id),
            afterData: { name: plant.name, hardDeleted: !hasHistory },
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Inactive plant removed successfully');
    }
    catch (err) {
        next(err);
    }
}
// ==================== SHOPS ====================
async function listShops(req, res, next) {
    try {
        const filter = {
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.query.activeOnly === 'true')
            filter.isActive = true;
        const shops = await models_1.Shop.find(filter)
            .populate('linkedPlantId', 'name code')
            .sort({ createdAt: -1 })
            .lean();
        return (0, apiResponse_1.sendSuccess)(res, shops);
    }
    catch (err) {
        next(err);
    }
}
async function createShop(req, res, next) {
    try {
        const shop = await (0, transaction_1.runInTransaction)(async (session) => {
            const [created] = await models_1.Shop.create([
                {
                    ...req.body,
                    code: req.body.code.toUpperCase().trim(),
                    organizationId: req.scope.organizationId,
                    createdBy: req.user.id,
                },
            ], session ? { session } : undefined);
            await (0, galaService_1.ensureLocationGalaAccounts)(req.scope.organizationId, 'SHOP', null, String(created._id), session);
            await (0, auditService_1.recordAuditLog)({
                organizationId: req.scope.organizationId,
                actorUserId: req.user.id,
                actorRole: req.user.role,
                shopId: String(created._id),
                action: 'CREATE_SHOP',
                entityType: 'Shop',
                entityId: String(created._id),
                afterData: created,
            }, session);
            return created;
        });
        return (0, apiResponse_1.sendSuccess)(res, shop, 'Shop created successfully', 201);
    }
    catch (err) {
        next(err);
    }
}
async function updateShop(req, res, next) {
    try {
        const updateData = { ...req.body };
        if (updateData.code)
            updateData.code = updateData.code.toUpperCase().trim();
        const shop = await models_1.Shop.findOneAndUpdate({ _id: req.params.id, organizationId: req.scope.organizationId, isDeleted: false }, { $set: updateData }, { new: true, runValidators: true });
        if (!shop)
            return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
        return (0, apiResponse_1.sendSuccess)(res, shop, 'Shop updated');
    }
    catch (err) {
        next(err);
    }
}
async function toggleShopStatus(req, res, next) {
    try {
        const shop = await models_1.Shop.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        });
        if (!shop)
            return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
        shop.isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : !shop.isActive;
        await shop.save();
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            shopId: String(shop._id),
            action: 'TOGGLE_SHOP_STATUS',
            entityType: 'Shop',
            entityId: String(shop._id),
            afterData: { isActive: shop.isActive },
        });
        return (0, apiResponse_1.sendSuccess)(res, shop, shop.isActive ? 'Shop activated successfully' : 'Shop deactivated successfully');
    }
    catch (err) {
        next(err);
    }
}
async function deleteShop(req, res, next) {
    try {
        const shop = await models_1.Shop.findOne({
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        });
        if (!shop)
            return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
        if (shop.isActive)
            return next(new apiResponse_1.AppError('Deactivate the shop before removing it', 400, 'SHOP_ACTIVE'));
        const activeStaffCount = await models_1.User.countDocuments({
            shopId: shop._id,
            isDeleted: false,
            isActive: true,
        });
        if (activeStaffCount > 0)
            return next(new apiResponse_1.AppError('Deactivate or reassign active shop staff before removing this shop', 400, 'ACTIVE_STAFF_EXISTS'));
        const [saleCnt, orderCnt, transferCnt, invCnt, expCnt, galaTxCnt, ledgerCnt] = await Promise.all([
            models_1.Sale.countDocuments({ shopId: shop._id }),
            models_1.Order.countDocuments({ assignedShopId: shop._id }),
            models_1.StockTransfer.countDocuments({ toShopId: shop._id }),
            models_1.Inventory.countDocuments({ shopId: shop._id }),
            models_1.Expense.countDocuments({ shopId: shop._id }),
            models_1.GalaTransaction.countDocuments({ shopId: shop._id }),
            models_1.CustomerLedger.countDocuments({ shopId: shop._id }),
        ]);
        const hasHistory = saleCnt + orderCnt + transferCnt + invCnt + expCnt + galaTxCnt + ledgerCnt > 0;
        if (hasHistory) {
            shop.isDeleted = true;
            shop.isActive = false;
            shop.code = `${shop.code}_DEL_${Date.now()}`;
            await shop.save();
            const inactiveUsers = await models_1.User.find({ shopId: shop._id, isActive: false, isDeleted: false });
            for (const u of inactiveUsers) {
                u.isDeleted = true;
                u.email = `deleted_${Date.now()}_${u.email}`;
                await u.save();
            }
        }
        else {
            await models_1.User.deleteMany({ shopId: shop._id, isActive: false });
            await models_1.GalaAccount.deleteMany({ shopId: shop._id, locationType: 'SHOP' });
            await models_1.Shop.deleteOne({ _id: shop._id });
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            shopId: String(shop._id),
            action: 'DELETE_SHOP',
            entityType: 'Shop',
            entityId: String(shop._id),
            afterData: { name: shop.name, hardDeleted: !hasHistory },
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Inactive shop removed successfully');
    }
    catch (err) {
        next(err);
    }
}
// ==================== USERS & STAFF ====================
async function listUsers(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = {
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN || req.user.role === constants_1.ROLES.SHOP_STAFF) {
            filter.shopId = req.scope.shopId;
            filter.role = { $in: [constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY] };
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN || req.user.role === constants_1.ROLES.PLANT_STAFF) {
            filter.plantId = req.scope.plantId;
            filter.role = { $in: [constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF] };
        }
        else {
            if (req.query.role)
                filter.role = req.query.role;
            if (req.query.plantId)
                filter.plantId = req.query.plantId;
            if (req.query.shopId)
                filter.shopId = req.query.shopId;
        }
        if (req.query.search) {
            const s = (0, apiResponse_1.escapeRegex)(String(req.query.search));
            filter.$or = [{ name: new RegExp(s, 'i') }, { email: new RegExp(s, 'i') }, { phone: new RegExp(s, 'i') }];
        }
        const [users, total] = await Promise.all([
            models_1.User.find(filter)
                .populate('plantId', 'name code')
                .populate('shopId', 'name code')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.User.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, users, 'Users fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (err) {
        next(err);
    }
}
async function createStaffUser(req, res, next) {
    try {
        const { name, email, phone, password, role } = req.body;
        let { plantId, shopId } = req.body;
        // Scope enforcement for Shop Admin / Plant Admin creating their own staff
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN) {
            if (![constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY].includes(role)) {
                return next(new apiResponse_1.AppError('Shop Admin can only create Shop Staff or Delivery Boy accounts', 403, 'FORBIDDEN'));
            }
            shopId = req.scope.shopId;
            plantId = null;
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN) {
            if (role !== constants_1.ROLES.PLANT_STAFF) {
                return next(new apiResponse_1.AppError('Plant Admin can only create Plant Staff accounts', 403, 'FORBIDDEN'));
            }
            plantId = req.scope.plantId;
            shopId = null;
        }
        if ([constants_1.ROLES.PLANT_ADMIN, constants_1.ROLES.PLANT_STAFF].includes(role)) {
            if (!plantId)
                return next(new apiResponse_1.AppError('plantId is required for Plant roles', 400, 'PLANT_REQUIRED'));
            shopId = null;
            const plant = await models_1.Plant.findOne({ _id: plantId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
            if (!plant)
                return next(new apiResponse_1.AppError('Assigned plant not found', 404, 'PLANT_NOT_FOUND'));
        }
        else if ([constants_1.ROLES.SHOP_ADMIN, constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY].includes(role)) {
            if (!shopId)
                return next(new apiResponse_1.AppError('shopId is required for Shop and Delivery roles', 400, 'SHOP_REQUIRED'));
            plantId = null;
            const shop = await models_1.Shop.findOne({ _id: shopId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
            if (!shop)
                return next(new apiResponse_1.AppError('Assigned shop not found', 404, 'SHOP_NOT_FOUND'));
        }
        else {
            plantId = null;
            shopId = null;
        }
        const exists = await models_1.User.findOne({ email: email.toLowerCase().trim() });
        if (exists) {
            return next(new apiResponse_1.AppError('Email already exists', 409, 'EMAIL_EXISTS'));
        }
        const passwordHash = await bcryptjs_1.default.hash(password, 12);
        const created = await models_1.User.create({
            organizationId: req.scope.organizationId,
            name: name.trim(),
            email: email.toLowerCase().trim(),
            phone: phone.trim(),
            passwordHash,
            role,
            plantId: plantId || null,
            shopId: shopId || null,
            createdBy: req.user.id,
        });
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: plantId || null,
            shopId: shopId || null,
            action: 'CREATE_STAFF_USER',
            entityType: 'User',
            entityId: String(created._id),
            afterData: { name: created.name, email: created.email, role: created.role },
        });
        return (0, apiResponse_1.sendSuccess)(res, {
            id: created._id,
            name: created.name,
            email: created.email,
            phone: created.phone,
            role: created.role,
            plantId: created.plantId,
            shopId: created.shopId,
            isActive: created.isActive,
        }, 'User created successfully', 201);
    }
    catch (err) {
        next(err);
    }
}
async function toggleUserStatus(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN) {
            filter.shopId = req.scope.shopId;
            filter.role = { $in: [constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY] };
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN) {
            filter.plantId = req.scope.plantId;
            filter.role = constants_1.ROLES.PLANT_STAFF;
        }
        const target = await models_1.User.findOne(filter);
        if (!target)
            return next(new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND'));
        if (String(target._id) === String(req.user.id))
            return next(new apiResponse_1.AppError('You cannot deactivate your own account', 400, 'SELF_STATUS_CHANGE'));
        target.isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : !target.isActive;
        await target.save();
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'TOGGLE_USER_STATUS',
            entityType: 'User',
            entityId: String(target._id),
            afterData: { isActive: target.isActive },
        });
        return (0, apiResponse_1.sendSuccess)(res, { id: target._id, isActive: target.isActive }, 'User status updated');
    }
    catch (err) {
        next(err);
    }
}
async function deleteUser(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN) {
            filter.shopId = req.scope.shopId;
            filter.role = { $in: [constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY] };
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN) {
            filter.plantId = req.scope.plantId;
            filter.role = constants_1.ROLES.PLANT_STAFF;
        }
        const target = await models_1.User.findOne(filter);
        if (!target)
            return next(new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND'));
        if (String(target._id) === String(req.user.id))
            return next(new apiResponse_1.AppError('You cannot remove your own account', 400, 'SELF_DELETE'));
        if (target.isActive)
            return next(new apiResponse_1.AppError('Deactivate this user before removing', 400, 'USER_ACTIVE'));
        const [saleCnt, expCnt, galaCnt, milkCnt, prodCnt, purchCnt, transferCnt, deliveryCnt] = await Promise.all([
            models_1.Sale.countDocuments({ createdBy: target._id }),
            models_1.Expense.countDocuments({ createdBy: target._id }),
            models_1.GalaTransaction.countDocuments({ createdBy: target._id }),
            models_1.MilkCollection.countDocuments({ createdBy: target._id }),
            models_1.Production.countDocuments({ createdBy: target._id }),
            models_1.Purchase.countDocuments({ createdBy: target._id }),
            models_1.StockTransfer.countDocuments({ $or: [{ createdBy: target._id }, { receivedBy: target._id }] }),
            models_1.DeliveryAssignment.countDocuments({ deliveryBoyId: target._id }),
        ]);
        const hasHistory = saleCnt + expCnt + galaCnt + milkCnt + prodCnt + purchCnt + transferCnt + deliveryCnt > 0;
        if (hasHistory) {
            target.isDeleted = true;
            target.isActive = false;
            target.email = `deleted_${Date.now()}_${target.email}`;
            await target.save();
        }
        else {
            await models_1.User.deleteOne({ _id: target._id });
        }
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'DELETE_USER',
            entityType: 'User',
            entityId: String(target._id),
            afterData: { name: target.name, role: target.role, hardDeleted: !hasHistory },
        });
        return (0, apiResponse_1.sendSuccess)(res, null, 'Inactive user removed successfully');
    }
    catch (err) {
        next(err);
    }
}
async function resetUserPassword(req, res, next) {
    try {
        const filter = {
            _id: req.params.id,
            organizationId: req.scope.organizationId,
            isDeleted: false,
        };
        if (req.user.role === constants_1.ROLES.SHOP_ADMIN) {
            filter.shopId = req.scope.shopId;
            filter.role = { $in: [constants_1.ROLES.SHOP_STAFF, constants_1.ROLES.DELIVERY_BOY] };
        }
        else if (req.user.role === constants_1.ROLES.PLANT_ADMIN) {
            filter.plantId = req.scope.plantId;
            filter.role = constants_1.ROLES.PLANT_STAFF;
        }
        const target = await models_1.User.findOne(filter).select('+refreshTokens');
        if (!target)
            return next(new apiResponse_1.AppError('User not found', 404, 'USER_NOT_FOUND'));
        if (target.role === constants_1.ROLES.CUSTOMER) {
            return next(new apiResponse_1.AppError('Customer passwords cannot be reset from admin panel', 403, 'FORBIDDEN'));
        }
        target.passwordHash = await bcryptjs_1.default.hash(req.body.newPassword, 12);
        target.refreshTokens = [];
        await target.save();
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            plantId: target.plantId ? String(target.plantId) : null,
            shopId: target.shopId ? String(target.shopId) : null,
            action: 'RESET_USER_PASSWORD',
            entityType: 'User',
            entityId: String(target._id),
            afterData: { email: target.email, role: target.role },
        });
        return (0, apiResponse_1.sendSuccess)(res, { id: target._id, name: target.name, email: target.email, role: target.role }, 'Password updated successfully');
    }
    catch (err) {
        next(err);
    }
}
// ==================== SETTINGS & AUDIT LOGS ====================
async function getBusinessSettings(req, res, next) {
    try {
        const settings = await models_1.BusinessSettings.findOne({ organizationId: req.scope.organizationId }).lean();
        return (0, apiResponse_1.sendSuccess)(res, {
            companyName: 'SUDDHANTA DAIRY',
            invoicePrefix: 'SD',
            taxEnabled: true,
            defaultTaxRate: 0,
            defaultDeliveryCharge: 20,
            minOrderAmount: 100,
            freeDeliveryThreshold: 500,
            ...(settings || {}),
            nextInvoiceNumber: settings?.nextInvoiceNumber ?? 1001,
            integrations: {
                cloudinaryConfigured: (0, env_1.isCloudinaryConfigured)(),
                paymentGatewayConfigured: false, // Razorpay/gateway pending future integration
            },
        });
    }
    catch (err) {
        next(err);
    }
}
async function updateBusinessSettings(req, res, next) {
    try {
        const updateData = { ...req.body };
        if (updateData.nextInvoiceNumber !== undefined) {
            const current = await models_1.BusinessSettings.findOne({ organizationId: req.scope.organizationId })
                .select('nextInvoiceNumber')
                .lean();
            if (current?.nextInvoiceNumber && Number(updateData.nextInvoiceNumber) < Number(current.nextInvoiceNumber)) {
                delete updateData.nextInvoiceNumber;
            }
        }
        const settings = await models_1.BusinessSettings.findOneAndUpdate(
            { organizationId: req.scope.organizationId },
            { $set: updateData },
            { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
        );
        await (0, auditService_1.recordAuditLog)({
            organizationId: req.scope.organizationId,
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'UPDATE_BUSINESS_SETTINGS',
            entityType: 'BusinessSettings',
            entityId: String(settings._id),
            afterData: updateData,
        });
        return (0, apiResponse_1.sendSuccess)(res, settings, 'Business settings updated');
    }
    catch (err) {
        next(err);
    }
}
async function listAuditLogs(req, res, next) {
    try {
        const { page, limit, skip } = (0, apiResponse_1.parsePagination)(req.query);
        const filter = { organizationId: req.scope.organizationId };
        if (req.query.entityType)
            filter.entityType = req.query.entityType;
        if (req.query.action)
            filter.action = new RegExp((0, apiResponse_1.escapeRegex)(String(req.query.action)), 'i');
        const [logs, total] = await Promise.all([
            models_1.AuditLog.find(filter)
                .populate('actorUserId', 'name email role')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            models_1.AuditLog.countDocuments(filter),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, logs, 'Audit logs fetched', 200, {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (err) {
        next(err);
    }
}
// ==================== SUPER ADMIN LOCATION INSPECTOR ====================
async function inspectShopOverview(req, res, next) {
    try {
        const { shopId } = req.params;
        const shop = await models_1.Shop.findOne({ _id: shopId, organizationId: req.scope.organizationId, isDeleted: false }).lean();
        if (!shop)
            return next(new apiResponse_1.AppError('Shop not found', 404, 'SHOP_NOT_FOUND'));
        const [galas, recentSales, recentOrders, stockItems, staff, recentExpenses] = await Promise.all([
            models_1.GalaAccount.find({ shopId, locationType: 'SHOP' }).lean(),
            models_1.Sale.find({ shopId }).sort({ createdAt: -1 }).limit(15).lean(),
            models_1.Order.find({ assignedShopId: shopId }).sort({ createdAt: -1 }).limit(15).lean(),
            models_1.Inventory.find({ shopId, locationType: 'SHOP' }).populate('productId', 'name sku unit defaultSellingPrice').lean(),
            models_1.User.find({ shopId, isDeleted: false }).select('name email phone role isActive').lean(),
            models_1.Expense.find({ shopId, locationType: 'SHOP' }).sort({ expenseDate: -1 }).limit(10).lean(),
        ]);
        return (0, apiResponse_1.sendSuccess)(res, {
            shop,
            galas,
            recentSales,
            recentOrders,
            stockItems,
            staff,
            recentExpenses,
        });
    }
    catch (err) {
        next(err);
    }
}
