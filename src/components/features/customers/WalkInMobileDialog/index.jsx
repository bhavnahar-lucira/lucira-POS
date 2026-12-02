'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getCustomer } from '@/services/customerService';
import { indianMobileFromQuery } from '@/lib/phoneFormat';

/**
 * Store logins see masked mobiles, so a customer picked from name search can't be recorded as a walk-in until
 * staff type the full number. The number must belong to that same customer before the walk-in is recorded.
 * @param {{ customer: { customerId, customerName, customerMobile }|null, onConfirmed: (mobile: string) => Promise<void>, onClose: () => void }} props
 */
export default function WalkInMobileDialog({ customer, onConfirmed, onClose }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const close = () => { setValue(''); setError(null); onClose(); };

  const submit = async (e) => {
    e.preventDefault();
    const mobile = indianMobileFromQuery(value);
    if (!mobile) { setError('Enter a valid 10-digit mobile number'); return; }
    setBusy(true);
    setError(null);
    try {
      const response = await getCustomer(mobile);
      const owners = (response?.data?.Entities ?? []).map((c) => String(c.party_id));
      if (!owners.includes(String(customer.customerId))) {
        setError(`This number isn't on ${customer.customerName || 'this customer'}'s profile`);
        return;
      }
      await onConfirmed(mobile);
      close();
    } catch (err) {
      setError(err?.serverMessage ?? 'Could not check the number — try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!customer} onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Record walk-in</DialogTitle>
            <DialogDescription>
              {customer?.customerName || 'This customer'} is attached. Enter their mobile number
              {customer?.customerMobile ? ` (${customer.customerMobile})` : ''} to record the walk-in.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="walkin_mobile">Mobile number</Label>
            <Input
              id="walkin_mobile"
              type="tel"
              inputMode="numeric"
              autoFocus
              value={value}
              onChange={(e) => { setValue(e.target.value); setError(null); }}
              className="h-11"
              disabled={busy}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>Attach only</Button>
            <Button type="submit" disabled={busy || !value.trim()} className="gap-2">
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              Record walk-in
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
