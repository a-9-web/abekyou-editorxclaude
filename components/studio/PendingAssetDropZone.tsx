'use client';

import type { ChangeEvent, DragEvent } from 'react';
import type { PendingAssetSlot as Slot } from '@/lib/studio/dual-direction';

interface Props {
  slot: Slot;
  sceneLabel: string;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void> | void;
}

export function PendingAssetDropZone({ slot, sceneLabel, disabled, onUpload }: Props) {
  const acceptFile = (file: File | undefined) => {
    if (disabled || slot.resolvedUrl || !file) return;
    void onUpload(file);
  };
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.dataTransfer.files.length) acceptFile(event.dataTransfer.files[0]);
  };
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0]);
    event.currentTarget.value = '';
  };
  return (
    <div
      role="group"
      aria-label={sceneLabel + ' pending ' + slot.kind + ' asset'}
      onDragOver={event => { if (!disabled && !slot.resolvedUrl) event.preventDefault(); }}
      onDrop={drop}
      className={'rounded-xl border-2 border-dashed p-4 ' +
        (slot.resolvedUrl ? 'border-emerald-600/50 bg-emerald-500/5' : 'border-amber-500/50 bg-amber-500/5')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={'rounded-full border px-2 py-1 text-xs font-semibold ' +
          (slot.resolvedUrl ? 'border-emerald-500/40 text-emerald-200' : 'border-amber-500/40 text-amber-200')}>
          {slot.resolvedUrl ? 'Asset Ready' : 'Pending Asset Variation'} (Expected Index: #{slot.expectedIndex})
        </span>
        <span className="text-xs text-slate-300">{slot.kind} · {sceneLabel}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">{slot.prompt}</p>
      {slot.why && <p className="mt-1 text-xs text-slate-400">Why: {slot.why}</p>}
      {slot.referenceAssetIndex !== null &&
        <p className="mt-1 text-xs text-slate-400">Preserve continuity with existing asset #{slot.referenceAssetIndex}.</p>}
      {slot.resolvedUrl ? (
        <div className="mt-3 flex items-center gap-3">
          <img src={slot.resolvedUrl} alt={'Uploaded ' + slot.kind + ' for ' + sceneLabel}
            className="h-16 w-24 rounded-md object-cover" />
          <p className="text-xs text-emerald-200">Uploaded as actual asset #{slot.resolvedAssetIndex}. Existing visual indices unchanged.
            {slot.kind !== 'newAsset' ? ' This image is staged for the scene; it is not added to playback until you assign or split a shot.' : ''}
          </p>
        </div>
      ) : (
        <label className={'mt-3 inline-flex items-center rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100 transition-all hover:brightness-110 ' +
          (disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer')}>
          Drop a PNG/JPEG/WebP here, or click to upload
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={change}
            aria-label={'Upload ' + slot.kind + ' for ' + sceneLabel} className="sr-only" />
        </label>
      )}
    </div>
  );
}
