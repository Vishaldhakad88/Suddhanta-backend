"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initSocketIO = initSocketIO;
exports.emitToAdmins = emitToAdmins;
exports.emitToShop = emitToShop;
exports.emitToPlant = emitToPlant;
exports.emitToUser = emitToUser;
const socket_io_1 = require("socket.io");
const env_1 = require("../config/env");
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
    io.use((socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (!token) {
                return next(new Error('Authentication required'));
            }
            const payload = (0, jwt_1.verifyAccessToken)(token);
            socket.data.user = payload;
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
