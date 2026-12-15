// Where an order is WITHIN its current workflow stage, from the workflow panel's own fields (website DB
// `order_workflows`). Vendor Ops follows the panel's production timeline exactly (Order Placed → Casting →
// … → Dispatch, vendorOps.currentStageIndex / currentStageName / stages); other stages use their status field.
// Pure: used by the server (API shape) only.

const PRODUCTION_STAGES = [
  'Order Placed', 'Casting', 'Filing / Polishing', 'Setting', 'Final Polish',
  'Rhodium / QC', 'HUID', 'Certificate', 'Dispatch',
];

const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const title = (v) => clean(v).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const isDone = (s) => s?.status === 'completed' || s?.answered === 'yes';

function parse(obj) {
  if (typeof obj !== 'string') return obj ?? {};
  try { return JSON.parse(obj); } catch { return {}; }
}

function vendorOpsSubStage(d) {
  const v = parse(d.vendorOps);
  const vendor = clean(v.vendorName) || clean(d.assignedVendor) || clean(d.poFulfillment?.vendor);
  const stages = Array.isArray(v.stages) ? v.stages : [];
  const rawIdx = Number(v.currentStageIndex);
  const idx = Number.isFinite(rawIdx) && rawIdx >= 0 ? rawIdx : 0;
  const delay = Number(v.totalDelayDays) || stages.reduce((sum, s) => sum + (Number(s.delayDays) || 0), 0);
  const first = stages.find((s) => s.id === 'order_placed') ?? stages[0];
  const confirmed = isDone(first) || idx > 0;
  const allDone = idx >= PRODUCTION_STAGES.length || (stages.length > 0 && stages.every(isDone));

  let label;
  let step = null;
  if (!vendor && !confirmed && v.currentStageIndex == null) label = 'Awaiting vendor';
  else if (!confirmed) label = 'Waiting for vendor confirmation';
  else if (allDone) label = 'Production completed';
  else {
    label = clean(v.currentStageName) || PRODUCTION_STAGES[idx] || 'In production';
    step = { index: idx + 1, total: PRODUCTION_STAGES.length };
  }
  return {
    label,
    step,
    detail: [vendor, delay > 0 ? `${delay}d delay` : null].filter(Boolean).join(' · ') || null,
    delayed: delay > 0,
  };
}

/** @returns {{ label: string, detail: string|null, step: {index,total}|null, delayed: boolean }|null} */
export function workflowSubStage(d) {
  if (!d) return null;
  const step = String(d.currentStep || '').toLowerCase();
  const status = String(d.status || '').toLowerCase();
  if (['cancelled', 'rejected', 'archived'].includes(status) || step === 'cancelled' || step === 'archived') return null;
  const make = (label, detail = null) => (label ? { label, detail: detail || null, step: null, delayed: false } : null);

  switch (step) {
    case 'sales_review': {
      const s = d.salesReview ?? {};
      if (clean(s.errorReason)) return make('Needs attention', clean(s.errorReason));
      return make(s.customerContacted ? 'Customer contacted' : 'Awaiting review', clean(s.assignedAgent));
    }
    case 'cad_team': {
      const c = d.cadTeam ?? {};
      // isCadAvailable: whether a CAD file already exists in the library; false means one is being designed.
      return make(c.isCadAvailable ? 'CAD ready' : 'CAD being designed', clean(c.comment));
    }
    case 'yogi_action':
      return make('Awaiting approval');
    case 'po_fulfillment': {
      const p = d.poFulfillment ?? {};
      const po = clean(p.poNumber);
      return make(po ? `PO ${po}` : 'Awaiting PO', clean(p.fulfillmentType) || clean(p.allocatedWarehouse));
    }
    case 'vendor_ops':
    case 'vendor_assignment':
      return vendorOpsSubStage(d);
    case 'inward_qc': {
      const q = d.inwardQc ?? {};
      if (clean(q.rejectionReason)) return make('QC failed', clean(q.rejectionReason));
      return make(clean(q.qcStatus) && q.qcStatus !== 'pending' ? `QC ${title(q.qcStatus).toLowerCase()}` : 'Awaiting QC', clean(q.inspectedBy));
    }
    case 'certificate_team': {
      const c = d.certificateTeam ?? {};
      const cert = clean(c.certificateNumber);
      return make(cert ? 'Certificate received' : 'Awaiting certificate', cert ? `No. ${cert}` : null);
    }
    case 'invoicing_huid': {
      const h = d.invoicingHuid ?? {};
      const huid = clean(h.huid) || clean(d.certificateTeam?.huid);
      if (h.invoiceVerified) return make('Invoice verified', huid ? `HUID ${huid}` : null);
      return make(huid ? 'HUID done, invoice pending' : 'Awaiting HUID', huid ? `HUID ${huid}` : null);
    }
    case 'purchase_invoice':
      return make('Awaiting verification');
    case 'packaging': {
      const p = d.packaging ?? {};
      return make('Packing', clean(p.boxType) || null);
    }
    case 'shipping': {
      const s = d.shipping ?? {};
      return make(title(s.shippingStatus) || 'Awaiting dispatch', clean(s.courierPartner) || clean(s.trackingNumber));
    }
    default:
      return null;
  }
}

/** The fields workflowSubStage reads (for narrow Mongo projections). */
export const SUB_STAGE_PROJECTION = {
  currentStep: 1, status: 1, assignedVendor: 1,
  salesReview: 1, cadTeam: 1, poFulfillment: 1, vendorOps: 1, inwardQc: 1,
  certificateTeam: 1, invoicingHuid: 1, packaging: 1, shipping: 1,
};
