// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PendingAssetDropZone } from '@/components/studio/PendingAssetDropZone';
import type { PendingAssetSlot } from '@/lib/studio/dual-direction';

const slot: PendingAssetSlot = {
  id:'variation-1', kind:'variation',
  expectedIndex:5, referenceAssetIndex:0,
  prompt:'Use same frame and background, turn the phone screen OFF.',
  why:'Object changes state',
};

describe('Phase 2 Stage 2 — pending variation upload interaction', () => {
  it('shows an exact prompt, dashed reservation slot, expected zero-based index and click uploader', () => {
    const onUpload=vi.fn();
    render(<PendingAssetDropZone slot={slot} sceneLabel="Scene 3" onUpload={onUpload}/>);
    expect(screen.getByText(/Pending Asset Variation/)).toHaveTextContent('Expected Index: #5');
    expect(screen.getByText(slot.prompt)).toBeInTheDocument();
    const group=screen.getByRole('group', {name:/Scene 3 pending variation/});
    expect(group.className).toContain('border-dashed');
    const file=new File(['png data'],'phone-off.png',{type:'image/png'});
    fireEvent.change(screen.getByLabelText('Upload variation for Scene 3'),{target:{files:[file]}});
    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(onUpload).toHaveBeenCalledWith(file);
  });

  it('accepts image drops directly into a specific scene slot', () => {
    const onUpload=vi.fn();
    render(<PendingAssetDropZone slot={slot} sceneLabel="Scene 3" onUpload={onUpload}/>);
    const image=new File(['img'],'new.webp',{type:'image/webp'});
    const group=screen.getByRole('group',{name:/Scene 3 pending variation/});
    fireEvent.dragOver(group);
    fireEvent.drop(group,{dataTransfer:{files:[image]}});
    expect(onUpload).toHaveBeenCalledWith(image);
  });

  it('displays ready reservation without allowing a second upload', () => {
    const onUpload=vi.fn();
    render(<PendingAssetDropZone slot={{...slot,resolvedUrl:'/uploads/image/off.png',resolvedAssetIndex:2}}
      sceneLabel="Scene 3" onUpload={onUpload}/>);
    expect(screen.getByText(/Asset Ready/)).toHaveTextContent('Expected Index: #5');
    expect(screen.getByText(/actual asset #2/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Upload variation for Scene 3')).not.toBeInTheDocument();
  });
});
