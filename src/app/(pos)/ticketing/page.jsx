'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { Plus } from 'lucide-react';

import TicketList from '@/components/features/ticketing/TicketList';
import TicketSummary from '@/components/features/ticketing/TicketSummary';
import TicketDateRange from '@/components/features/ticketing/TicketDateRange';
import { Button } from '@/components/ui/button';
import { useTickets } from '@/hooks/ticketing/useTickets';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';

export default function TicketingPage() {
  const storeId = useSelector(selectActiveStoreId);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const [range, setRange] = useState({ from: '', to: '' });
  const [viewRows, setViewRows] = useState([]);
  const onViewChange = useCallback(({ rows }) => setViewRows(rows), []);
  const { isFetching, isError } = useTickets({ range });

  return (
    <div className="p-4 pb-8 flex flex-col gap-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Custom design requests sent to the CAD team{isSuperAdmin ? ' · all stores' : ''}
        </p>
        {storeId && (
          <Button asChild className="h-11 gap-1.5">
            <Link href="/ticketing/new">
              <Plus size={16} aria-hidden="true" /> Create new ticket
            </Link>
          </Button>
        )}
      </div>

      {storeId ? (
        <>
          <TicketSummary rows={viewRows} range={range} ready={!isFetching && !isError} />
          <TicketList
            sideTabs
            range={range}
            toolbar={<TicketDateRange value={range} onChange={setRange} />}
            onViewChange={onViewChange}
            onClearRange={() => setRange({ from: '', to: '' })}
          />
        </>
      ) : (
        <div className="rounded-xl border border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">No store selected. Please switch to a store to view tickets.</p>
        </div>
      )}
    </div>
  );
}
