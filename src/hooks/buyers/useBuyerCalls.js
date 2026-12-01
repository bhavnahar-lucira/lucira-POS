import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';

async function request(url, init) {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

/** Per-buyer call status for one store: { byCustomer, hasLine, frejunError }. */
export function useBuyerCalls(companyId) {
  const query = useQuery({
    queryKey: QUERY_KEYS.BUYERS.CALLS(companyId),
    queryFn: () => request(`/api/buyers/calls?company_id=${companyId}`),
    enabled: companyId != null,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });
  return { byCustomer: query.data?.byCustomer ?? {}, frejunError: query.data?.frejunError ?? null, isLoading: query.isLoading };
}

export function useBuyerCallHistory(companyId, customerId, { enabled = true } = {}) {
  const query = useQuery({
    queryKey: QUERY_KEYS.BUYERS.CALL_HISTORY(companyId, customerId),
    queryFn: () => request(`/api/buyers/calls/history?company_id=${companyId}&customer_id=${customerId}`),
    enabled: enabled && companyId != null && customerId != null,
    staleTime: 0,
  });
  return { data: query.data, isLoading: query.isLoading, isFetching: query.isFetching, error: query.error, refetch: query.refetch };
}

export function useBuyerFollowUps(companyId) {
  const query = useQuery({
    queryKey: QUERY_KEYS.BUYERS.FOLLOW_UPS(companyId),
    queryFn: () => request(`/api/buyers/follow-ups?company_id=${companyId}`),
    enabled: companyId != null,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });
  return query.data?.followUps ?? [];
}

const invalidateCalls = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: ['buyers', 'calls'] });
  queryClient.invalidateQueries({ queryKey: ['buyers', 'follow-ups'] });
};

export function useLogBuyerCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => request('/api/buyers/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    onSuccess: () => invalidateCalls(queryClient),
  });
}

export function useMarkFollowUpDone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ companyId, id }) => request('/api/buyers/follow-ups', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, id }),
    }),
    onSuccess: () => invalidateCalls(queryClient),
  });
}

export function useFrejunCallLog(companyId, callId, { enabled = true } = {}) {
  const query = useQuery({
    queryKey: ['frejun', 'call-log', companyId, callId],
    queryFn: () => request(`/api/frejun/calls/log?company_id=${companyId}&call_id=${encodeURIComponent(callId)}`),
    enabled: enabled && companyId != null && !!callId,
    staleTime: 0,
  });
  return { data: query.data, isLoading: query.isLoading, error: query.error };
}

export function useLogFrejunCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => request('/api/frejun/calls/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    onSuccess: () => {
      invalidateCalls(queryClient);
      queryClient.invalidateQueries({ queryKey: ['frejun'] });
    },
  });
}
