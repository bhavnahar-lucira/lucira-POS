import { RECENTLY_CALLED_DAYS } from '@/constants/buyerCalls';

export { formatCallDuration } from '@/lib/frejun/agentInfo';

export function callStatusLabel(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'answered' || s === 'completed') return 'Answered';
  if (/not[-_ ]?(answer|available)|no[-_ ]?answer|unavailable/.test(s)) return 'Not answered';
  if (s.includes('busy')) return 'Busy';
  if (!s) return 'Unknown';
  return s.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function timeAgo(iso) {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days !== 1 ? 's' : ''} ago`;
}

export function formatCallTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

/** When the buyer was last reached out to: the newer of their last FreJun call and their last POS call log. */
export function lastContactAt(status) {
  const a = status?.lastCall?.startTime ? new Date(status.lastCall.startTime).getTime() : 0;
  const b = status?.lastLog?.createdAt ? new Date(status.lastLog.createdAt).getTime() : 0;
  return Math.max(a, b) || null;
}

export function isRecentlyCalled(status) {
  const at = lastContactAt(status);
  return at != null && Date.now() - at < RECENTLY_CALLED_DAYS * 86400000;
}

export function isFollowUpDue(status) {
  const f = status?.openFollowUp;
  if (!f?.followUpAt) return false;
  return new Date(f.followUpAt).getTime() <= Date.now();
}

/** Value for <input type="datetime-local"> from a Date, in the browser's own time zone. */
export function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const nameTokens = (name) => String(name || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);

/** OrnaVerse sales person vs FreJun tag name: same person when one name's words all appear in the other's. */
export function isSameJc(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.every((t) => long.includes(t))) return true;
  const ja = ta.join('');
  const jb = tb.join('');
  return Math.min(ja.length, jb.length) >= 8 && editDistanceAtMostOne(ja, jb);
}

function editDistanceAtMostOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
