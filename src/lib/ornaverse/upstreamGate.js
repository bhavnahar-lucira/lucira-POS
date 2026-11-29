// SERVER-ONLY. Caps how many OrnaVerse calls the proxy (api/[...path]) runs at once, with two lanes:
// "critical" (billing, checkout, logins, every save) may use every slot and is served first; "normal"
// (dashboards, lists, catalogue browsing, reports) may use at most NORMAL_MAX, so CRITICAL_RESERVE slots are
// always free for billing. A request that can't get a slot within its lane's wait limit is turned away with
// a quick "busy" reply instead of queueing up while OrnaVerse is struggling.
// Budget alongside the other server-wide limits: background syncs 3, Lucira points 4, catalogue build 3.
const TOTAL_SLOTS = 10;
const CRITICAL_RESERVE = 3;
const NORMAL_MAX = TOTAL_SLOTS - CRITICAL_RESERVE;
const MAX_WAIT_MS = { critical: 30_000, normal: 15_000 };

const state = (globalThis.__ornaverseUpstreamGate ??= { active: 0, activeNormal: 0, critical: [], normal: [] });

export class UpstreamBusyError extends Error {
  constructor() {
    super('upstream_busy');
    this.name = 'UpstreamBusyError';
  }
}

function start(entry) {
  state.active += 1;
  if (entry.lane === 'normal') state.activeNormal += 1;
  clearTimeout(entry.timer);
  entry.resolve();
}

function pump() {
  while (state.active < TOTAL_SLOTS) {
    if (state.critical.length) {
      start(state.critical.shift());
    } else if (state.normal.length && state.activeNormal < NORMAL_MAX) {
      start(state.normal.shift());
    } else {
      break;
    }
  }
}

function acquire(lane) {
  return new Promise((resolve, reject) => {
    const queue = state[lane];
    const entry = { lane, resolve };
    entry.timer = setTimeout(() => {
      const i = queue.indexOf(entry);
      if (i !== -1) queue.splice(i, 1);
      reject(new UpstreamBusyError());
    }, MAX_WAIT_MS[lane]);
    queue.push(entry);
    pump();
  });
}

function release(lane) {
  state.active -= 1;
  if (lane === 'normal') state.activeNormal -= 1;
  pump();
}

/** Runs task once a slot in `lane` ('critical' | 'normal') is free; rejects with UpstreamBusyError if none frees up in time. */
export async function withUpstreamSlot(lane, task) {
  await acquire(lane);
  try {
    return await task();
  } finally {
    release(lane);
  }
}

const SAVE_PATH = /\/(create|update|post|cancel|delete|register|save|temporaryupload|switchcompany|login|logout)$/i;
const CRITICAL_PAGES = ['/checkout', '/cart', '/login', '/store-selection'];
// Stock reads decide In Stock vs Made to Order on every page; turning them away showed real stock as MTO.
const STOCK_READ_PATHS = new Set([
  'services/inventory/productcatalog/getstockbystores',
  'services/inventory/productcatalog/getstockbystoresbatch',
  'services/inventory/stockjournal/list',
]);

/** 'critical' for saves, logins, stock reads and anything the checkout/cart pages ask for; 'normal' for everything else. */
export function laneFor(path, page) {
  if (SAVE_PATH.test(path) || path.toLowerCase().startsWith('account/')) return 'critical';
  if (STOCK_READ_PATHS.has(path.toLowerCase())) return 'critical';
  if (CRITICAL_PAGES.some((p) => page === p || page.startsWith(`${p}/`))) return 'critical';
  return 'normal';
}
