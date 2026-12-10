import mongoose from 'mongoose';
import { env } from './env';

let replicaSetSupported = false;

export async function connectDatabase(): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongodbUri);
  console.log(`MongoDB connected: ${mongoose.connection.host}:${mongoose.connection.port}/${mongoose.connection.name}`);

  try {
    const admin = mongoose.connection.db?.admin();
    if (admin) {
      const hello = await admin.command({ hello: 1 });
      replicaSetSupported = Boolean(hello.setName || hello.isreplicaset);
      console.log(`MongoDB Replica Set mode: ${replicaSetSupported ? `enabled (${hello.setName})` : 'standalone'}`);
    }
  } catch {
    replicaSetSupported = false;
  }
}

export function isReplicaSetSupported(): boolean {
  return replicaSetSupported;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
