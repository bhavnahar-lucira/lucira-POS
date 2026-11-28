// SERVER-ONLY (Node.js runtime), loaded once from instrumentation.js. A promise rejection nobody handled (a
// background sync, a cache refresh) would otherwise stop the whole Node process by default and take every
// store offline; it is logged instead. Thrown exceptions keep Node's default behaviour, since the process
// state after one is not safe.
if (!globalThis.__posCrashGuard) {
  globalThis.__posCrashGuard = true;
  process.on('unhandledRejection', (reason) => {
    console.error('[crash-guard] unhandled promise rejection', reason);
  });
}
