'use client';

import { useQuery } from '@tanstack/react-query';
import { listRepairPhotos } from '@/services/repairPhotoService';

/** Photos taken of the piece when the repair order was created. */
export default function RepairPhotos({ transactionId }) {
  const { data: photos = [], isLoading, isError } = useQuery({
    queryKey: ['repair-photos', transactionId],
    queryFn: () => listRepairPhotos(transactionId),
    enabled: !!transactionId,
    staleTime: 60 * 1000,
  });

  return (
    <div className="rounded-xl border border-border px-4 py-3">
      <p className="pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Photo of the piece</p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : isError ? (
        <p className="text-sm text-muted-foreground">The photo could not be loaded.</p>
      ) : !photos.length ? (
        <p className="text-sm text-muted-foreground">No photo was added to this repair.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, session-only upload */}
              <img src={p.url} alt="Piece for repair" className="h-32 w-32 rounded-lg border border-border object-cover" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
