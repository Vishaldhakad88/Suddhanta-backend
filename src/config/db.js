"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectDatabase = connectDatabase;
exports.isReplicaSetSupported = isReplicaSetSupported;
exports.disconnectDatabase = disconnectDatabase;
const mongoose_1 = __importDefault(require("mongoose"));
const env_1 = require("./env");
let replicaSetSupported = false;
async function connectDatabase() {
    mongoose_1.default.set('strictQuery', true);
    await mongoose_1.default.connect(env_1.env.mongodbUri);
    console.log(`MongoDB connected: ${mongoose_1.default.connection.host}:${mongoose_1.default.connection.port}/${mongoose_1.default.connection.name}`);
    try {
        const admin = mongoose_1.default.connection.db?.admin();
        if (admin) {
            const hello = await admin.command({ hello: 1 });
            replicaSetSupported = Boolean(hello.setName || hello.isreplicaset);
            console.log(`MongoDB Replica Set mode: ${replicaSetSupported ? `enabled (${hello.setName})` : 'standalone'}`);
        }
    }
    catch {
        replicaSetSupported = false;
    }
}
function isReplicaSetSupported() {
    return replicaSetSupported;
}
async function disconnectDatabase() {
    await mongoose_1.default.disconnect();
}
