'use client';

import { useEffect, useRef, useState } from 'react';

interface CopyPromptButtonProps {
  value: string;
  label: string;
  disabled?: boolean;
  onError?: (message: string) => void;
  className?: string;
}

/** Local per-button feedback: confirmation applies ONLY after clipboard success. */
export function CopyPromptButton({ value, label, disabled, onError, className = '' }: CopyPromptButtonProps) {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timeout.current) clearTimeout(timeout.current); }, []);

  const copy = async () => {
    if (!value || disabled) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => {
        setCopied(false);
        timeout.current = null;
      }, 1500);
    } catch {
      setCopied(false);
      onError?.('Clipboard access failed. Select and copy the prompt text manually.');
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      disabled={disabled || !value}
      aria-live="polite"
      className={
        'cursor-pointer rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all duration-150 ' +
        'hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ' +
        (copied
          ? 'bg-emerald-600 text-white border-emerald-500 '
          : 'border-indigo-400/50 bg-indigo-600/80 text-white ') +
        className
      }
    >
      {copied ? '✓ Copied!' : label}
    </button>
  );
}
