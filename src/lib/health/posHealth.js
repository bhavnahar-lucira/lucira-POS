// SERVER-ONLY. The POS side of lucira-pos-admin's System Health page (its lib/systemHealth.js).
//
// GET /api/health answers {status:'ok'} to anyone. Only a request signed by the admin gets the full report: this
// server's own vitals (memory, CPU load, disk, uptime, build) and whether THIS server can reach each service it
// depends on. The signing secret and the on/off switch live in Mongo (systemHealthSettings, written by the admin),
// so nothing has to be set on the AWS server. While the switch is off the full report is refused.
//
// The report carries statuses, timings and short error texts only: never tokens, customer data or settings values.

import { createHmac, timingSafeEqual } from 'crypto';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { getDb } from '@/lib/mongo/client';

const SETTINGS = 'systemHealthSettings';
const SETTINGS_TTL_MS = 30_000;
const SIGNATURE_WINDOW_MS = 2 * 60_000;
const CHECK_TIMEOUT_MS = 8_000;

let settingsCache = null; // { at, value }

async function readSettings() {
  if (settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.value;
  const doc = await (await getDb()).collection(SETTINGS).findOne({ _id: 'master' }, { projection: { enabled: 1, secret: 1 } });
  const value = { enabled: doc?.enabled === true, secret: typeof doc?.secret === 'string' ? doc.secret : null };
  settingsCache = { at: Date.now(), value };
  return value;
}

/** The admin signs `pos-health:<unix ms>` with the shared secret: header "<ms>.<hex hmac>". Same rule in its lib. */
export const signFor = (secret, ts) => createHmac('sha256', secret).update(`pos-health:${ts}`).digest('hex');

function signatureOk(header, secret) {
  const [tsText, given] = String(header ?? '').split('.');
  const ts = Number(tsText);
  if (!secret || !given || !Number.isFinite(ts) || Math.abs(Date.now() - ts) > SIGNATURE_WINDOW_MS) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(signFor(secret, ts), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 'full' | 'off' | 'denied' | 'unavailable' (Mongo unreachable, so the signature can't be checked). */
export async function accessFor(signatureHeader) {
  let settings;
  try {
    settings = await readSettings();
  } catch {
    return 'unavailable';
  }
  if (!signatureOk(signatureHeader, settings.secret)) return 'denied';
  return settings.enabled ? 'full' : 'off';
}

// ── checks ────────────────────────────────────────────────────────────────────

const cleanError = (err) =>
  String(err?.cause?.code || err?.code || err?.message || err || 'failed')
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/[A-Za-z0-9._~+/-]{32,}/g, '[hidden]')
    .slice(0, 160);

function withTimeout(promise, ms = CHECK_TIMEOUT_MS) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${ms / 1000}s`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Runs one check: { status: 'ok'|'warn'|'down'|'off', ms, detail }. `fn` returns a detail string or {status, detail}.
 * A failure is tried once more after a second, so a one-off network blip doesn't show as an outage.
 */
async function check(configured, fn) {
  if (!configured) return { status: 'off', ms: null, detail: 'Not configured on this server' };
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await new Promise((r) => setTimeout(r, 1000));
    const started = Date.now();
    try {
      const out = await withTimeout(fn());
      const ms = Date.now() - started;
      const res = typeof out === 'object' && out ? { status: out.status ?? 'ok', ms, detail: out.detail ?? null } : { status: 'ok', ms, detail: out ?? null };
      if (attempt) res.detail = `${res.detail ?? ''} (answered on the second try)`.trim();
      return res;
    } catch (err) {
      lastErr = { status: 'down', ms: Date.now() - started, detail: cleanError(err) };
    }
  }
  return lastErr;
}

/** Any HTTP answer means the service is reachable; 5xx means it answered but is unwell. Body is not read. */
async function reach(url, init) {
  const res = await fetch(url, { redirect: 'manual', cache: 'no-store', ...init });
  res.body?.cancel().catch(() => {});
  if (res.status >= 500) return { status: 'warn', detail: `Answered with error ${res.status}` };
  return `Reachable (HTTP ${res.status})`;
}

const trimSlash = (s) => String(s ?? '').trim().replace(/\/+$/, '');

function serverVitals() {
  const mem = process.memoryUsage();
  const cpus = os.cpus()?.length || 1;
  const [load1, load5, load15] = os.loadavg();
  let disk = null;
  try {
    const s = fs.statfsSync(process.cwd());
    disk = { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch { /* not available on this platform */ }
  let buildId = null;
  try {
    buildId = fs.readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim() || null;
  } catch { /* dev server: no build id */ }
  const crash = globalThis.__posHealthCounters ?? {};
  return {
    buildId,
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    processUptimeSec: Math.round(process.uptime()),
    machineUptimeSec: Math.round(os.uptime()),
    processMemory: { rssBytes: mem.rss, heapUsedBytes: mem.heapUsed, heapTotalBytes: mem.heapTotal },
    machineMemory: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
    cpu: { cores: cpus, load1, load5, load15 },
    disk,
    unhandledErrors: { count: crash.unhandled ?? 0, lastAt: crash.lastUnhandledAt ?? null, last: crash.lastUnhandled ?? null },
  };
}

async function zohoCheck() {
  const { getZohoAccessToken } = await import('@/lib/zoho/zohoCrmService');
  await getZohoAccessToken();
  const left = Math.round(((globalThis.__zohoCache?.expiresAt ?? 0) - Date.now()) / 60000);
  return left > 0 ? `Token valid · renews in about ${left} min` : 'Token valid';
}

async function postgresCheck() {
  const { pingTicketDb } = await import('@/lib/ticketing/ticketStore');
  await pingTicketDb();
  return 'Connected';
}

async function shopifyCheck() {
  const res = await fetch(`https://${process.env.SHOPIFY_STORE}/admin/api/2025-10/graphql.json`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'X-Shopify-Access-Token': process.env.SHOPIFY_ADMIN_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '{ shop { id } }' }),
  });
  const json = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) return { status: 'down', detail: `Access refused (HTTP ${res.status})` };
  if (!res.ok || !json?.data?.shop) return { status: 'warn', detail: `Unexpected answer (HTTP ${res.status})` };
  return 'Connected';
}

