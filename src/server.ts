import http from 'http';
import { createApp } from './app';
import { connectDatabase } from './config/db';
import { env, validateEnv } from './config/env';
import { initSocketIO } from './sockets/socket';

async function bootstrap() {
  validateEnv();
  await connectDatabase();

  const app = createApp();
  const server = http.createServer(app);
  initSocketIO(server);

  server.listen(env.port, () => {
    console.log(`Suddhanta Dairy Server running on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
