// SERVER-ONLY. One way to log a call, used by the Buyers page and the FreJun Calls page alike: the POS log, the
// JC (an OrnaVerse employee of the store), and the same note, JC tag, customer id and name written onto the FreJun call.
import { insertBuyerCall, setBuyerCallFrejunSync, listLoggedFrejunCallIds } from '@/lib/mongo/buyerCalls';
import { listAgentTags } from '@/lib/mongo/frejunAgentTags';
import { normalizeMobileKey } from '@/lib/mongo/normalizeMobile';
import { updateFrejunCallLog } from '@/lib/frejun/frejunClient';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
import { splitAgentTag } from '@/lib/frejun/agentInfo';
import { composeFrejunNote, isSameJc, listStoreEmployees } from './buyerCallServer';

const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const fail = (error, status = 400) => ({ error, status });

export function toLogView(l) {
  return {
    id: String(l._id),
    customerId: l.customerId ?? null,
    outcome: l.outcome,
    notes: l.notes,
    jcName: l.jcName,
    jcEmployeeId: l.jcEmployeeId ?? null,
    jcMatchesBuyer: l.jcMatchesBuyer,
    buyerJc: l.buyerJc,
    frejunCallId: l.frejunCallId,
    callStartTime: l.callStartTime ?? null,
    callStatus: l.callStatus ?? null,
    frejunSynced: l.frejunSync?.ok ?? null,
    followUpAt: l.followUpAt,
    visitAt: l.visitAt,
    doneAt: l.doneAt,
    createdAt: l.createdAt,
    createdBy: l.createdBy,
  };
}

/**
 * @param {{ session, ovStore, frejunStore, companyId: number, customerId: number|null,
 *   person: { customerName, mobile, buyerJc, buyerJcId }, call: object|null, input: object }} args
 * @returns {Promise<{ log, frejunError } | { error: string, status: number }>}
 */
export async function logCall({ session, ovStore, frejunStore, companyId, customerId, person, call, input }) {
  const outcome = input.outcome;
  const notes = String(input.notes ?? '').trim().slice(0, 1000);
  const followUpAt = parseDate(input.followUpAt);
  const visitAt = parseDate(input.visitAt);
  if (!CALL_OUTCOME_LABELS[outcome]) return fail('Pick how the call went');
  if (followUpAt === undefined || visitAt === undefined) return fail('Invalid date');
  if (outcome === 'callback' && !followUpAt) return fail('Pick when to call back');
  if (outcome === 'visit' && !visitAt) return fail('Pick the store visit date and time');

  if (call && (await listLoggedFrejunCallIds([call.call_id])).size) return fail('This call is already logged', 409);

  const jcEmployeeId = Number(input.jcEmployeeId);
  if (!Number.isInteger(jcEmployeeId)) return fail('Pick the JC who made the call');
  const employee = (await listStoreEmployees(session, companyId)).find((e) => e.employee_id === jcEmployeeId);
  if (!employee) return fail('That JC is not part of this store');

  const storeTags = frejunStore ? await listAgentTags([frejunStore.key]) : [];
  const tagMatches = storeTags.filter((t) => isSameJc(t.agentName, employee.employee_name));
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const tag = tagMatches.length === 1
    ? tagMatches[0]
    : tagMatches.find((t) => norm(t.agentName) === norm(employee.employee_name)) ?? null;
  const jc = { employeeId: jcEmployeeId, name: employee.employee_name, tag: tag?.name ?? null, tagId: tag?.tagId ?? null };

  const log = await insertBuyerCall({
    environment: session.env,
    companyId,
    storeName: ovStore.mailing_name ?? null,
    frejunStoreKey: frejunStore?.key ?? null,
    customerId: customerId ?? null,
    customerName: person.customerName ?? null,
    mobileKey: normalizeMobileKey(person.mobile),
    buyerJc: person.buyerJc ?? null,
    buyerJcId: person.buyerJcId ?? null,
    jcEmployeeId: jc.employeeId,
    jcName: jc.name,
    jcTag: jc.tag,
    jcTagId: jc.tagId,
    jcMatchesBuyer: person.buyerJcId != null ? person.buyerJcId === jc.employeeId : null,
    frejunCallId: call?.call_id ?? null,
    callStartTime: call?.call_start_time ? new Date(call.call_start_time) : null,
    callStatus: call?.status ?? null,
    outcome,
    notes,
    followUpAt,
    visitAt,
    createdBy: session.username,
  });

  let frejunSync = null;
  if (call) {
    try {
      const tagIds = (call.tags ?? []).map((t) => t.id).filter((id) => id != null);
      const otherJcTagIds = new Set((call.tags ?? [])
        .filter((t) => t.id != null && t.id !== jc.tagId && splitAgentTag(t.name)
          && !isSameJc(splitAgentTag(t.name).agentName, jc.name))
        .map((t) => t.id));
      const nextTagIds = tagIds.filter((id) => !otherJcTagIds.has(id));
      if (jc.tagId != null && !nextTagIds.includes(jc.tagId)) nextTagIds.push(jc.tagId);
      const tagsChanged = nextTagIds.length !== tagIds.length || nextTagIds.some((id) => !tagIds.includes(id));
      await updateFrejunCallLog({
        callId: call.call_id,
        notes: composeFrejunNote({
          existing: call.recruiter_notes, outcome, jcName: jc.name, notes, followUpAt, visitAt, loggedBy: session.username,
        }),
        candidateId: customerId ?? undefined,
        name: !call.candidate_name?.trim() && person.customerName ? person.customerName : undefined,
        tagIds: tagsChanged ? nextTagIds : undefined,
      });
      frejunSync = { ok: true, at: new Date() };
    } catch (err) {
      console.error('[logCall] FreJun update failed', err.message);
      frejunSync = { ok: false, at: new Date(), error: err.message };
    }
    await setBuyerCallFrejunSync(log._id, frejunSync);
  }

  return {
    log: toLogView({ ...log, frejunSync }),
    frejunError: frejunSync && !frejunSync.ok ? 'Saved in POS, but the note could not be written to FreJun' : null,
  };
}
