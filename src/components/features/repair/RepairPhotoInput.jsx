'use client';

import { useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { uploadRepairPhoto } from '@/services/repairPhotoService';

/**
 * One required photo of the piece coming in for repair. Uploads as soon as it is chosen, so saving the
 * repair only has to link it.
 * @param {{ value: { id: string, url: string }|null, onChange: (photo: object|null) => void,
 *   onUploadingChange?: (busy: boolean) => void, disabled?: boolean }} props
 */
export default function RepairPhotoInput({ value, onChange, onUploadingChange, disabled = false }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const setBusy = (busy) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadRepairPhoto(file));
    } catch (err) {
      toast.error(err.message || 'Photo upload failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={pick}
        disabled={disabled || uploading}
      />
      {value ? (
        <div className="flex items-center gap-3 rounded-xl border border-border p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, session-only upload */}
          <img src={value.url} alt="Piece for repair" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{value.file_name ?? 'Photo added'}</p>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}>
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Retake
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading}
          className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-muted/30 px-3 py-4 text-sm text-muted-foreground hover:bg-muted/60 disabled:opacity-60"
        >
          {uploading ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
          {uploading ? 'Uploading photo…' : 'Take or choose a photo of the piece'}
        </button>
      )}
    </div>
  );
}
