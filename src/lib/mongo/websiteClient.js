import { MongoClient } from 'mongodb';
import { MONGO_CLIENT_OPTIONS, MONGO_FAST_FAIL } from './client';

// Same fail-fast options and failed-connect handling as client.js (only with MONGO_FAST_FAIL=1): the website
// cluster is separate, and a slow website database must never hold up billing.
let cachedClientPromise = globalThis._websiteMongoClientPromise;

export async function getWebsiteDb() {
  if (!cachedClientPromise) {
    const uri = process.env.WEBSITE_MONGODB_URI;
    if (!uri) {
      throw new Error('[Lucira POS] WEBSITE_MONGODB_URI is not set. Add it to .env.local.');
    }
    const client = new MongoClient(uri, MONGO_CLIENT_OPTIONS);
    const attempt = client.connect();
    cachedClientPromise = attempt;
    globalThis._websiteMongoClientPromise = attempt;
    if (MONGO_FAST_FAIL) attempt.catch(() => {
      if (cachedClientPromise === attempt) cachedClientPromise = null;
      if (globalThis._websiteMongoClientPromise === attempt) globalThis._websiteMongoClientPromise = null;
      client.close().catch(() => {});
    });
  }
  const client = await cachedClientPromise;
  return client.db();
}
