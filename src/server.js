"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const http_1 = __importDefault(require("http"));
const app_1 = require("./app");
const db_1 = require("./config/db");
const env_1 = require("./config/env");
const socket_1 = require("./sockets/socket");
const eventReminderService_1 = require("./services/eventReminderService");
async function bootstrap() {
    (0, env_1.validateEnv)();
    await (0, db_1.connectDatabase)();
    const app = (0, app_1.createApp)();
    const server = http_1.default.createServer(app);
    (0, socket_1.initSocketIO)(server);
    server.listen(env_1.env.port, () => {
        console.log(`Suddhanta Dairy Server running on http://localhost:${env_1.env.port}`);
        (0, eventReminderService_1.startEventOrderReminderScheduler)();
    });
}
bootstrap().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
});
