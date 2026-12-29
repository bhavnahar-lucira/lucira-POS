// Design details a store can add to a ticket product after the metal: reference design no., gender, diamonds
// (several rows of shape / weight / pieces / colour / clarity) and gemstones (several rows of gemstone / shape /
// weight / pieces / colour / clarity).
// One diamond or gemstone row can be ticked "Make Center Stone" (is_centre_stone: true). All optional. Saved in the product's specs next to category, karat, metal… so the workflow
// panel receives them with the request.
import { ticketCategoryName } from './categoryName';

export const GENDER_OPTIONS = ['Women', 'Men', 'Unisex', 'Kids'];

export const EMPTY_DIAMOND_ROW = { shape: '', weight: '', pieces: '', color: '', clarity: '', is_centre_stone: false };
export const EMPTY_GEMSTONE_ROW = { type: '', shape: '', weight: '', pieces: '', color: '', clarity: '', is_centre_stone: false };
export const STONE_ROW_KEYS = ['diamond_details', 'gemstone_details'];

export const EMPTY_DESIGN_SPECS = {
  reference_design_no: '',
  gender: '',
  diamond_details: [],
  gemstone_details: [],
};

export const DESIGN_SPEC_KEYS = Object.keys(EMPTY_DESIGN_SPECS);

export const DESIGN_SPEC_LABELS = [
  ['reference_design_no', 'Reference design no.'],
  ['gender', 'Gender'],
  ['diamond_details', 'Diamonds'],
  ['gemstone_details', 'Gemstones'],
];

/** The text parts of each stone row list, in display order (the centre-stone tick is handled on its own). */
const ROW_FIELDS = {
  diamond_details: ['shape', 'weight', 'pieces', 'color', 'clarity'],
  gemstone_details: ['type', 'shape', 'weight', 'pieces', 'color', 'clarity'],
};

const isBlank = (v) => v == null || String(v).trim() === '';

// Diamond and gemstone values left blank are saved (and sent to the workflow) as "NA". The POS screens
// treat "NA" as empty: it is not shown, not put back in the form, and not logged as a change from an older empty value.
export const NOT_AVAILABLE = 'NA';
export const isNA = (v) => isBlank(v) || String(v).trim().toUpperCase() === NOT_AVAILABLE;
const orNull = (v) => (isNA(v) ? null : v);

/**
 * A spec value with "NA" read as empty: stone rows keep their text parts (NA → null) plus `is_centre_stone: true`
 * only when ticked; rows with nothing in them are dropped and an empty list is null.
 */
export function withoutNA(key, value) {
  const fields = ROW_FIELDS[key];
  if (!fields) return value;
  const rows = (Array.isArray(value) ? value : [])
    .map((row) => ({
      ...Object.fromEntries(fields.map((f) => [f, orNull(row?.[f])])),
      ...(row?.is_centre_stone === true && { is_centre_stone: true }),
    }))
    .filter((row) => row.is_centre_stone || fields.some((f) => row[f] != null));
  return rows.length ? rows : null;
}

/** The request fields an edit changes, as { key: { from, to } }; "NA" and empty count as the same. */
export function specChanges(requested, specs) {
  // A category saved under its old OrnaVerse spelling ("Men's Earrings") is the same category as its POS label.
  const comparable = (key, v) => withoutNA(key, key === 'category' ? ticketCategoryName(v ?? null) : v ?? null) ?? null;
  const same = (key, a, b) => JSON.stringify(comparable(key, a)) === JSON.stringify(comparable(key, b));
  return Object.fromEntries(Object.entries(specs)
    .filter(([key, value]) => !same(key, requested[key], value))
    .map(([key, value]) => [key, { from: requested[key] ?? null, to: value }]));
}

/** "Round · 0.3 ct · 12 pcs · EF · VS1" (diamond) or "Emerald · Oval · 0.5 ct · 1 pc · Green · Center stone" (gemstone). */
export const stoneRowText = (row) => [
  orNull(row?.type), orNull(row?.shape), !isNA(row?.weight) && `${row.weight} ct`,
  !isNA(row?.pieces) && `${row.pieces} ${Number(row.pieces) === 1 ? 'pc' : 'pcs'}`, orNull(row?.color), orNull(row?.clarity),
  row?.is_centre_stone === true && 'Center stone',
].filter((v) => !isBlank(v) && v !== false).join(' · ');
export const diamondRowText = stoneRowText;

/** A design spec value as display text, or null when it is empty. */
export function designSpecText(key, rawValue) {
  const value = withoutNA(key, rawValue);
  if (ROW_FIELDS[key]) {
    const rows = (Array.isArray(value) ? value : []).map(stoneRowText).filter(Boolean);
    return rows.length ? rows.join('\n') : null;
  }
  if (Array.isArray(value)) return value.filter((v) => !isBlank(v)).join(', ') || null;
  return isBlank(value) ? null : String(value);
}

const formRows = (key, rows) => (Array.isArray(rows) ? rows : []).map((row) => ({
  ...Object.fromEntries(ROW_FIELDS[key].map((f) => [f, row?.[f] == null ? '' : String(row[f])])),
  is_centre_stone: row?.is_centre_stone === true,
}));

/** The form's stone rows for a saved ticket (numbers back to input text, "NA" back to blank). */
export function designSpecsForForm(rawSpecs = {}) {
  const specs = Object.fromEntries(Object.entries(rawSpecs ?? {}).map(([key, value]) => [key, withoutNA(key, value)]));
  return {
    ...Object.fromEntries(DESIGN_SPEC_KEYS.map((key) => [key, specs[key] ?? EMPTY_DESIGN_SPECS[key]])),
    diamond_details: formRows('diamond_details', specs.diamond_details),
    gemstone_details: formRows('gemstone_details', specs.gemstone_details),
  };
}

const rowHasValue = (row) => Object.entries(row).some(([k, x]) => (k === 'is_centre_stone' ? x === true : !isBlank(x)));

/** True when a form value holds something (text, or a stone row with text or the centre-stone tick). */
export const hasValue = (value) => (Array.isArray(value)
  ? value.some((v) => (v && typeof v === 'object' ? rowHasValue(v) : !isBlank(v)))
  : !isBlank(value));

/** The same stone rows with only `rowIndex` of `key` ticked as the centre stone (null: untick everything). */
export function withCentreStone(specs, key, rowIndex) {
  return Object.fromEntries(STONE_ROW_KEYS.map((k) => [k, (specs[k] ?? []).map((row, i) => ({
    ...row, is_centre_stone: k === key && i === rowIndex,
  }))]));
}
