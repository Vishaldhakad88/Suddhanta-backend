import mongoose, { ClientSession } from 'mongoose';
import { isReplicaSetSupported } from '../config/db';

/**
 * Executes an operation inside a MongoDB ACID transaction when a replica set is available.
 * If running against a standalone instance in development without replica set, runs without session
 * only if replica set is explicitly unsupported; otherwise enforces full transaction commit/abort.
 */
export async function runInTransaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  if (!isReplicaSetSupported()) {
    return fn(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
