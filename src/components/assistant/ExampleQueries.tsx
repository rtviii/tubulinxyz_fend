'use client';

// A row of clickable example questions that fire the current assistant
// handler directly (no input pre-fill). Skips the chat input entirely — one
// click → query in flight → results panel renders.
//
// Lives below the pill bar on the landing page. Hidden when no
// AssistantTargetProvider is mounted (e.g. on pages without a global
// assistant wired up).

import { useState } from 'react';
import { useAssistantTarget } from './AssistantTargetContext';

export interface ExampleQueriesProps {
  examples: string[];
  className?: string;
  // When provided, clicking a chip forwards the text to the parent instead of
  // firing the assistant target directly. The parent then owns loading state
  // (used by the landing chat panel). No AssistantTargetProvider required.
  onPick?: (text: string) => void;
  // 'subtle' renders quieter chips for use under a chat input.
  variant?: 'default' | 'subtle';
}

export function ExampleQueries({ examples, className, onPick, variant = 'default' }: ExampleQueriesProps) {
  const target = useAssistantTarget();
  const [busyIdx, setBusyIdx] = useState<number | null>(null);

  if ((!target && !onPick) || examples.length === 0) return null;

  const run = async (text: string, i: number) => {
    if (onPick) {
      onPick(text);
      return;
    }
    if (busyIdx !== null) return;
    setBusyIdx(i);
    try {
      const controller = new AbortController();
      await target!.handle(text, controller.signal);
    } finally {
      setBusyIdx(null);
    }
  };

  const subtle = variant === 'subtle';

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className ?? ''}`}>
      <span className="hb-label mr-1">Try</span>
      {examples.map((ex, i) => {
        const isBusy = busyIdx === i;
        const isDimmed = busyIdx !== null && !isBusy;
        return (
          <button
            key={i}
            type="button"
            disabled={busyIdx !== null}
            onClick={() => run(ex, i)}
            className={`
              px-2 py-[3px] rounded-[2px] border bg-transparent text-[11.5px] leading-[1.3] transition-colors
              ${isBusy
                ? 'text-hb-ink-3 border-hb-field-hover cursor-wait'
                : subtle
                  ? 'text-hb-ink-3 border-hb-line hover:border-hb-field-hover hover:text-hb-ink-1 cursor-pointer'
                  : 'text-hb-ink-2 border-hb-field-line hover:border-hb-field-hover hover:text-hb-ink-1 cursor-pointer'
              }
              ${isDimmed ? 'opacity-40' : ''}
            `}
          >
            {isBusy ? 'asking…' : ex}
          </button>
        );
      })}
    </div>
  );
}
