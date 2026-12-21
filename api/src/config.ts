export type MailMode = 'auto' | 'resend' | 'dry_run';

/** The production web origin. When it is configured, any of the project's Vercel aliases/previews are allowed too. */
const PRODUCTION_WEB_ORIGIN = 'https://chitthi-two.vercel.app';
const PROJECT_VERCEL_ORIGIN = /^https:\/\/chitthi(?:-[a-z0-9-]+)?\.vercel\.app$/i;

/**
 * Decide whether a browser origin may call the API. The allowlist is exact, plus this project's
 * own Vercel production/preview hostnames so a reviewer who opens a deployment URL isn't blocked by CORS.
 */
export function isAllowedOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return true;
  if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return true;
  return allowedOrigins.includes(PRODUCTION_WEB_ORIGIN) && PROJECT_VERCEL_ORIGIN.test(origin);
}

export interface Config {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
  mailMode: MailMode;
  resendApiKey: string | null;
  resendFrom: string;
  deepseekApiKey: string | null;
  deepseekModel: string;
  deepseekBaseUrl: string;
}

function envString(env: NodeJS.ProcessEnv, key: string): string | null {
  const value = env[key]?.trim();
  return value ? value : null;
}

/** Load and validate runtime config. Throws early on missing required values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = envString(env, 'DATABASE_URL');
  if (!databaseUrl) throw new Error('DATABASE_URL is required (see api/.env.example).');
  const portRaw = Number(env.PORT);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 8787;
  const mailModeRaw = (env.MAIL_MODE || 'auto').trim();
  const mailMode: MailMode = mailModeRaw === 'resend' || mailModeRaw === 'dry_run' ? mailModeRaw : 'auto';
  const resendApiKey = envString(env, 'RESEND_API_KEY');
  if (mailMode === 'resend' && !resendApiKey) {
    throw new Error('MAIL_MODE=resend requires RESEND_API_KEY.');
  }
  const originsRaw = envString(env, 'ALLOWED_ORIGINS') || 'http://localhost:5173,http://127.0.0.1:5173';
  const allowedOrigins = originsRaw.split(',').map((origin) => origin.trim()).filter(Boolean);
  return {
    port,
    databaseUrl,
    allowedOrigins,
    mailMode,
    resendApiKey,
    resendFrom: envString(env, 'RESEND_FROM') || 'Chitthi <onboarding@resend.dev>',
    deepseekApiKey: envString(env, 'DEEPSEEK_API_KEY'),
    deepseekModel: envString(env, 'DEEPSEEK_MODEL') || 'deepseek-flash',
    deepseekBaseUrl: (envString(env, 'DEEPSEEK_BASE_URL') || 'https://api.deepseek.com').replace(/\/+$/, ''),
  };
}

/** The delivery mechanism that will actually be used for test sends. */
export function effectiveMailDelivery(config: Pick<Config, 'mailMode' | 'resendApiKey'>): 'resend' | 'dry_run' {
  if (config.mailMode === 'dry_run') return 'dry_run';
  if (config.mailMode === 'resend') return 'resend';
  return config.resendApiKey ? 'resend' : 'dry_run';
}
