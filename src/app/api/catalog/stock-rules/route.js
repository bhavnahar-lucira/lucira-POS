import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getStockLocationRules } from '@/lib/catalog/stockLocationRules';

export const dynamic = 'force-dynamic';

// GET → { version } — which Catalogue Stock rules (set in lucira-pos-admin) this server applies now: 'off', or a
// version string that changes whenever the ticked locations or stores change. Browsers compare it with the one
// they saw last and drop their saved catalogue when it differs (components/shared/CatalogStockRulesWatcher).
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  const rules = await getStockLocationRules();
  return Response.json({ version: rules?.version ?? 'off' }, { headers: { 'Cache-Control': 'no-store' } });
}
