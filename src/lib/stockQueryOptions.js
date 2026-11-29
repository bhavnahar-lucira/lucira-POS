// Shared options for every stock read (they decide In Stock vs Made to Order):
// a busy (503) or failed reply is retried instead of being shown as "no stock" (the global default skips
// 5xx/429), and stock refreshes when staff come back to the tab (the global default no longer does).
export const stockQueryOptions = {
  retry: (failureCount, error) => {
    const code = error?.code;
    return failureCount < 3 && (code === 0 || code === 429 || code >= 500 || code == null);
  },
  retryDelay: (attempt) => Math.min(2000 * 2 ** attempt, 8000),
  refetchOnWindowFocus: true,
};
