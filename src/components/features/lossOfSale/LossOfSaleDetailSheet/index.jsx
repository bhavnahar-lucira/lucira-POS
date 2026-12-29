'use client';

import BottomSheet from '@/components/shared/BottomSheet';
import PhoneLink from '@/components/shared/PhoneLink';
import { answerText } from '@/lib/lossOfSale/questions';

const formatWhen = (date) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(new Date(date));

function Field({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground wrap-break-word whitespace-pre-line">{value || '—'}</dd>
    </div>
  );
}

export default function LossOfSaleDetailSheet({ record, onClose }) {
  return (
    <BottomSheet isOpen={!!record} onClose={onClose} title="Loss of sale" maxWidth="max-w-lg">
      {record && (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Date" value={formatWhen(record.submitted_at)} />
            <Field label="Store" value={[record.store?.name, record.store?.code].filter(Boolean).join(' · ')} />
            <Field label="Customer" value={record.customer?.name} />
            <Field label="Mobile" value={record.customer?.mobile ? <PhoneLink phone={record.customer.mobile} /> : null} />
            <Field label="Jewelry Consultant" value={record.jc?.name} />
            <Field label="Recorded" value={`${record.source === 'end_visit' ? 'At end of visit' : 'New record'} · ${record.submitted_by ?? ''}`} />
          </dl>
          <dl className="flex flex-col gap-3 border-t border-border pt-4">
            {(record.answers ?? []).map((a) => <Field key={a.id} label={a.question} value={answerText(a)} />)}
          </dl>
        </div>
      )}
    </BottomSheet>
  );
}
