"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initSocketIO = initSocketIO;
exports.emitToAdmins = emitToAdmins;
exports.emitToShop = emitToShop;
exports.emitToPlant = emitToPlant;
exports.emitToUser = emitToUser;
const socket_io_1 = require("socket.io");
const env_1 = require("../config/env");
const models_1 = require("../models");
const jwt_1 = require("../utils/jwt");
const constants_1 = require("../utils/constants");
let io = null;
const allowedOrigins = [
    env_1.env.clientUrl,
    'https://suddhanta.vercel.app',
    'http://localhost:5173',
].filter(Boolean);
function isOriginAllowed(origin) {
    if (!origin)
        return true;
    if (allowedOrigins.includes(origin))
        return true;
    return /^https:\/\/suddhanta(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin);
}
function initSocketIO(server) {
    io = new socket_io_1.Server(server, {
        cors: {
            origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
            credentials: true,
        },
    });
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (!token) {
                return next(new Error('Authentication required'));
            }
            const payload = (0, jwt_1.verifyAccessToken)(token);
            const user = await models_1.User.findById(payload.sub).select('organizationId role plantId shopId isActive isDeleted').lean();
            if (!user || user.isDeleted || !user.isActive) {
                return next(new Error('Account inactive'));
            }
            let effectiveRole = user.role;
            let effectivePlantId = user.plantId ? String(user.plantId) : null;
            let effectiveShopId = user.shopId ? String(user.shopId) : null;
            if (user.role === constants_1.ROLES.SUPER_ADMIN && payload.actingRole) {
                if (payload.actingRole === constants_1.ROLES.PLANT_ADMIN && payload.plantId) {
                    effectiveRole = constants_1.ROLES.PLANT_ADMIN;
                    effectivePlantId = String(payload.plantId);
                    effectiveShopId = null;
                }
                else if (payload.actingRole === constants_1.ROLES.SHOP_ADMIN && payload.shopId) {
                    effectiveRole = constants_1.ROLES.SHOP_ADMIN;
                    effectiveShopId = String(payload.shopId);
                    effectivePlantId = null;
                }
            }
            if (effectiveShopId) {
                const shop = await models_1.Shop.findById(effectiveShopId).select('isActive isDeleted').lean();
                if (!shop || shop.isDeleted || !shop.isActive) {
                    return next(new Error('Shop deactivated'));
                }
            }
            if (effectivePlantId) {
                const plant = await models_1.Plant.findById(effectivePlantId).select('isActive isDeleted').lean();
                if (!plant || plant.isDeleted || !plant.isActive) {
                    return next(new Error('Plant deactivated'));
                }
            }
            socket.data.user = {
                sub: String(user._id),
                organizationId: String(user.organizationId),
                role: effectiveRole,
                isSuperAdmin: user.role === constants_1.ROLES.SUPER_ADMIN,
                plantId: effectivePlantId,
                shopId: effectiveShopId,
            };
            next();
        }
        catch {
            next(new Error('Invalid token'));
        }
    });
    io.on('connection', (socket) => {
        const user = socket.data.user;
        socket.join(`user:${user.sub}`);
        if (user.role === constants_1.ROLES.SUPER_ADMIN || user.isSuperAdmin) {
            socket.join(`org:${user.organizationId}:admins`);
        }
        if (user.plantId) {
            socket.join(`plant:${user.plantId}`);
        }
        if (user.shopId) {
            socket.join(`shop:${user.shopId}`);
        }
    });
    return io;
}
function emitToAdmins(organizationId, event, data) {
    io?.to(`org:${organizationId}:admins`).emit(event, data);
}
function emitToShop(shopId, event, data) {
    io?.to(`shop:${shopId}`).emit(event, data);
}
function emitToPlant(plantId, event, data) {
    io?.to(`plant:${plantId}`).emit(event, data);
}
function emitToUser(userId, event, data) {
    io?.to(`user:${userId}`).emit(event, data);
}
