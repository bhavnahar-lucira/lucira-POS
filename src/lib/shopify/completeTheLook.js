// SERVER-ONLY. "Complete the look" picks for a product: the complementary products the website team chose for it in
// Shopify (Search & Discovery app, metafield shopify--discovery--product_recommendation.complementary_products) —
// usually an earring, a bracelet and a necklace / pendant to go with a ring. Shopify variant SKUs are OrnaVerse item
// codes on this tenant, so each pick comes back as the item code staff can open in the POS.
import { shopifyGraphQL, shopifyConfigured } from './adminCustomer';

const CACHE_TTL_MS = 60 * 60 * 1000;
const MISS_TTL_MS = 15 * 60 * 1000;
const cache = new Map();

const QUERY = `
  query CompleteTheLook($q: String!) {
    productVariants(first: 5, query: $q) {
      nodes {
        sku
        product {
          complementary: metafield(namespace: "shopify--discovery--product_recommendation", key: "complementary_products") {
            references(first: 12) {
              nodes { ... on Product { title productType status variants(first: 100) { nodes { sku } } } }
            }
          }
        }
      }
    }
  }
`;

// LJ-R00001-14WGLGD-12 → { design: 'LJ-R00001', finish: '14WGLGD', karat: '14' }
function parseCode(code) {
  const parts = String(code ?? '').toUpperCase().split('-');
  return { design: parts.slice(0, 2).join('-'), finish: parts[2] ?? '', karat: /^\d+/.exec(parts[2] ?? '')?.[0] ?? '' };
}

/** The pick's variant closest to the product being viewed: same metal finish, else same karat, else its first. */
function closestSku(variants, current) {
  const skus = variants.map((v) => v.sku?.trim()).filter(Boolean);
  if (!skus.length) return null;
  return skus.find((s) => current.finish && parseCode(s).finish === current.finish)
    ?? skus.find((s) => current.karat && parseCode(s).karat === current.karat)
    ?? skus[0];
}

async function fetchPicks(code) {
  const current = parseCode(code);
  // The exact variant first; failing that, any variant of the same design (the POS item may be a size Shopify lacks).
  for (const q of [`sku:"${code.replace(/"/g, '')}"`, `sku:${current.design.replace(/[^A-Z0-9-]/g, '')}*`]) {
    const data = await shopifyGraphQL(QUERY, { q });
    const variants = data?.data?.productVariants?.nodes ?? [];
    const match = q.startsWith('sku:"')
      ? variants.find((v) => String(v.sku ?? '').toUpperCase() === code.toUpperCase())
      : variants.find((v) => parseCode(v.sku).design === current.design);
    if (!match) continue;
    const refs = match.product?.complementary?.references?.nodes ?? [];
    const seen = new Set();
    return refs.map((p) => {
      const skus = [...new Set((p.variants?.nodes ?? []).map((v) => v.sku?.trim().toUpperCase()).filter(Boolean))];
      const code = closestSku(p.variants?.nodes ?? [], current);
      return { code, design: code ? parseCode(code).design : null, skus, title: p.title ?? null, productType: p.productType || null };
    }).filter((p) => p.code && !seen.has(p.code.toUpperCase()) && seen.add(p.code.toUpperCase()));
  }
  return [];
}

/**
 * @param {string} code — the OrnaVerse item code being viewed
 * @returns {Promise<{ code: string, design: string, skus: string[], title: string|null, productType: string|null }[]>}
 *   `code` is the variant closest to the viewed item's finish, `skus` every variant of the pick; [] when Shopify has none
 */
export async function getCompleteTheLook(code) {
  const key = String(code ?? '').trim().toUpperCase();
  if (!key || !shopifyConfigured()) return [];
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await fetchPicks(key);
  cache.set(key, { value, expires: Date.now() + (value.length ? CACHE_TTL_MS : MISS_TTL_MS) });
  return value;
}
