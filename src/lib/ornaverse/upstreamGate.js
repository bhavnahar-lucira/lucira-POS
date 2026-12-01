// SERVER-ONLY. Caps how many OrnaVerse calls the proxy (api/[...path]) runs at once, with three lanes served in
// this order: "save" (every write), "critical" (billing reads, checkout/cart, stock reads, logins), "normal"
// (dashboards, lists, catalogue browsing, reports). Normal may use at most NORMAL_MAX slots, so CRITICAL_RESERVE
// slots are always free for billing. A request that can't get a slot within its lane's wait limit is turned away
// with a quick "busy" reply instead of queueing up while OrnaVerse is struggling.
// Budget alongside the other server-wide limits: background syncs 3, Lucira points 4, catalogue build 3.
const TOTAL_SLOTS = 10;
const CRITICAL_RESERVE = 3;
const NORMAL_MAX = TOTAL_SLOTS - CRITICAL_RESERVE;
// A save turned away here never reached OrnaVerse, so the operator can safely retry; a save that waits long and is
// then sent can land after the browser has given up, which is how duplicate bills happen.
const MAX_WAIT_MS = { save: 10_000, critical: 30_000, normal: 15_000 };
const LANE_ORDER = ['save', 'critical'];

const state = (globalThis.__ornaverseUpstreamGate ??= { active: 0, activeNormal: 0, save: [], critical: [], normal: [] });
state.save ??= [];

export class UpstreamBusyError extends Error {
  constructor() {
    super('upstream_busy');
    this.name = 'UpstreamBusyError';
  }
}

export class ClientGoneError extends Error {
  constructor() {
    super('client_gone');
    this.name = 'ClientGoneError';
  }
}

function start(entry) {
  state.active += 1;
  if (entry.lane === 'normal') state.activeNormal += 1;
  clearTimeout(entry.timer);
  entry.detach?.();
  entry.resolve();
}

function pump() {
  while (state.active < TOTAL_SLOTS) {
    const lane = LANE_ORDER.find((l) => state[l].length);
    if (lane) {
      start(state[lane].shift());
    } else if (state.normal.length && state.activeNormal < NORMAL_MAX) {
      start(state.normal.shift());
    } else {
      break;
    }
  }
}

function acquire(lane, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ClientGoneError());
    const queue = state[lane];
    const entry = { lane, resolve };
    const drop = (err) => {
      const i = queue.indexOf(entry);
      if (i === -1) return;
      queue.splice(i, 1);
      clearTimeout(entry.timer);
      entry.detach?.();
      reject(err);
    };
    entry.timer = setTimeout(() => drop(new UpstreamBusyError()), MAX_WAIT_MS[lane]);
    if (signal) {
      const onAbort = () => drop(new ClientGoneError());
      signal.addEventListener('abort', onAbort, { once: true });
      entry.detach = () => signal.removeEventListener('abort', onAbort);
    }
    queue.push(entry);
    pump();
  });
}

function release(lane) {
  state.active -= 1;
  if (lane === 'normal') state.activeNormal -= 1;
  pump();
}

/**
 * Runs task once a slot in `lane` ('save' | 'critical' | 'normal') is free. Rejects with UpstreamBusyError if none
 * frees up in time, or ClientGoneError if `signal` aborts (the browser gave up) while still waiting — so a request
 * the browser abandoned is never sent to OrnaVerse afterwards.
 */
export async function withUpstreamSlot(lane, task, signal) {
  await acquire(lane, signal);
  try {
    return await task();
  } finally {
    release(lane);
  }
}

const SAVE_PATH = /\/(create|update|post|cancel|delete|register|save|temporaryupload|switchcompany|login|logout|authorizeandpost|approve|reject|submitforapproval|resubmit|returntoorigin|localabsorption|additemimage|removeitemimage|transfer|recall|createvariants|createtempvoucher)$/i;
const CRITICAL_PAGES = ['/checkout', '/cart', '/login', '/store-selection'];
// Stock reads decide In Stock vs Made to Order on every page; turning them away showed real stock as MTO.
const STOCK_READ_PATHS = new Set([
  'services/inventory/productcatalog/getstockbystores',
  'services/inventory/productcatalog/getstockbystoresbatch',
  'services/inventory/stockjournal/list',
]);
// Calls that price or settle a bill on pages other than checkout/cart (returns, exchanges, buybacks, URD, repairs,
// schemes, vouchers, discounts). Catalogue card pricing (Helpers/SetSalesItems off checkout) stays normal on purpose.
const BILLING_READ_PATHS = new Set([
  'services/helpers/setreturnitems',
  'services/helpers/setbuybackitems',
  'services/helpers/setexchangeitems',
  'services/helpers/seturditems',
  'services/helpers/updateitemrates',
  'services/pos/repairitemsfromstock/setsalesitems',
  'services/pos/order/applyadditionaldiscount',
  'services/pos/invoice/applyadditionaldiscount',
  'services/pos/invoicereceipt/validatevoucher',
  'services/helper/applypromotions',
  'services/helper/reversepromotion',
  'services/crm/loyaltycheckout/preview',
  'services/crm/giftvouchertransactions/checkutilization',
  'services/crm/giftvouchertransactions/checkredeem',
  'services/helper/getschemematuritybenefit',
  'services/helper/getschemeforclosebenefit',
  'services/helper/getschemecancellation',
]);

/** 'save' for every write, 'critical' for billing/stock reads, logins and checkout/cart pages, else 'normal'. */
export function laneFor(path, page) {
  const p = path.toLowerCase();
  if (SAVE_PATH.test(path) || p.startsWith('account/')) return 'save';
  if (STOCK_READ_PATHS.has(p) || BILLING_READ_PATHS.has(p)) return 'critical';
  if (CRITICAL_PAGES.some((c) => page === c || page.startsWith(`${c}/`))) return 'critical';
  return 'normal';
}
