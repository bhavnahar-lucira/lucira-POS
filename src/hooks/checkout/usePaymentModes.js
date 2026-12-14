import { useQuery } from '@tanstack/react-query';
import { getPaymentModes, getPaymentModesForRefund } from '@/services/settingsService';
import { QUERY_KEYS } from '@/constants/queryKeys';
import APP_CONFIG from '@/constants/appConfig';

function normalizeMode(entity) {
  return {
    modeId:       entity.mode_id,
    modeCode:     entity.mode_code   ?? null,
    modeName:     entity.mode_name && entity.mode_name !== 'NA' ? entity.mode_name : 'Unknown',
    onlyForPos:   entity.only_for_pos  ?? false,
    allowSelection:entity.allow_selection ?? true,
    isPosMachine: entity.is_pos_machine  ?? false,  // bank POS terminal
    isDisabled:   entity.is_disabled     ?? false,
    modeSubType:  entity.mode_sub_type ?? null,
    modeType:     entity.mode_type ?? null,
    ledgerId:     entity.ledger_id ?? null,
    raw:          entity,
  };
}

const normKey = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ALLOW = new Set(APP_CONFIG.PAYMENT_MODES.ALLOWLIST.map(normKey));
const DENY = new Set(APP_CONFIG.PAYMENT_MODES.DENYLIST.map(normKey));
const listedIn = (set, mode) => set.has(normKey(mode.modeCode)) || set.has(normKey(mode.raw?.mode_name ?? mode.modeName));

function isPosPaymentMode(mode) {
  if (mode.isDisabled) return false;
  if (listedIn(DENY, mode)) return false;
  // Explicitly allowed modes show even when OrnaVerse marks them as a settlement-type mode (sub type 2).
  if (listedIn(ALLOW, mode)) return true;
  if (mode.modeSubType === 2 && mode.modeType !== APP_CONFIG.PAYMENT_MODES.LOYALTY_MODE_TYPE) return false;
  return mode.onlyForPos === true;
}

export function usePaymentModes() {
  const query = useQuery({
    queryKey: QUERY_KEYS.SETTINGS.PAYMENT_MODES(),
    queryFn:  async () => {
      const data     = await getPaymentModes();
      const entities = data?.Entities ?? [];
      return entities.map(normalizeMode).filter(isPosPaymentMode);
    },
    // Live on every visit (gcTime 0); the short staleTime only stops a second component re-fetching it.
    staleTime: 10 * 1000,

    gcTime: 0,
  });

  return {
    paymentModes: query.data ?? [],
    isLoading:    query.isLoading,
    isError:      query.isError,
    refetch:      query.refetch,
  };
}

// The refund screen's own list, as OrnaVerse's Refund dialog uses (BANKTRANSFER, NEFT, Cash, UPI…).
export function usePaymentModesForRefund() {
  const query = useQuery({
    queryKey: [...QUERY_KEYS.SETTINGS.PAYMENT_MODES(), 'refund'],
    queryFn:  async () => {
      const data = await getPaymentModesForRefund();
      return (data?.Entities ?? []).map(normalizeMode).filter((m) => !m.isDisabled);
    },
    staleTime: 0,
    gcTime: 0,
  });

  return {
    paymentModes: query.data ?? [],
    isLoading:    query.isLoading,
    isError:      query.isError,
    refetch:      query.refetch,
  };
}
