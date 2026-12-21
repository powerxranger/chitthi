import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { composeEmail } from '../core/emailCompose.js';
import { scoreMatch } from '../core/matching.js';
import type { Tone } from '../core/types.js';
import { getFounderWithStartup, getProfile, logEvent } from '../db.js';
import { draftDto } from '../dto.js';
import { ApiError } from '../errors.js';
import { sanitizeUsage, validatePolished, type PolishUsage } from '../polish.js';
import { requireSession } from '../session.js';
import { UUID_RE, draftGenerateSchema, draftPatchSchema, founderIdSchema, validationApiError } from '../validation.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

async function draftPayload(ctx: AppContext, row: Row) {
  const pair = await getFounderWithStartup(ctx.pool, row.founder_id);
  if (!pair) throw new ApiError(404, 'founder_not_found', 'That founder is no longer in the pool.');
  return draftDto(row, pair.founder, pair.startup);
}

export function registerDraftRoutes(app: FastifyInstance, ctx: AppContext) {
  /**
   * Generate (or regenerate) the draft for a founder. Deterministic template first; optional AI polish
   * only ever rephrases that template from supplied facts and falls back silently to it.
   */
  app.post('/api/drafts', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const parsed = draftGenerateSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw validationApiError(parsed.error);
    const { founderId } = parsed.data;
    const profile = await getProfile(ctx.pool, sessionId);
    if (!profile) throw new ApiError(409, 'profile_required', 'Add your background first — then we can draft emails.');
    const pair = await getFounderWithStartup(ctx.pool, founderId);
    if (!pair) throw new ApiError(404, 'founder_not_found', 'That founder is not in the pool.');
    const { founder, startup } = pair;
    const tone: Tone = parsed.data.tone ?? 'concise';
    const variant = parsed.data.variant ?? 0;
    const match = scoreMatch(profile, founder, startup);
    const template = composeEmail({ profile, founder, startup, match, tone, variant });

    let subject = template.subject;
    let body = template.body;
    let generator: 'template' | 'deepseek' = 'template';
    let polishUsage: PolishUsage | null = null;
    if (parsed.data.polish !== false && ctx.polishAvailable) {
      try {
        const polishRequest = { draft: template, profile, founder, startup, match, tone, variant };
        const candidate = await ctx.polisher(polishRequest);
        // Validate every polisher result, including injected ones: names, limits, no new numbers/links/markdown.
        const polished = candidate ? validatePolished(candidate, polishRequest) : null;
        if (polished) {
          subject = polished.subject;
          body = polished.body;
          generator = 'deepseek';
          // validatePolished returns only subject/body; carry provider usage across from the polisher result.
          polishUsage = sanitizeUsage((candidate as { usage?: unknown }).usage);
        }
      } catch (err) {
        console.warn(`[polish] unexpected error, using template draft: ${(err as Error).message}`);
      }
    }

    const saved = await ctx.pool.query(
      `INSERT INTO drafts (session_id, founder_id, subject, body, tone, grounded, generator, edited_by_user, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, false, now(), now())
       ON CONFLICT (session_id, founder_id) DO UPDATE SET
         subject = EXCLUDED.subject,
         body = EXCLUDED.body,
         tone = EXCLUDED.tone,
         grounded = EXCLUDED.grounded,
         generator = EXCLUDED.generator,
         edited_by_user = false,
         updated_at = now()
       RETURNING *`,
      [sessionId, founderId, subject, body, tone, JSON.stringify(template.grounded), generator],
    );
    await ctx.pool.query(
      `INSERT INTO outreach (session_id, founder_id, draft_id, status)
       VALUES ($1, $2, $3, 'draft')
       ON CONFLICT (session_id, founder_id) DO UPDATE SET draft_id = EXCLUDED.draft_id`,
      [sessionId, founderId, saved.rows[0].id],
    );
    await logEvent(ctx.pool, sessionId, 'draft.generated', { founderId, tone, generator });
    return {
      draft: await draftPayload(ctx, saved.rows[0]),
      polish: {
        available: ctx.polishAvailable,
        applied: generator === 'deepseek',
        ...(polishUsage ? { usage: polishUsage } : {}),
      },
    };
  });

  app.get('/api/drafts/:founderId', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const params = request.params as { founderId?: string };
    const idCheck = founderIdSchema.safeParse(params.founderId || '');
    if (!idCheck.success) throw new ApiError(404, 'draft_not_found', 'No draft yet for this founder.');
    const result = await ctx.pool.query('SELECT * FROM drafts WHERE session_id = $1 AND founder_id = $2', [sessionId, idCheck.data]);
    if (!result.rows[0]) throw new ApiError(404, 'draft_not_found', 'No draft yet for this founder.');
    return { draft: await draftPayload(ctx, result.rows[0]) };
  });

  app.patch('/api/drafts/:id', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const params = request.params as { id?: string };
    if (!params.id || !UUID_RE.test(params.id)) throw new ApiError(404, 'draft_not_found', 'That draft is no longer available.');
    const parsed = draftPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw validationApiError(parsed.error);
    const existing = await ctx.pool.query('SELECT * FROM drafts WHERE id = $1 AND session_id = $2', [params.id, sessionId]);
    const row = existing.rows[0];
    if (!row) throw new ApiError(404, 'draft_not_found', 'That draft is no longer available.');
    const subject = parsed.data.subject ?? row.subject;
    const body = parsed.data.body ?? row.body;
    const tone = parsed.data.tone ?? row.tone;
    const contentChanged = subject !== row.subject || body !== row.body;
    const edited = Boolean(row.edited_by_user) || contentChanged;
    const updated = await ctx.pool.query(
      `UPDATE drafts SET subject = $3, body = $4, tone = $5, edited_by_user = $6, updated_at = now()
       WHERE id = $1 AND session_id = $2 RETURNING *`,
      [params.id, sessionId, subject, body, tone, edited],
    );
    if (contentChanged) await logEvent(ctx.pool, sessionId, 'draft.edited', { founderId: row.founder_id });
    return { draft: await draftPayload(ctx, updated.rows[0]) };
  });
}
