#!/usr/bin/env node
/**
 * Validates data/startups.json + data/founders.json for the invariants the app relies on.
 * Run after build-dataset.mjs. Exits non-zero on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const startups = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'startups.json'), 'utf8'));
const founders = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'founders.json'), 'utf8'));

const errors = [];
const warnings = [];
const fail = (message) => errors.push(message);
const warn = (message) => warnings.push(message);

const SECTORS = new Set([
  'AI & ML', 'Fintech', 'Health & Bio', 'Edtech', 'Developer Tools', 'SaaS & B2B',
  'Consumer & Marketplace', 'Climate & Energy', 'Hardware & Deep Tech', 'Logistics & Mobility', 'PropTech & Real Estate',
]);

if (!Array.isArray(startups) || !Array.isArray(founders)) fail('data files must contain arrays');
if (startups.length < 240) fail(`expected at least 240 startups, got ${startups.length}`);
if (founders.length < 450) fail(`expected at least 450 founders, got ${founders.length}`);

const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value);
const isNonEmpty = (value) => typeof value === 'string' && value.trim().length > 0;

const startupIds = new Set();
const seenSlugs = new Set();
const domains = new Map();
for (const s of startups) {
  const label = s.name || s.id || '(unnamed startup)';
  if (!isNonEmpty(s.id)) fail(`startup without id: ${label}`);
  if (startupIds.has(s.id)) fail(`duplicate startup id: ${s.id}`);
  startupIds.add(s.id);
  if (!isNonEmpty(s.name)) fail(`startup without name: ${s.id}`);
  if (!isNonEmpty(s.slug)) fail(`${label}: missing slug`);
  if (seenSlugs.has(s.slug)) fail(`${label}: duplicate slug ${s.slug}`);
  seenSlugs.add(s.slug);
  if (!isHttpUrl(s.website)) fail(`${label}: invalid website ${s.website}`);
  if (!isHttpUrl(s.source?.url)) fail(`${label}: invalid source url`);
  if (!isNonEmpty(s.oneLiner)) fail(`${label}: missing oneLiner`);
  if (!isNonEmpty(s.description)) fail(`${label}: missing description`);
  if (!Array.isArray(s.sectors) || s.sectors.length === 0) fail(`${label}: no sectors`);
  for (const sector of s.sectors || []) if (!SECTORS.has(sector)) fail(`${label}: unknown sector ${sector}`);
  if (s.country !== 'India') fail(`${label}: country is not India`);
  if (s.city !== null && !isNonEmpty(s.city)) fail(`${label}: city must be string or null`);
  if (!['Y Combinator', 'Antler India', 'Blume Ventures'].includes(s.accelerator)) fail(`${label}: unexpected accelerator ${s.accelerator}`);
  if (s.stage !== null && !['Early', 'Growth'].includes(s.stage)) fail(`${label}: unexpected stage ${s.stage}`);
  if (s.batchYear !== null && !Number.isInteger(s.batchYear)) fail(`${label}: batchYear not integer`);
  if (s.teamSize !== null && !(Number.isInteger(s.teamSize) && s.teamSize >= 0)) fail(`${label}: invalid teamSize`);
  if (!isNonEmpty(s.locationRaw)) fail(`${label}: missing locationRaw`);
  if (s.domain) {
    if (domains.has(s.domain)) fail(`duplicate website domain ${s.domain}: ${domains.get(s.domain)} and ${label}`);
    domains.set(s.domain, label);
  }
  if (s.bio && s.bio.length > 2000) warn(`${label}: unusually long content`);
}

const founderIds = new Set();
const foundersByStartup = new Map();
for (const f of founders) {
  const label = f.name || f.id || '(unnamed founder)';
  if (!isNonEmpty(f.id)) fail(`founder without id: ${label}`);
  if (founderIds.has(f.id)) fail(`duplicate founder id: ${f.id}`);
  founderIds.add(f.id);
  if (!startupIds.has(f.startupId)) fail(`${label}: references unknown startup ${f.startupId}`);
  if (!isNonEmpty(f.name)) fail(`founder without name: ${f.id}`);
  if (!isNonEmpty(f.role)) fail(`${label}: missing role`);
  if (!isNonEmpty(f.firstName)) fail(`${label}: missing firstName`);
  if (f.linkedinUrl !== null && !/^https:\/\/([a-z0-9-]+\.)?linkedin\.com\//i.test(f.linkedinUrl)) fail(`${label}: invalid linkedinUrl ${f.linkedinUrl}`);
  if (f.bio !== null && typeof f.bio !== 'string') fail(`${label}: bio must be string or null`);
  if (!isHttpUrl(f.source?.url)) fail(`${label}: invalid source url`);
  if (f.isActive !== true) fail(`${label}: inactive founder included`);
  if (!foundersByStartup.has(f.startupId)) foundersByStartup.set(f.startupId, []);
  foundersByStartup.get(f.startupId).push(f);
}

for (const s of startups) {
  const list = foundersByStartup.get(s.id) || [];
  if (list.length === 0) fail(`${s.name}: has no founders`);
}

// No email addresses are stored in the seed dataset at this stage.
const emailLike = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
for (const item of [...startups, ...founders]) {
  if (emailLike.test(JSON.stringify(item))) fail(`${item.name}: contains an email-like string in seed data`);
}

const bySource = {};
for (const s of startups) bySource[s.source.name] = (bySource[s.source.name] || 0) + 1;
console.log(`Validated ${startups.length} startups and ${founders.length} founders.`);
console.log('By source:', JSON.stringify(bySource));
console.log('Founders with bio:', founders.filter((f) => f.bio).length, '| with LinkedIn:', founders.filter((f) => f.linkedinUrl).length);
console.log('Startups with city:', startups.filter((s) => s.city).length, '| hiring:', startups.filter((s) => s.isHiring).length);
const sectorCounts = {};
for (const s of startups) for (const sec of s.sectors) sectorCounts[sec] = (sectorCounts[sec] || 0) + 1;
console.log('Sectors:', JSON.stringify(sectorCounts));

if (warnings.length) {
  console.warn(`\nWarnings (${warnings.length}):`);
  for (const w of warnings.slice(0, 20)) console.warn('  -', w);
}
if (errors.length) {
  console.error(`\nValidation FAILED (${errors.length}):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log('Dataset validation passed.');
