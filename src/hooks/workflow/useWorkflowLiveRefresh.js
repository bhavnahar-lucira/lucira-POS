import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchWorkflowVersion } from '@/services/workflowOrderService';

// How often to ask "did anything change in the workflow panel?" — a tiny request; the full lists reload
// only when the answer changes, so stage moves show within ~10 s instead of the old 60 s refresh.
const CHECK_MS = 10 * 1000;
let lastSeen = null;

/** Mounted by every workflow view; they share one check (same query key). */
export function useWorkflowLiveRefresh(enabled = true) {
  const queryClient = useQueryClient();
  const { data: version } = useQuery({
    queryKey: ['workflow-orders', 'version'],
    queryFn: fetchWorkflowVersion,
    enabled,
    refetchInterval: CHECK_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  useEffect(() => {
    if (!version) return;
    if (lastSeen !== null && lastSeen !== version) {
      queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] === 'workflow-orders' && q.queryKey[1] !== 'version',
      });
    }
    lastSeen = version;
  }, [version, queryClient]);
}
