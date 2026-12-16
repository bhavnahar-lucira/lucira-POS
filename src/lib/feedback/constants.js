// Store feedback on the POS itself: what needs changing, in which module, why, and the store's suggested solution.
// Shared by the form, the list and the API so labels and allowed values never drift apart.

export const FEEDBACK_MODULES = [
  'Dashboard', 'Catalog', 'Cart & Checkout', 'Orders', 'Invoices', 'Transactions (returns, credit notes, exchange, buyback)',
  'Repair', 'Transfers', 'Ticketing', 'Ticketing quote / PDF', 'Order Status','Schemes', 'Walk-ins', 'Buyers',
  'Non-Buyers', 'HQ Follow-ups', 'Voice of Lucira', 'Frejun Calls', 'Reports', 'CRM Deals', 'Customer profile',
  'Login / store selection', 'Printing / receipts', 'Other',
];

export const FEEDBACK_TYPES = {
  bug: 'Something is wrong (bug)',
  data: 'Wrong or missing data',
  change: 'Change in an existing screen',
  feature: 'New feature / new screen',
  speed: 'Slow or not loading',
};

export const FEEDBACK_PRIORITIES = {
  urgent: 'Urgent: blocking sales today',
  high: 'High: affects customers',
  medium: 'Medium: workaround exists',
  low: 'Low: nice to have',
};

export const FEEDBACK_STATUSES = {
  open: 'Open',
  in_progress: 'In progress',
  done: 'Done',
  not_planned: 'Not planned',
};

export const FEEDBACK_SCREENSHOT_TYPES = ['image/jpeg', 'image/png'];
export const FEEDBACK_MAX_SCREENSHOTS = 5;
