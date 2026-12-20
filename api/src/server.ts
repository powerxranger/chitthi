import { buildApp } from './app.js';
import { loadConfig } from './config.js';

// Local development convenience: load api/.env when present. Real deployments inject env vars.
try {
  process.loadEnvFile('.env');
} catch {
  /* no local .env file */
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const app = await buildApp({ config, logger: true });

  const shutdown = (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    app
      .close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error('Failed to start API:', err);
  process.exit(1);
});
