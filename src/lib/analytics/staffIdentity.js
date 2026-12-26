// src/lib/analytics/staffIdentity.js
//
// A barcode scan made with NO customer attached still goes to WebEngage, always, filed under the POS login's own
// WebEngage profile (agent_<login>) — the profiles the POS's staff login events already created.

/** The WebEngage profile of a POS login, as the POS's staff login events created it: "agent_pune". */
export function staffWebEngageId(username) {
  const login = String(username ?? '').trim().toLowerCase().replace(/\s+/g, '');
  return /^[a-z0-9._@-]{1,60}$/.test(login) ? `agent_${login}` : null;
}
