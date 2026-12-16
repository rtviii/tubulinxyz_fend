'use client';

// The structures on stage in expert view, numbered: 1 is the reference chain (the active
// one), 2 and up are the chains aligned onto it, in the order they were aligned. The
// number is how a user names a structure to the assistant ("colour structure 2 by ...") and
// how the assistant's answer names it back. Numbers, not letters: "B" is already chain B.
//
// The page works the list out once and provides it; the tile captions and the sequence row
// labels show the number, and the assistant request carries the list as page_context.views.

import { createContext, useContext } from 'react';

export interface StageView {
  n: number;
  rcsb_id: string;
  auth_asym_id: string;
  family: string | null;
  role: 'reference' | 'aligned';
  /** False for an aligned chain whose eye is off: it keeps its number but is not on stage. */
  visible: boolean;
}

/** Chain key (lib/chain_key) to the structure's number on stage. */
export const StageNumbersContext = createContext<Record<string, number>>({});

export function useStageNumber(chainKey: string | null | undefined): number | null {
  const numbers = useContext(StageNumbersContext);
  return chainKey ? numbers[chainKey] ?? null : null;
}

export function StageNumber({ n }: { n: number }) {
  return (
    <span
      className="hb-tag"
      title={`Structure ${n}: name it by this number when you ask the assistant`}
      style={{ minWidth: 14, textAlign: 'center', padding: '0 3px' }}
    >
      {n}
    </span>
  );
}
