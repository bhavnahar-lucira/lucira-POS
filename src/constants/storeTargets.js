// Store targets: set monthly per store in lucira-pos-admin (its Targets page), shown on the POS dashboard.
// The metric keys are stored in the admin-owned `storeTargets` collection — keep them in step with
// lucira-pos-admin's src/lib/targets.js.

export const TARGET_METRICS = [
  { key: 'salesRevenue',      label: 'Sales revenue',        unit: 'inr' },
  { key: 'walkIns',           label: 'Customer walk-ins',    unit: 'count' },
  { key: 'schemeEnrollments', label: 'Scheme enrolments',    unit: 'count' },
  { key: 'schemeValue',       label: 'Scheme monthly value', unit: 'inr' },
];

export const TARGET_METRIC_KEYS = TARGET_METRICS.map((m) => m.key);

const IST_OFFSET_MS = 330 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');

/**
 * The current month in India (IST), whatever the server or browser clock's zone.
 * from/to are the instants the IST month starts and ends; firstDay/lastDay are YYYY-MM-DD.
 */
export function istMonth(now = Date.now()) {
  const d = new Date(now + IST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    month: `${y}-${pad(m)}`,
    day: d.getUTCDate(),
    daysInMonth,
    from: new Date(Date.UTC(y, m - 1, 1) - IST_OFFSET_MS),
    to: new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS),
    firstDay: `${y}-${pad(m)}-01`,
    lastDay: `${y}-${pad(m)}-${pad(daysInMonth)}`,
  };
}
