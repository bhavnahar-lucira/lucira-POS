export const CALL_OUTCOMES = [
  { value: 'interested', label: 'Interested' },
  { value: 'callback', label: 'Call back later' },
  { value: 'visit', label: 'Store visit scheduled' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'not_reachable', label: 'Not reachable' },
  { value: 'wrong_number', label: 'Wrong number' },
];

export const CALL_OUTCOME_LABELS = Object.fromEntries(CALL_OUTCOMES.map((o) => [o.value, o.label]));

export const RECENTLY_CALLED_DAYS = 7;

export const CALL_FILTER_OPTIONS = [
  { value: 'all', label: 'All buyers' },
  { value: 'not_called', label: `Not called (last ${RECENTLY_CALLED_DAYS} days)` },
  { value: 'called', label: `Called (last ${RECENTLY_CALLED_DAYS} days)` },
  { value: 'follow_up', label: 'Follow-up due' },
];
