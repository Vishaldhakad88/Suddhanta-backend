import http from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { env } from '../config/env';
import { verifyAccessToken } from '../utils/jwt';
import { ROLES } from '../utils/constants';

let io: SocketIOServer | null = null;

export function initSocketIO(server: http.Server): SocketIOServer {
  io = new SocketIOServer(server, {
    cors: {
      origin: env.clientUrl,
      credentials: true,
    },
  });

  io.use((socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const payload = verifyAccessToken(token);
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as {
      sub: string;
      organizationId: string;
      role: string;
      plantId?: string | null;
      shopId?: string | null;
    };

    socket.join(`user:${user.sub}`);
    if (user.role === ROLES.SUPER_ADMIN) {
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

export function emitToAdmins(organizationId: string, event: string, data: unknown): void {
  io?.to(`org:${organizationId}:admins`).emit(event, data);
}

export function emitToShop(shopId: string, event: string, data: unknown): void {
  io?.to(`shop:${shopId}`).emit(event, data);
}

export function emitToPlant(plantId: string, event: string, data: unknown): void {
  io?.to(`plant:${plantId}`).emit(event, data);
}

export function emitToUser(userId: string, event: string, data: unknown): void {
  io?.to(`user:${userId}`).emit(event, data);
}
