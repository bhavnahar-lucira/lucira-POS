// SERVER-ONLY (Node.js runtime), loaded once from instrumentation.js. A promise rejection nobody handled (a
// background sync, a cache refresh) would otherwise stop the whole Node process by default and take every
// store offline; it is logged instead. Thrown exceptions keep Node's default behaviour, since the process
// state after one is not safe.
if (!globalThis.__posCrashGuard) {
  globalThis.__posCrashGuard = true;
  // Counted for the admin's System Health page (lib/health/posHealth.js): how many since this server started.
  const counters = (globalThis.__posHealthCounters ??= { unhandled: 0, lastUnhandledAt: null, lastUnhandled: null });
  process.on('unhandledRejection', (reason) => {
    console.error('[crash-guard] unhandled promise rejection', reason);
    counters.unhandled += 1;
    counters.lastUnhandledAt = new Date().toISOString();
    counters.lastUnhandled = String(reason?.message ?? reason).replace(/https?:\/\/\S+/g, '[url]').slice(0, 160);
  });
}
