// A store's jewelry consultants, read the way OrnaVerse's own POS reads them. Shared by the browser
// (services/hrService) and the server (lib/buyers/buyerCallServer); no I/O here.
import APP_CONFIG from '@/constants/appConfig';

/** OrnaVerse POS's request for a store's JC list (role 9 = sales executive). */
export const storeJcListRequest = (companyId) => ({
  role_id: APP_CONFIG.JC_ROLE_ID, company_id: companyId, is_disabled: false, Sort: ['employee_name'], Take: 500,
});

/** One row per employee (a JC can be linked to a store more than once), as OrnaVerse does. */
export function uniqueJcs(rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows ?? []) {
    if (r?.employee_id == null || seen.has(r.employee_id)) continue;
    seen.add(r.employee_id);
    out.push({ employee_id: r.employee_id, employee_name: r.employee_name, employee_code: r.employee_code });
  }
  return out;
}
