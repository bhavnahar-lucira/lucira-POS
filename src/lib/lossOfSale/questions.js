// Loss of sale questionnaire — shared by the form (browser) and the API (server).
//
// The questions are ONE set for every store, edited in lucira-pos-admin (Loss of Sale → Questions) and stored in
// lossOfSaleSettings { _id: 'questions', questions, version }. Until the admin saves a set, DEFAULT_QUESTIONS is
// used. lucira-pos-admin keeps its own copy of the defaults and of the rules below (lib/lossOfSaleQuestions.js) —
// keep both in step.
//
// A question: { id, text, type, required, options, allowOther, hidden }
//   type     'single' (pick one) | 'multiple' (pick any) | 'short' (one line) | 'long' (paragraph) | 'number'
//   options  the choices, for single/multiple
//   allowOther  adds an "Other" choice with a text box
//   hidden   kept for old records, not asked any more
//
// Store, date, customer name and mobile, and the Jewelry Consultant are never questions: the POS fills them in.

export const OTHER = 'Other';
export const TYPES = ['single', 'multiple', 'short', 'long', 'number'];
export const CHOICE_TYPES = ['single', 'multiple'];
export const OTHER_TEXT_MAX = 200;
export const TEXT_MAX = { short: 200, long: 2000 };

export const DEFAULT_QUESTIONS = [
  {
    id: 'product',
    text: 'Product Name',
    type: 'single',
    required: true,
    allowOther: true,
    options: [
      'Ring', 'Earring', 'Gold Bracelet', 'Chain/ Heavy Chain', 'Pendant', 'Necklace', 'Gold Mangalsutra', 'Nose Pin',
      'Coin', 'Tanmaniya', 'Anklet', 'Mangtika', 'Gold Necklace', 'Silver Ring', 'Silver Earring', 'Bangles',
      'Plain Gold Necklace', 'Mens Gold Kada',
    ],
  },
  {
    id: 'budget',
    text: 'Customers Budget',
    type: 'single',
    required: true,
    allowOther: true,
    options: ['Below ₹10,000', '₹10,000 - ₹30000', '₹30,000–₹50,000', '50,000–₹100,000', 'Above ₹1,00,000'],
  },
  {
    id: 'reason',
    text: 'Reason',
    type: 'single',
    required: true,
    allowOther: true,
    options: [
      'Not in store stock', 'Customized Order', 'Need time', 'Casual Walk-in', 'Budget issue',
      'Looking for Natural Diamond', 'Curious about Labgrown Diamond', 'Awaiting Gold Price Reduction',
      'Design Not Preferred',
    ],
  },
  {
    id: 'plan_9_1',
    text: 'Was the 9+1 Plan pitched to the customer?',
    type: 'single',
    required: true,
    allowOther: false,
    options: ['Yes – Explained the benefits', 'No – Not pitched', 'Customer already enrolled', 'Customer not interested'],
  },
  {
    id: 'google_review',
    text: 'Was Google Review requested from the customer?',
    type: 'single',
    required: true,
    allowOther: false,
    options: ['Yes – Review requested', 'No – Review not requested', 'Customer agreed to give review', 'Customer declined'],
  },
  {
    id: 'description',
    text: 'Description',
    type: 'long',
    required: false,
    allowOther: false,
    options: [],
  },
].map((q) => ({ hidden: false, ...q }));

/** The questions staff are asked now (hidden ones left out), in order. */
export const askedQuestions = (questions) => questions.filter((q) => !q.hidden);

/** The choices shown for a question, "Other" last when allowed. */
export const choicesOf = (q) => (q.allowOther ? [...q.options, OTHER] : q.options);

const blank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);

/** Whether a question has a usable answer ("Other" needs its text too). */
export function isAnswered(q, value, otherText) {
  if (blank(value)) return false;
  const picked = Array.isArray(value) ? value : [value];
  if (CHOICE_TYPES.includes(q.type) && picked.includes(OTHER) && blank(otherText)) return false;
  return true;
}

/**
 * Checks one submission against the questions and returns the record's answers, or { error }.
 * answers: { [id]: string | string[] | number }, otherText: { [id]: string }.
 * Result: [{ id, question, type, value, otherText }] — value is the option text (or OTHER), a list of them, the
 * typed text, or a number; questions left blank (optional ones) are saved with value null.
 */
export function checkAnswers(questions, answers = {}, otherText = {}) {
  const out = [];
  for (const q of askedQuestions(questions)) {
    let value = answers[q.id];
    let other = null;
    if (blank(value)) {
      if (q.required) return { error: `Please answer "${q.text}".` };
      out.push({ id: q.id, question: q.text, type: q.type, value: null, otherText: null });
      continue;
    }
    const choices = choicesOf(q);
    if (q.type === 'single') {
      if (typeof value !== 'string' || !choices.includes(value)) return { error: `Pick one of the choices for "${q.text}".` };
    } else if (q.type === 'multiple') {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !choices.includes(v))) {
        return { error: `Pick from the choices for "${q.text}".` };
      }
      value = choices.filter((c) => value.includes(c)); // option order, no repeats
    } else if (q.type === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n) || Math.abs(n) > 1e12) return { error: `Enter a number for "${q.text}".` };
      value = n;
    } else {
      if (typeof value !== 'string') return { error: `Invalid answer for "${q.text}".` };
      value = value.trim().slice(0, TEXT_MAX[q.type] ?? TEXT_MAX.short);
    }
    if (CHOICE_TYPES.includes(q.type) && (Array.isArray(value) ? value : [value]).includes(OTHER)) {
      other = typeof otherText[q.id] === 'string' ? otherText[q.id].trim().slice(0, OTHER_TEXT_MAX) : '';
      if (!other) return { error: `Please type the "Other" answer for "${q.text}".` };
    }
    out.push({ id: q.id, question: q.text, type: q.type, value, otherText: other });
  }
  return { answers: out };
}

/** One saved answer as text: "Ring", "Other: Toe ring", "Ring, Chain", "12000". */
export function answerText(answer) {
  if (!answer || answer.value == null || answer.value === '') return '';
  const parts = Array.isArray(answer.value) ? answer.value : [answer.value];
  return parts.map((v) => (v === OTHER && answer.otherText ? `${OTHER}: ${answer.otherText}` : String(v))).join(', ');
}
