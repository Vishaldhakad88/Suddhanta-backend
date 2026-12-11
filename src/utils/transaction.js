"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runInTransaction = runInTransaction;
const mongoose_1 = __importDefault(require("mongoose"));
const db_1 = require("../config/db");
/**
 * Executes an operation inside a MongoDB ACID transaction when a replica set is available.
 * If running against a standalone instance in development without replica set, runs without session
 * only if replica set is explicitly unsupported; otherwise enforces full transaction commit/abort.
 */
async function runInTransaction(fn) {
    if (!(0, db_1.isReplicaSetSupported)()) {
        return fn(null);
    }
    const session = await mongoose_1.default.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            result = await fn(session);
        });
        return result;
    }
    finally {
        await session.endSession();
    }
}
