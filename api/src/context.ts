import type pg from 'pg';
import type { Config } from './config.js';
import type { Profile } from './core/types.js';
import type { Mailer } from './mailer.js';
import type { Polisher } from './polish.js';

export interface AppContext {
  config: Config;
  pool: pg.Pool;
  mailer: Mailer;
  polisher: Polisher;
  polishAvailable: boolean;
  sampleProfile: Profile;
}