export async function fullReport() {
  const env = process.env;
  const ornaverse = trimSlash(env.NEXT_PUBLIC_ORNAVERSE_BASE_URL_LIVE);
  const checks = {
    mongo: check(true, async () => { await (await getDb()).command({ ping: 1 }); return 'Connected'; }),
    websiteMongo: check(!!env.WEBSITE_MONGODB_URI, async () => {
      const { getWebsiteDb } = await import('@/lib/mongo/websiteClient');
      await (await getWebsiteDb()).command({ ping: 1 });
      return 'Connected';
    }),
    postgres: check(!!env.POS_CAD_PG_HOST, postgresCheck),
    ornaverse: check(!!ornaverse, () => reach(`${ornaverse}/`)),
    zoho: check(!!(env.ZOHO_CRM_CLIENT_ID && env.ZOHO_CRM_REFRESH_TOKEN), zohoCheck),
    shopify: check(!!(env.SHOPIFY_STORE && env.SHOPIFY_ADMIN_TOKEN), shopifyCheck),
    webengage: check(!!env.WEBENGAGE_API_HOST, () => reach(trimSlash(env.WEBENGAGE_API_HOST))),
    cadPanel: check(true, () => reach('https://lucirajewelry.cloud')),
    frejun: check(!!env.FREJUN_API_KEY, () => reach(trimSlash(env.FREJUN_BASE_URL || 'https://api.frejun.com'))),
    olocker: check(!!env.OLOCKER_ACCESS_KEY, () => reach(trimSlash(env.OLOCKER_BASE_URL || 'https://apiv3.olocker.in'))),
    nector: check(!!env.NECTOR_API_KEY, () => reach('https://cachefront.nector.io')),
    oneview: check(!!env.NEXT_PUBLIC_ONEVIEW_BASE_URL, () => reach(new URL(env.NEXT_PUBLIC_ONEVIEW_BASE_URL).origin)),
  };
  const names = Object.keys(checks);
  const results = await Promise.all(Object.values(checks));
  return {
    status: 'ok',
    checkedAt: new Date().toISOString(),
    environment: env.ACTIVE_ENV ?? null,
    server: serverVitals(),
    connections: Object.fromEntries(names.map((n, i) => [n, results[i]])),
  };
}
