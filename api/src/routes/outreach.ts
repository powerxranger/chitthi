import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import {
  DAILY_TEST_SEND_LIMIT,
  canSendToday,
  checkTestSendRecipient,
  isOutreachStatus,
  manualStatusError,
} from '../core/guards.js';
import type { OutreachStatus } from '../core/types.js';
import { dateOnly, getProfile, logEvent } from '../db.js';
import { outreachRecord } from '../dto.js';
import { ApiError } from '../errors.js';
import { requireSession } from '../session.js';
import { founderIdSchema, outreachPatchSchema, testSendSchema, validationApiError } from '../validation.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export function registerOutreachRoutes(app: FastifyInstance, ctx: AppContext) {
  /**
   * The only send the product performs. Guard: recipient must equal the saved profile email;
   * any other address (including founder candidates) is rejected before the mailer is called.
   */
  app.post('/api/outreach/test-send', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const parsed = testSendSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw validationApiError(parsed.error);
    const draftResult = await ctx.pool.query('SELECT * FROM drafts WHERE id = $1 AND session_id = $2', [parsed.data.draftId, sessionId]);
    const draft = draftResult.rows[0];
    if (!draft) throw new ApiError(404, 'draft_not_found', "That draft is no longer available. Open the founder's profile and create the draft again.");
    const profile = await getProfile(ctx.pool, sessionId);
    if (!profile) throw new ApiError(409, 'profile_required', 'Add your background first — then we can send a test copy to your own email.');

    const check = checkTestSendRecipient(parsed.data.recipient, profile.email);
    if (!check.ok) {
      const status = check.code === 'recipient_not_self' ? 403 : check.code === 'missing_recipient' || check.code === 'invalid_recipient' ? 400 : 409;
      throw new ApiError(status, check.code, check.message);
    }
    if (!draft.subject?.trim() || !draft.body?.trim()) {
      throw new ApiError(400, 'draft_empty', 'Add a subject and message before sending a test copy.');
    }

    const sentToday = await ctx.pool.query(
      "SELECT count(*)::int AS sent FROM outreach WHERE session_id = $1 AND sent_at > now() - interval '24 hours'",
      [sessionId],
    );
    if (!canSendToday(Number(sentToday.rows[0]?.sent ?? 0))) {
      throw new ApiError(429, 'daily_send_limit', `You've reached the test-send limit for today (${DAILY_TEST_SEND_LIMIT} per day). Your drafts are saved — try again tomorrow.`);
    }

    let result;
    try {
      result = await ctx.mailer.sendTest({ to: check.recipient, subject: draft.subject.trim(), text: draft.body });
    } catch (err) {
      console.error(`[mail] test send failed: ${(err as Error).message}`);
      throw new ApiError(502, 'send_failed', "The test email couldn't be sent right now. Your draft is saved — try again in a moment.");
    }

    const saved = await ctx.pool.query(
      `INSERT INTO outreach (session_id, founder_id, draft_id, status, sent_to, sent_at, sent_via, provider_message_id, updated_at)
       VALUES ($1, $2, $3, 'test_sent', $4, now(), $5, $6, now())
       ON CONFLICT (session_id, founder_id) DO UPDATE SET
         draft_id = EXCLUDED.draft_id,
         status = CASE WHEN outreach.status IN ('replied', 'no_reply') THEN outreach.status ELSE 'test_sent' END,
         sent_to = EXCLUDED.sent_to,
         sent_at = now(),
         sent_via = EXCLUDED.sent_via,
         provider_message_id = EXCLUDED.provider_message_id,
         updated_at = now()
       RETURNING *`,
      [sessionId, draft.founder_id, draft.id, check.recipient, result.sentVia, result.providerMessageId],
    );
    await logEvent(ctx.pool, sessionId, 'email.test_sent', { founderId: draft.founder_id, sentVia: result.sentVia });
    const message =
      result.sentVia === 'resend'
        ? `Test copy sent to ${check.recipient}. Only your own saved address was emailed — no founder was contacted.`
        : `Test send recorded (dry run) for ${check.recipient}. No real email left the server because no email provider is configured. Only your own saved address is ever eligible.`;
    return { outreach: outreachRecord(saved.rows[0]), delivery: result.sentVia, message };
  });

  app.get('/api/outreach', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const result = await ctx.pool.query(
      `SELECT o.*, f.name AS founder_name, f.role AS founder_role,
              s.id AS startup_id, s.name AS startup_name,
              d.subject AS subject, d.tone AS tone
         FROM outreach o
         JOIN founders f ON f.id = o.founder_id
         JOIN startups s ON s.id = f.startup_id
         LEFT JOIN drafts d ON d.id = o.draft_id
        WHERE o.session_id = $1
        ORDER BY o.updated_at DESC, o.created_at DESC`,
      [sessionId],
    );
    const rows = result.rows.map((row) => ({
      ...outreachRecord(row),
      founderName: row.founder_name,
      founderRole: row.founder_role,
      startupId: row.startup_id,
      startupName: row.startup_name,
      draftId: row.draft_id ?? null,
      subject: row.subject ?? null,
      tone: row.tone ?? null,
    }));
    const counts = { total: rows.length, draft: 0, testSent: 0, replied: 0, noReply: 0 };
    for (const row of rows) {
      if (row.status === 'draft') counts.draft += 1;
      else if (row.status === 'test_sent') counts.testSent += 1;
      else if (row.status === 'replied') counts.replied += 1;
      else if (row.status === 'no_reply') counts.noReply += 1;
    }
    return { rows, counts };
  });

  app.patch('/api/outreach/:founderId', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const params = request.params as { founderId?: string };
    const idCheck = founderIdSchema.safeParse(params.founderId || '');
    if (!idCheck.success) throw new ApiError(404, 'outreach_not_found', 'No outreach record for that founder yet. Draft an email first.');
    const parsed = outreachPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw validationApiError(parsed.error);
    const existing = await ctx.pool.query('SELECT * FROM outreach WHERE session_id = $1 AND founder_id = $2', [sessionId, idCheck.data]);
    const row: Row | undefined = existing.rows[0];
    if (!row) throw new ApiError(404, 'outreach_not_found', 'No outreach record for that founder yet. Draft an email first.');
    const current: OutreachStatus = isOutreachStatus(row.status) ? row.status : 'draft';
    if (parsed.data.status !== undefined) {
      const transitionError = manualStatusError(current, parsed.data.status);
      if (transitionError) throw new ApiError(409, 'invalid_transition', transitionError);
    }
    const nextStatus = parsed.data.status ?? current;
    const note = parsed.data.note === undefined ? row.note ?? null : parsed.data.note;
    const followUpAt = parsed.data.followUpAt === undefined ? dateOnly(row.follow_up_at) : parsed.data.followUpAt;
    const updated = await ctx.pool.query(
      `UPDATE outreach SET status = $3, note = $4, follow_up_at = $5, updated_at = now()
       WHERE session_id = $1 AND founder_id = $2 RETURNING *`,
      [sessionId, idCheck.data, nextStatus, note, followUpAt],
    );
    await logEvent(ctx.pool, sessionId, 'outreach.updated', { founderId: idCheck.data, status: nextStatus });
    return { outreach: outreachRecord(updated.rows[0]) };
  });
}
