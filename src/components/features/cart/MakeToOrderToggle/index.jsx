'use client';

import { useState } from 'react';
import { Hammer, Undo2 } from 'lucide-react';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function MakeToOrderBadge() {
  return (
    <Badge className="h-auto rounded-full px-2 py-0.5 text-[11px] font-medium bg-status-made-order/10 text-status-made-order ring-1 ring-status-made-order/20">
      <Hammer aria-hidden="true" />
      Made to Order · on request
    </Badge>
  );
}

/**
 * @param {{ item: object, onChange?: (item: object, makeToOrder: boolean) => void, disabled?: boolean }} props
 */
export default function MakeToOrderToggle({ item, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);

  if (item.makeToOrder) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <MakeToOrderBadge />
        {onChange && (
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto px-0 text-accent"
            disabled={disabled}
            onClick={() => onChange(item, false)}
          >
            <Undo2 aria-hidden="true" />
            Use stock piece
          </Button>
        )}
      </div>
    );
  }

  if (!onChange) return null;

  const confirm = () => {
    onChange(item, true);
    setOpen(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-fit"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Hammer aria-hidden="true" />
        Make to order instead
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Book as Made to Order?</DialogTitle>
            <DialogDescription>
              {item.itemName ?? 'This item'} is in stock here. If the customer wants a freshly made piece, it can be
              booked as an order instead of billed from stock.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
            <li>The whole cart is placed as one <span className="font-medium text-foreground">Order</span>, not an Invoice.</li>
            <li>The price is recalculated from the design, so it can differ from the stock piece&apos;s price.</li>
            <li>The stock piece stays on the shelf for other customers.</li>
            <li>A delivery date and the order&apos;s advance rules apply.</li>
          </ul>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="button" onClick={confirm}>
              <Hammer aria-hidden="true" />
              Make to order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
