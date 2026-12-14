import { MongoClient } from 'mongodb';

// The uri check/connect is deliberately deferred to getDb() rather than run
// at module scope — Next.js's build step evaluates every route module to
// collect its metadata (even for dynamic routes that never actually run
// during build), so throwing here at import time fails the BUILD itself
// the moment any new route imports this file, regardless of whether
// MONGODB_URI is correctly set for runtime (confirmed live on Vercel:
// "Failed to collect page data for /api/buyers/[customerId]").
//
// Fail fast instead of piling up: with the driver's 30 s defaults, every
// request waits half a minute when Atlas can't be reached, so requests stack
// up behind each other and the whole POS stalls. 8 s to find a server and
// 10 s to open a connection is ample for a healthy cluster. No per-query
// limit here: background syncs and reports legitimately run longer.
//
// OFF unless MONGO_FAST_FAIL=1 is set in the server's environment: without it the
// client is created exactly as before (driver defaults, failed connect cached).
export const MONGO_FAST_FAIL = process.env.MONGO_FAST_FAIL === '1';
export const MONGO_CLIENT_OPTIONS = MONGO_FAST_FAIL
  ? { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 10000 }
  : undefined;

let cachedClientPromise = globalThis._mongoClientPromise;

export async function getDb() {
  if (!cachedClientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error('[Lucira POS] MONGODB_URI is not set. Add it to .env.local.');
    }
    const client = new MongoClient(uri, MONGO_CLIENT_OPTIONS);
    const attempt = client.connect();
    cachedClientPromise = attempt;
    globalThis._mongoClientPromise = attempt;
    // A failed first connect (an Atlas blip at startup) must not be cached for
    // the life of the process — every later request would fail until a restart.
    // Forget it so the next request connects again.
    if (MONGO_FAST_FAIL) attempt.catch(() => {
      if (cachedClientPromise === attempt) cachedClientPromise = null;
      if (globalThis._mongoClientPromise === attempt) globalThis._mongoClientPromise = null;
      client.close().catch(() => {});
    });
  }
  const client = await cachedClientPromise;
  return client.db();
}
