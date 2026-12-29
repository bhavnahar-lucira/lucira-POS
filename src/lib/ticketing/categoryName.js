// Category names the POS shows (and saves on tickets) differently from the OrnaVerse type master.
// OrnaVerse keeps its own spelling; only the ticketing labels change.
// Keys are lower-case with straight apostrophes.
const TICKET_CATEGORY_RENAMES = {
  "men's earrings": "Men's Earring",
};

/** The POS ticketing label for an OrnaVerse category (type) name; other names are returned unchanged. */
export function ticketCategoryName(name) {
  if (typeof name !== 'string') return name;
  const trimmed = name.trim();
  return TICKET_CATEGORY_RENAMES[trimmed.replace(/[\u2018\u2019]/g, "'").toLowerCase()] ?? trimmed;
}
