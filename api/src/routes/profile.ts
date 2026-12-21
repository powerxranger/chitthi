import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { CvError, extractCvLinks, extractCvText, parseCv, profilePatchFromCv } from '../core/cv.js';
import { deleteSessionDraftsAndOutreach, getProfile, logEvent, saveProfile } from '../db.js';
import { ApiError } from '../errors.js';
import { requireSession } from '../session.js';
import { profileFromInput, profileInputSchema, validationApiError } from '../validation.js';

export function registerProfileRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/profile', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const profile = await getProfile(ctx.pool, sessionId);
    return { profile };
  });

  /** Load the bundled sample persona. Resets drafts and outreach so the demo starts clean. */
  app.post('/api/profile/sample', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const client = await ctx.pool.connect();
    try {
      await client.query('BEGIN');
      await deleteSessionDraftsAndOutreach(client, sessionId);
      const saved = await saveProfile(client, sessionId, ctx.sampleProfile, { isSample: true, cvFilename: null });
      await logEvent(client, sessionId, 'sample.loaded');
      await client.query('COMMIT');
      return { profile: saved };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  app.put('/api/profile', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const parsed = profileInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw validationApiError(parsed.error);
    const existing = await getProfile(ctx.pool, sessionId);
    const profile = profileFromInput(parsed.data, {
      isSample: existing?.isSample ?? false,
      cvFilename: existing?.cvFilename ?? null,
    });
    // Saving facts that came from an uploaded CV means this is the user's own profile, not the sample persona.
    const usedCvFacts = Object.values(profile.factsMeta ?? {}).includes('cv');
    const saved = await saveProfile(ctx.pool, sessionId, profile, {
      isSample: Boolean(existing?.isSample) && !usedCvFacts,
      cvFilename: profile.cvFilename ?? null,
    });
    await logEvent(ctx.pool, sessionId, 'profile.updated');
    return { profile: saved };
  });

  /** Parse an uploaded CV and return the editable facts. The file itself is never stored. */
  app.post('/api/profile/cv', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    let filename = 'cv';
    let buffer: Buffer;
    let truncated = false;
    try {
      const part = await request.file();
      if (!part) throw new ApiError(400, 'file_required', 'Choose a CV file to upload (PDF, DOCX, TXT or MD, up to 5 MB).');
      filename = part.filename || 'cv';
      buffer = await part.toBuffer();
      truncated = Boolean(part.file?.truncated);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const code = (err as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new ApiError(413, 'cv_too_large', 'That file is larger than 5 MB. Upload a shorter CV or add your profile manually.');
      }
      if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT') {
        throw new ApiError(400, 'file_required', 'Upload one CV file at a time.');
      }
      if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE' || /multipart/i.test((err as Error).message || '')) {
        throw new ApiError(400, 'file_required', 'Choose a CV file to upload (PDF, DOCX, TXT or MD, up to 5 MB).');
      }
      throw err;
    }
    if (truncated) throw new ApiError(413, 'cv_too_large', 'That file is larger than 5 MB. Upload a shorter CV or add your profile manually.');
    try {
      const text = await extractCvText(filename, buffer);
      const links = await extractCvLinks(filename, buffer);
      const parsed = parseCv(text, links);
      const { patch, facts } = profilePatchFromCv(parsed);
      await logEvent(ctx.pool, sessionId, 'cv.parsed', { filename, facts });
      return { filename, patch, facts };
    } catch (err) {
      if (err instanceof CvError) {
        const status = err.code === 'unsupported_type' ? 415 : err.code === 'too_large' ? 413 : 422;
        throw new ApiError(status, `cv_${err.code}`, err.message);
      }
      throw err;
    }
  });
}
