import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig, type Config } from './config.js';
import type { AppContext } from './context.js';
import { MAX_CV_BYTES } from './core/cv.js';
import type { Profile } from './core/types.js';
import { createPool } from './db.js';
import { ApiError, errorPayload, isPgError } from './errors.js';
import { createMailer, type Mailer } from './mailer.js';
import { createDeepSeekPolisher, type Polisher } from './polish.js';
import { registerDiscoveryRoutes } from './routes/discovery.js';
import { registerDraftRoutes } from './routes/drafts.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerOutreachRoutes } from './routes/outreach.js';
import { registerProfileRoutes } from './routes/profile.js';
import { readSampleProfile } from './sample.js';

export interface BuildAppOptions {
  config?: Config;
  mailer?: Mailer;
  polisher?: Polisher;
  polishAvailable?: boolean;
  sampleProfile?: Profile;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig(process.env);
  const pool = createPool(config.databaseUrl);
  const mailer = options.mailer ?? createMailer(config);
  const polisher = options.polisher ?? createDeepSeekPolisher(config);
  const polishAvailable = options.polishAvailable ?? (options.polisher ? true : Boolean(config.deepseekApiKey));
  const sampleProfile = options.sampleProfile ?? (await readSampleProfile());

  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 512 * 1024, trustProxy: true });

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-client-id'],
    maxAge: 86_400,
  });
  await app.register(multipart, {
    limits: { fileSize: MAX_CV_BYTES, files: 1, fields: 5, parts: 12 },
  });

  const ctx: AppContext = { config, pool, mailer, polisher, polishAvailable, sampleProfile };
  registerMetaRoutes(app, ctx);
  registerProfileRoutes(app, ctx);
  registerDiscoveryRoutes(app, ctx);
  registerDraftRoutes(app, ctx);
  registerOutreachRoutes(app, ctx);

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(errorPayload('not_found', 'Route not found.'));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send(errorPayload(error.code, error.message, error.fields));
    }
    const code = (error as { code?: string }).code;
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send(errorPayload('payload_too_large', 'That file is larger than 5 MB. Upload a shorter CV or add your profile manually.'));
    }
    if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT' || code === 'FST_FIELDS_LIMIT') {
      return reply.code(400).send(errorPayload('file_required', 'Upload one CV file at a time.'));
    }
    if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      return reply.code(400).send(errorPayload('file_required', 'Choose a CV file to upload (PDF, DOCX, TXT or MD, up to 5 MB).'));
    }
    if (code === 'FST_ERR_CTP_INVALID_JSON_BODY' || code === 'FST_ERR_CTP_EMPTY_JSON_BODY' || code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply.code(code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ? 415 : 400).send(errorPayload('validation_error', 'Send a valid JSON body.'));
    }
    if (isPgError(error) && ['ECONNREFUSED', 'ETIMEDOUT', '57P01', '57P03', '08006', '08001'].includes(error.code || '')) {
      request.log.error({ err: error }, 'Database unavailable');
      return reply.code(503).send(errorPayload('service_unavailable', 'The database is not reachable right now. Please try again in a moment.'));
    }
    if (statusCode === 413) return reply.code(413).send(errorPayload('payload_too_large', 'That request is too large.'));
    if (statusCode === 415) return reply.code(415).send(errorPayload('unsupported_media_type', 'Send JSON with Content-Type: application/json.'));
    request.log.error({ err: error }, 'Unhandled API error');
    return reply.code(500).send(errorPayload('internal_error', 'Something went wrong on our side. Please try again.'));
  });

  app.addHook('onClose', async () => {
    await pool.end();
  });

  return app;
}
