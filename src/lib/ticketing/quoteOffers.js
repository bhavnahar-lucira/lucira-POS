// Offer percentages for a quote, read from the store's free-text offer on a ticket, e.g.
// "30% off Diamond value & UPTO 100% OFF MAKING CHARGES", "DIAMOND VALUE 25% OFF \n MAKING 50% OFF",
// "25% ON DIAMOND AND 50% ON MC", "PLAIN GOLD MAKING DISCOUNT GIVEN - 25%".
//
// Each percentage belongs to the category named right after it ("25% on diamond"), or else the one named last
// before it ("making charges 50%"). So in "PLAIN GOLD MAKING DISCOUNT - 25%" the 25% is the making's, not the
// gold's, and "30% GOLD COIN OFFER" is not a discount on the metal.

const CATEGORY_WORDS = {
  diamond: /\b(?:diamonds?|daimonds?|dmd)\b/gi,
  metal: /\b(?:gold(?!\s*coin)|metal)\b/gi,
  gemstone: /\b(?:gem\s*stones?|gems?|stones?)\b/gi,
  making: /\b(?:making|labou?r|mc)\b/gi,
};

const PERCENT = /(\d+(?:\.\d+)?)\s*%/g;
// A clause ends at a comma, at "." that is not a decimal point, or at a slash.
const CLAUSE_END = /,|\.(?!\d)|\//;

/** Every category word in a piece of text with its position: [{ category, index }], in order. */
function categoriesIn(text) {
  const found = [];
  for (const [category, pattern] of Object.entries(CATEGORY_WORDS)) {
    for (const m of text.matchAll(pattern)) found.push({ category, index: m.index });
  }
  return found.sort((a, b) => a.index - b.index);
}

/** { diamond, metal, gemstone, making }: the offer % for each as text ('' when the offer doesn't name it). */
export function offersFrom(text) {
  const out = { diamond: '', metal: '', gemstone: '', making: '' };
  for (const line of String(text ?? '').split(/[\n;]+/)) {
    const marks = [...line.matchAll(PERCENT)];
    marks.forEach((m, i) => {
      const end = m.index + m[0].length;
      const nextStart = marks[i + 1]?.index ?? line.length;
      const prevEnd = i > 0 ? marks[i - 1].index + marks[i - 1][0].length : 0;

      let after = line.slice(end, nextStart);
      const afterBreak = after.search(CLAUSE_END);
      if (afterBreak >= 0) after = after.slice(0, afterBreak);

      let before = line.slice(prevEnd, m.index);
      const parts = before.split(CLAUSE_END);
      before = parts[parts.length - 1];

      const category = categoriesIn(after)[0]?.category ?? categoriesIn(before).at(-1)?.category;
      if (category && out[category] === '') out[category] = m[1];
    });
  }
  return out;
}
