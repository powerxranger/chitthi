import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { ApiError } from './errors.js';
import { UUID_RE } from './validation.js';

declare module 'fastify' {
  interface FastifyRequest {
    clientId?: string;
  }
}

function readClientId(request: FastifyRequest): string | null {
  const raw = request.headers['x-client-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

/**
 * Anonymous per-browser session: the web app sends a random UUID as X-Client-Id.
 * Creates the session row on first use; all user data is keyed to it.
 */
export async function requireSession(pool: pg.Pool, request: FastifyRequest): Promise<string> {
  const header = request.headers['x-client-id'];
  if (header === undefined || (typeof header === 'string' && header.trim() === '')) {
    throw new ApiError(400, 'client_id_required', 'Missing X-Client-Id header. The app sends a random UUID for this browser.');
  }
  const clientId = readClientId(request);
  if (!clientId) throw new ApiError(400, 'client_id_invalid', 'X-Client-Id must be a UUID.');
  await pool.query(
    `INSERT INTO sessions (id) VALUES ($1)
     ON CONFLICT (id) DO UPDATE SET last_seen_at = now()`,
    [clientId],
  );
  request.clientId = clientId;
  return clientId;
}
