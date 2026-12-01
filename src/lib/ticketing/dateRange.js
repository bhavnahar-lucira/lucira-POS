const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Mongo filter on created_at for ?from=YYYY-MM-DD&to=YYYY-MM-DD, as whole IST days. Null when neither is set; throws on a bad date. */
export function createdAtFilter(searchParams) {
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (!from && !to) return null;
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) throw new Error('Dates must be YYYY-MM-DD.');
  const range = {};
  if (from) range.$gte = new Date(`${from}T00:00:00.000+05:30`);
  if (to) range.$lte = new Date(`${to}T23:59:59.999+05:30`);
  if (Object.values(range).some((d) => Number.isNaN(d.getTime()))) throw new Error('Invalid date.');
  return range;
}

export const rangeQuery = ({ from, to } = {}) => {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return params.toString();
};
