// Gemstones in a CAD estimate. The workflow's estimate form has no gemstone fields, so for a gemstone-only piece
// the CAD team or JC types the stone into the Diamond fields (MAL-26-0010: "Diamond weight 0.5", "Diamond price
// ₹17,000" for a 0.50 ct natural emerald). These helpers work out when the "diamond" figures are really a gemstone,
// and read gemstone fields if the workflow sends them later.

const GEM_NAMES = [
  'emerald', 'ruby', 'sapphire', 'garnet', 'amethyst', 'topaz', 'tanzanite', 'tourmaline', 'peridot', 'citrine',
  'aquamarine', 'opal', 'pearl', 'onyx', 'turquoise', 'coral', 'moonstone', 'spinel', 'morganite', 'jade', 'lapis',
  'alexandrite', 'zircon', 'evil eye',
];
const GEM_RE = new RegExp(`\\b(${GEM_NAMES.map((n) => n.replace(' ', '\\s*')).join('|')})s?\\b`, 'i');
const GENERIC_GEM_RE = /\b(gem\s*stones?|colou?r(?:ed)?\s*stones?|precious\s*stones?|semi[\s-]*precious)\b/i;
const DIAMOND_RE = /\b(diamonds?|daimonds?|dmd|lgd|solitaire|lab\s*grown|moissanite)\b/i;

/** "Emerald cut", "emerald-shaped" name a diamond shape, not the stone. */
const withoutShapeWords = (text) => String(text ?? '').replace(/\bemerald[\s-]*(cut|shape[d]?)\b/gi, ' ');

/**
 * The gemstone the request names when it names no diamond: "Emerald", "Ruby", "Gemstone"; else null.
 * Used to decide whether the estimate's Diamond figures belong in the Gemstone panel.
 */
export function gemstoneOnlyName(...texts) {
  const text = withoutShapeWords(texts.filter(Boolean).join(' '));
  if (!text.trim() || DIAMOND_RE.test(text)) return null;
  const named = text.match(GEM_RE)?.[1];
  if (named) return named.replace(/\s+/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return GENERIC_GEM_RE.test(text) ? 'Gemstone' : null;
}

const GEM_FIELD_RE = /gem|colou?r(?:ed)?[\s_]*stone/i;

/**
 * Gemstone figures the workflow sends, should its estimate gain gemstone fields ("Gemstone weight (ct)",
 * "Gemstone pieces", "Gemstone price") or the item's specs gain gemstone_* keys. Returns null when there are none.
 */
export function gemstoneFields(estimate, specs = {}) {
  const pick = (kind) => {
    const change = (estimate?.changes ?? []).find((c) => GEM_FIELD_RE.test(c.field ?? '') && kind.test(c.field ?? ''));
    if (change && change.to != null && change.to !== '') return change.to;
    const key = Object.keys(specs ?? {}).find((k) => GEM_FIELD_RE.test(k) && kind.test(k));
    const v = key ? specs[key] : null;
    return v != null && v !== '' ? v : null;
  };
  const found = {
    weight: pick(/weight|\bct\b|carat/i),
    pieces: pick(/pieces|pcs|count/i),
    price: pick(/price|amount|value/i),
    name: pick(/name|type/i),
  };
  return Object.values(found).some((v) => v != null) ? found : null;
}
