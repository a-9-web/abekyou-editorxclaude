// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CopyPromptButton } from '@/components/studio/CopyPromptButton';

const writeText = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{ writeText } });
});
afterEach(() => { vi.useRealTimers(); });

describe('Phase 2 Stage 1 — copy prompt feedback', () => {
  it('turns emerald and displays ✓ Copied! after copying, then resets after 1500ms', async () => {
    render(<CopyPromptButton label="Copy Master Asset Prompt" value="BIBLE + SCRIPT" />);
    const button = screen.getByRole('button', { name: 'Copy Master Asset Prompt' });
    expect(button.className).toContain('hover:brightness-110');
    expect(button.className).toContain('active:scale-[0.98]');
    expect(button.className).toContain('cursor-pointer');
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledExactlyOnceWith('BIBLE + SCRIPT');
    expect(button).toHaveTextContent('✓ Copied!');
    expect(button.className).toContain('bg-emerald-600');
    expect(button.className).toContain('border-emerald-500');
    act(() => { vi.advanceTimersByTime(1499); });
    expect(button).toHaveTextContent('✓ Copied!');
    act(() => { vi.advanceTimersByTime(1); });
    expect(button).toHaveTextContent('Copy Master Asset Prompt');
    expect(button.className).not.toContain('bg-emerald-600');
  });

  it('is independent across several copy controls and resets the timer on repeated clicks', async () => {
    render(<>
      <CopyPromptButton label="Copy Direction" value="json direction"/>
      <CopyPromptButton label="Copy Assets" value="character bible"/>
    </>);
    const first = screen.getByRole('button',{name:'Copy Direction'});
    const second = screen.getByRole('button',{name:'Copy Assets'});
    await act(async () => { fireEvent.click(first); await Promise.resolve(); });
    act(() => { vi.advanceTimersByTime(1000); });
    await act(async () => { fireEvent.click(first); fireEvent.click(second); await Promise.resolve(); });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(first).toHaveTextContent('✓ Copied!');
    expect(second).toHaveTextContent('✓ Copied!');
    act(() => { vi.advanceTimersByTime(500); });
    expect(first).toHaveTextContent('Copy Direction');
    expect(second).toHaveTextContent('Copy Assets');
  });

  it('does not advertise success if clipboard writing is denied', async () => {
    const fail = vi.fn();
    writeText.mockRejectedValueOnce(new Error('Clipboard blocked'));
    render(<CopyPromptButton label="Copy JSON" value="{}" onError={fail}/>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name:'Copy JSON' })); await Promise.resolve(); });
    expect(screen.getByRole('button', { name:'Copy JSON' })).not.toHaveTextContent('✓ Copied!');
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('is disabled when prompt content is missing and never writes', () => {
    render(<CopyPromptButton label="Copy Empty" value="" />);
    const button=screen.getByRole('button',{name:'Copy Empty'});
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(writeText).not.toHaveBeenCalled();
  });
});
