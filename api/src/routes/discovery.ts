import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { rankFounders, scoreMatch, type FounderMatch } from '../core/matching.js';
import { citiesMatch } from '../core/text.js';
import { SECTORS, type Profile } from '../core/types.js';
import { loadPool, getFounderWithStartup, getProfile, isoDate } from '../db.js';
import { matchSummary, founderDetail, startupDetail, founderSummary } from '../dto.js';
import { ApiError } from '../errors.js';
import { requireSession } from '../session.js';
import { founderIdSchema } from '../validation.js';

const BANDS = ['Strong', 'Good', 'Possible'] as const;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requireProfile(profile: Profile | null): Profile {
  if (!profile) throw new ApiError(409, 'profile_required', 'Add your background first — then we can rank founders for you.');
  return profile;
}

export function registerDiscoveryRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/matches', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const profile = requireProfile(await getProfile(ctx.pool, sessionId));
    const query = request.query as Record<string, string | string[] | undefined>;
    const limitRaw = Number(firstValue(query.limit));
    const offsetRaw = Number(firstValue(query.offset));
    const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 30;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;
    const sector = firstValue(query.sector)?.trim() || null;
    if (sector && !(SECTORS as readonly string[]).includes(sector)) {
      throw new ApiError(400, 'validation_error', 'Unknown sector filter.', { sector: 'Pick a sector from the supported list.' });
    }
    const city = firstValue(query.city)?.trim() || null;
    const hiringOnly = ['1', 'true'].includes((firstValue(query.hiring) || '').toLowerCase());
    const band = firstValue(query.band)?.trim() || null;
    if (band && !(BANDS as readonly string[]).includes(band)) {
      throw new ApiError(400, 'validation_error', 'Unknown match-quality filter.', { band: 'Pick Strong, Good or Possible.' });
    }

    const { startups, founders } = await loadPool(ctx.pool);
    const ranked = rankFounders(profile, startups, founders);

    const counts = {
      all: ranked.length,
      strong: ranked.filter((m) => m.band === 'Strong').length,
      good: ranked.filter((m) => m.band === 'Good').length,
      possible: ranked.filter((m) => m.band === 'Possible').length,
    };

    let filtered: FounderMatch[] = ranked;
    if (sector) filtered = filtered.filter((m) => m.startup.sectors.includes(sector));
    if (city) filtered = filtered.filter((m) => citiesMatch(m.startup.city, city));
    if (hiringOnly) filtered = filtered.filter((m) => m.startup.isHiring === true);
    if (band) filtered = filtered.filter((m) => m.band === band);

    const page = filtered.slice(offset, offset + limit).map(matchSummary);
    const updated = await ctx.pool.query('SELECT updated_at FROM profiles WHERE session_id = $1', [sessionId]);
    return {
      total: ranked.length,
      filteredTotal: filtered.length,
      limit,
      offset,
      counts,
      matches: page,
      profileUpdatedAt: isoDate(updated.rows[0]?.updated_at),
    };
  });

  app.get('/api/founders/:id', async (request) => {
    const sessionId = await requireSession(ctx.pool, request);
    const profile = requireProfile(await getProfile(ctx.pool, sessionId));
    const params = request.params as { id?: string };
    const idCheck = founderIdSchema.safeParse(params.id || '');
    if (!idCheck.success) throw new ApiError(404, 'founder_not_found', 'That founder is not in the pool.');
    const row = await getFounderWithStartup(ctx.pool, idCheck.data);
    if (!row) throw new ApiError(404, 'founder_not_found', 'That founder is not in the pool.');
    const match = scoreMatch(profile, row.founder, row.startup);
    const cofounders = await ctx.pool.query(
      'SELECT id, name, first_name, role, role_kind FROM founders WHERE startup_id = $1 AND id <> $2 ORDER BY role_kind, name',
      [row.startup.id, row.founder.id],
    );
    return {
      founder: founderDetail(row.founder),
      startup: startupDetail(row.startup),
      match: {
        founderId: match.founderId,
        score: match.score,
        band: match.band,
        breakdown: match.breakdown,
        reasons: match.reasons,
        matchedConcepts: match.matchedConcepts,
      },
      cofounders: cofounders.rows.map((c) =>
        founderSummary({
          ...row.founder,
          id: c.id,
          name: c.name,
          firstName: c.first_name,
          role: c.role,
          roleKind: c.role_kind,
        }),
      ),
    };
  });
}
