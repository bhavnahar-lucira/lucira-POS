// Runs once when the Next.js server starts. Node-only setup is imported inside the runtime check so the Edge
// build never sees it (see lib/crashGuard.js).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./lib/crashGuard');
}
