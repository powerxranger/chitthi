import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { SECTORS } from '../core/types.js';
import { dateOnly } from '../db.js';

export function registerMetaRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/health', async (_request, reply) => {
    try {
      await ctx.pool.query('SELECT 1');
      return { ok: true, service: 'chitthi-api' };
    } catch {
      return reply.code(503).send({ ok: false, error: 'database_unavailable' });
    }
  });

  app.get('/api/meta', async () => {
    const [byAcc, totals, emailCount, latest] = await Promise.all([
      ctx.pool.query('SELECT accelerator, count(*)::int AS startups FROM startups GROUP BY accelerator ORDER BY startups DESC, accelerator'),
      ctx.pool.query('SELECT (SELECT count(*)::int FROM startups) AS startups, (SELECT count(*)::int FROM founders) AS founders'),
      ctx.pool.query('SELECT count(*)::int AS count FROM founders WHERE email IS NOT NULL'),
      ctx.pool.query('SELECT max(fetched_at) AS latest FROM startups'),
    ]);
    return {
      dataset: {
        startups: Number(totals.rows[0]?.startups ?? 0),
        founders: Number(totals.rows[0]?.founders ?? 0),
        foundersWithEmailCandidate: Number(emailCount.rows[0]?.count ?? 0),
        byAccelerator: byAcc.rows.map((row) => ({ name: row.accelerator, startups: Number(row.startups) })),
        latestFetch: dateOnly(latest.rows[0]?.latest),
      },
      features: {
        aiPolish: ctx.polishAvailable,
        emailDelivery: ctx.mailer.delivery,
      },
      sectors: SECTORS,
      demoPolicy: 'Test copies are sent only to your own saved email. Founder addresses are never emailed.',
    };
  });
}
