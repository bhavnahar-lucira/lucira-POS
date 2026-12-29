// "Complete the look" — pieces from OTHER categories that go with the product being viewed (earrings, a bracelet and a
// pendant for a ring). First choice: the picks the website team set for it in Shopify. When Shopify has none: other
// categories from the same OrnaVerse collection (e.g. Nakshatra earrings and pendants for a Nakshatra ring).
// Each pick is a design that comes in several versions (karat, colour, size); the one shown is the version in stock at
// this store, else in stock at another store, else the closest to the viewed product's finish.
import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';
import { toStoreCatalogRows, getStockByStoresBatch } from '@/services/catalogService';

const MAX_ITEMS = 12;
const COLLECTION_POOL = 400;
const STOCK_CHUNK = 100;

// LJ-R00001-14WGLGD-12 → design 'LJ-R00001', finish '14WGLGD', karat '14'
const upper = (code) => String(code ?? '').toUpperCase();
const designOf = (code) => upper(code).split('-').slice(0, 2).join('-');
const finishOf = (code) => upper(code).split('-')[2] ?? '';
const karatOf = (code) => /^\d+/.exec(finishOf(code))?.[0] ?? '';

async function shopifyPicks(code, signal) {
  const res = await fetch(`/api/shopify/complete-the-look?code=${encodeURIComponent(code)}`, { signal });
  if (!res.ok) return [];
  return (await res.json().catch(() => ({})))?.picks ?? [];
}

/** Every OrnaVerse version of each Shopify pick (its design's items that are variants of that Shopify product). */
async function shopifyGroups(picks, signal) {
  return Promise.all(picks.map(async (pick) => {
    const res = await axiosInstance.post(API.ITEMS.LIST, { item_search: pick.design || pick.code, Take: 100 }, { signal }).catch(() => null);
    const skus = new Set((pick.skus?.length ? pick.skus : [pick.code]).map(upper));
    return (res?.data?.Entities ?? []).filter((e) => skus.has(upper(e.item_code)));
  }));
}

/** Other categories in the product's OrnaVerse collection, grouped by design, categories taken in turn. */
async function collectionGroups(product, signal) {
  const res = await axiosInstance.post(API.ITEMS.LIST, { collection_ids: [product.collection_id], Take: COLLECTION_POOL }, { signal });
  const byDesign = new Map();
  for (const e of res?.data?.Entities ?? []) {
    if (e.collection_id !== product.collection_id || e.type_id === product.type_id || e.item_id === product.item_id) continue;
    const design = designOf(e.item_code);
    byDesign.set(design, [...(byDesign.get(design) ?? []), e]);
  }
  const lanes = new Map();
  for (const group of byDesign.values()) lanes.set(group[0].type_id, [...(lanes.get(group[0].type_id) ?? []), group]);
  const picked = [];
  const laneList = [...lanes.values()];
  for (let i = 0; picked.length < MAX_ITEMS && laneList.some((l) => l.length > i); i += 1) {
    for (const lane of laneList) if (lane[i] && picked.length < MAX_ITEMS) picked.push(lane[i]);
  }
  return picked;
}

async function piecesByItem(itemIds, storeId, signal) {
  const here = new Map();
  const anywhere = new Map();
  const chunks = [];
  for (let i = 0; i < itemIds.length; i += STOCK_CHUNK) chunks.push(itemIds.slice(i, i + STOCK_CHUNK));
  const results = await Promise.all(chunks.map((ids) => getStockByStoresBatch(ids, signal).catch(() => null)));
  for (const row of results.flatMap((r) => r?.Entities ?? [])) {
    const pieces = Number(row.pieces) || 0;
    if (pieces <= 0) continue;
    anywhere.set(row.item_id, (anywhere.get(row.item_id) ?? 0) + pieces);
    if (row.company_id === storeId) here.set(row.item_id, (here.get(row.item_id) ?? 0) + pieces);
  }
  return { here, anywhere };
}

/** One version per group: in stock here › in stock elsewhere › same finish › same karat › has a photo. */
function chooseVersions(groups, viewedCode, stock) {
  const finish = finishOf(viewedCode);
  const karat = karatOf(viewedCode);
  const score = (e) => [
    stock.here.has(e.item_id) ? 1 : 0,
    stock.anywhere.has(e.item_id) ? 1 : 0,
    finish && finishOf(e.item_code) === finish ? 1 : 0,
    karat && karatOf(e.item_code) === karat ? 1 : 0,
    e.image ? 1 : 0,
  ];
  const better = (a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i += 1) if (sa[i] !== sb[i]) return sa[i] > sb[i];
    return false;
  };
  return groups.filter((g) => g.length).map((g) => g.reduce((best, e) => (better(e, best) ? e : best)));
}

/**
 * @param {{ item_id: number, item_code: string, type_id?: number, collection_id?: number, collection_name?: string }} product
 * @param {number} storeId
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ items: object[], source: 'shopify'|'collection'|null, collectionName: string|null }>}
 *   items are catalog cards (see toStoreCatalogRows): in stock here first, then in stock elsewhere, then the rest
 */
export async function getCompleteTheLook(product, storeId, signal) {
  let source = null;
  let groups = [];
  const picks = await shopifyPicks(product.item_code, signal).catch(() => []);
  if (picks.length) {
    groups = (await shopifyGroups(picks.slice(0, MAX_ITEMS), signal))
      .map((g) => g.filter((e) => e.item_id !== product.item_id))
      .filter((g) => g.length);
    if (groups.length) source = 'shopify';
  }
  const hasCollection = Number(product.collection_id) > 0 && product.collection_name && product.collection_name !== 'NA';
  if (!groups.length && hasCollection) {
    groups = await collectionGroups(product, signal);
    if (groups.length) source = 'collection';
  }
  if (!groups.length) return { items: [], source: null, collectionName: null };

  const stock = await piecesByItem([...new Set(groups.flat().map((e) => e.item_id))], storeId, signal);
  const chosen = chooseVersions(groups, product.item_code, stock);
  const items = await toStoreCatalogRows(chosen, storeId, signal);
  const rank = (item) => (stock.here.has(item.item_id) ? 2 : stock.anywhere.has(item.item_id) ? 1 : 0);
  const ordered = items.map((item, i) => ({ item, i }))
    .sort((a, b) => rank(b.item) - rank(a.item) || a.i - b.i)
    .map(({ item }) => item);
  return { items: ordered, source, collectionName: source === 'collection' ? product.collection_name : null };
}
