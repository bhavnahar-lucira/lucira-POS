'use client';

import { NotebookPen } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';

// OrnaVerse keeps special instructions and the expected delivery date per line
// (POS.OrderItemsRow / POS.InvoiceItemsRow special_instructions and
// delivery_date — the "Special Instruction" and "Delivery Date" columns on its
// own order screen). The POS takes one value per document and useCreateOrder /
// useCreateInvoice copy it onto every line. Not shown for a Reserve; the
// delivery date only for an Order (MTO).
export const SPECIAL_INSTRUCTIONS_MAX_LENGTH = 500;

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date as YYYY-MM-DD (what <input type="date"> uses). */
export function isoDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * @param {{
 *   value: string,
 *   onChange: (value: string) => void,
 *   showDeliveryDate?: boolean,
 *   deliveryDate?: string,          // YYYY-MM-DD
 *   onDeliveryDateChange?: (value: string) => void,
 *   isDeliveryDateDefault?: boolean,
 *   disabled?: boolean,
 * }} props
 */
export default function SpecialInstructionsSection({
  value, onChange,
  showDeliveryDate = false, deliveryDate = '', onDeliveryDateChange, isDeliveryDateDefault = true,
  disabled = false,
}) {
  const minDate = isoDay(new Date());

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5">
        <NotebookPen size={16} className="text-accent shrink-0" aria-hidden="true" />
        {showDeliveryDate ? 'Delivery & Instructions' : 'Special Instructions'}
      </h2>

      {showDeliveryDate && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="expected-delivery-date" className="text-xs font-medium text-foreground">
            Expected Delivery Date
          </label>
          <Input
            id="expected-delivery-date"
            type="date"
            className="h-10"
            min={minDate}
            value={deliveryDate}
            disabled={disabled}
            onChange={(e) => onDeliveryDateChange?.(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {isDeliveryDateDefault
              ? 'OrnaVerse’s default for this order. Change it if the customer was promised a different date.'
              : 'Saved on every item of this order in OrnaVerse.'}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="special-instructions" className="text-xs font-medium text-foreground">
          Special Instructions <span className="text-muted-foreground font-normal">(optional)</span>
        </label>
        <Textarea
          id="special-instructions"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={SPECIAL_INSTRUCTIONS_MAX_LENGTH}
          disabled={disabled}
          rows={3}
          placeholder="E.g. engrave initials inside the band, customer wants a matte finish"
          className="resize-none"
        />
        <p className="flex justify-between gap-2 text-xs text-muted-foreground">
          <span>Saved on every item of this {showDeliveryDate ? 'order' : 'invoice'} in OrnaVerse.</span>
          <span className="shrink-0 tabular-nums">{value.length}/{SPECIAL_INSTRUCTIONS_MAX_LENGTH}</span>
        </p>
      </div>
    </section>
  );
}
