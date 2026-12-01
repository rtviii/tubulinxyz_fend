'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { useListStructuresQuery } from '@/store/tubxz_api';
import { useDebounce } from '@/lib/useDebounce';

/**
 * Small pill-embedded combobox letting users jump to another PDB structure
 * without going back to the catalogue. Hits the same /structures search API.
 */
export function PdbQuickPicker({ currentPdbId }: { currentPdbId?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 200);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data, isFetching } = useListStructuresQuery(
    { search: debounced || null, limit: 8 },
    { skip: !open || debounced.length === 0 }
  );

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const navigateTo = (rcsb_id: string) => {
    setOpen(false);
    setQuery('');
    if (rcsb_id !== currentPdbId) {
      router.push(`/structures/${rcsb_id}`);
    }
  };

  const items = data?.data ?? [];

  return (
    <div className="relative flex" ref={wrapperRef}>
      <button
        onClick={() => setOpen(v => !v)}
        className="hb-icon-btn"
        title="Jump to another structure"
        type="button"
      >
        <Search size={12} strokeWidth={1.5} />
      </button>

      {open && (
        <div className="hb-pop absolute left-0 top-full mt-1 w-64 z-50">
          <div className="p-1 border-b border-hb-line">
            <input
              ref={inputRef}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="PDB ID, organism, keyword"
              className="hb-field w-full"
              onKeyDown={e => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter' && items.length > 0) navigateTo(items[0].rcsb_id);
              }}
            />
          </div>

          <div className="hb-menu">
            {debounced.length === 0 ? (
              <div className="hb-note px-[9px] py-1">type to search structures</div>
            ) : isFetching ? (
              <div className="hb-note px-[9px] py-1">searching</div>
            ) : items.length === 0 ? (
              <div className="hb-note px-[9px] py-1">nothing matches</div>
            ) : (
              items.map(item => {
                const organism = item.src_organism_names?.[0];
                const isCurrent = item.rcsb_id === currentPdbId;
                return (
                  <button
                    key={item.rcsb_id}
                    type="button"
                    onClick={() => navigateTo(item.rcsb_id)}
                    disabled={isCurrent}
                    className="hb-opt"
                    style={isCurrent ? { opacity: 0.45, cursor: 'default' } : undefined}
                  >
                    <span className="hb-val" style={{ fontWeight: 600, color: 'var(--hb-ink-1)' }}>{item.rcsb_id}</span>
                    {organism && <i className="min-w-0 overflow-hidden text-ellipsis" style={{ color: 'var(--hb-ink-3)' }}>{organism}</i>}
                    {item.resolution != null && <span className="n">{item.resolution}{'\u00C5'}</span>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
