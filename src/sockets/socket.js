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
function initSocketIO(server) {
    io = new socket_io_1.Server(server, {
        cors: {
            origin: env_1.env.clientUrl,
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
            if (user.shopId) {
                const shop = await models_1.Shop.findById(user.shopId).select('isActive isDeleted').lean();
                if (!shop || shop.isDeleted || !shop.isActive) {
                    return next(new Error('Shop deactivated'));
                }
            }
            if (user.plantId) {
                const plant = await models_1.Plant.findById(user.plantId).select('isActive isDeleted').lean();
                if (!plant || plant.isDeleted || !plant.isActive) {
                    return next(new Error('Plant deactivated'));
                }
            }
            socket.data.user = {
                sub: String(user._id),
                organizationId: String(user.organizationId),
                role: user.role,
                plantId: user.plantId ? String(user.plantId) : null,
                shopId: user.shopId ? String(user.shopId) : null,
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
        if (user.role === constants_1.ROLES.SUPER_ADMIN) {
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
