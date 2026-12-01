// src/components/msa/MSAToolbar.tsx
'use client';

// The sequence card's controls, set at the right of its title line: the colour scheme (with its
// legend and a reset), where to go, and whether the 3D view follows the window.

import { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, HelpCircle } from 'lucide-react';

import { saliencePalette, type Category } from './canvas/schemes';

const LEGEND_ORDER: Array<{ category: Category; label: string; desc: string }> = [
  { category: 'consensus',    label: 'Consensus',    desc: 'Matches the most frequent residue in the column' },
  { category: 'ambiguous',    label: 'Ambiguous',    desc: 'No residue exceeds 40% frequency: the column is too diverse' },
  { category: 'common',       label: 'Common sub.',  desc: 'Differs from consensus but itself is frequent (>30%)' },
  { category: 'conservative', label: 'Conservative', desc: 'Rare substitution, same biochemical group (similar chemistry)' },
  { category: 'radical',      label: 'Radical',      desc: 'Rare substitution across biochemical groups (different chemistry)' },
];

const BUILTIN_SCHEMES = [
  { id: 'substitution',   name: 'Substitution Salience' },
  { id: 'salience-mono',  name: 'Salience (mono)' },
  { id: 'conservation',   name: 'Conservation' },
  { id: 'clustal2',       name: 'Clustal' },
  { id: 'zappo',          name: 'Zappo' },
  { id: 'taylor',         name: 'Taylor' },
  { id: 'hydro',          name: 'Hydrophobicity' },
  { id: 'buried',         name: 'Buried' },
  { id: 'cinema',         name: 'Cinema' },
  { id: 'helix',          name: 'Helix Propensity' },
  { id: 'strand',         name: 'Strand Propensity' },
] as const;

const SALIENCE_SCHEMES = new Set(['substitution', 'salience-mono']);

const SCHEME_LABELS: Record<string, string> = {
  'substitution':  'Substitution Salience',
  'salience-mono': 'Salience (mono)',
};

const LEGEND_WIDTH = 300;

interface MSAToolbarProps {
  currentScheme  : string;
  maxLength      : number;
  onSchemeChange : (scheme: string) => void;
  onJumpToRange  : (start: number, end: number) => void;
  onReset       ?: () => void;

  inRangeOnly       ?: boolean;
  onInRangeOnlyChange?: (checked: boolean) => void;
}

export function MSAToolbar({
  currentScheme,
  maxLength,
  onSchemeChange,
  onJumpToRange,
  onReset,
  inRangeOnly,
  onInRangeOnlyChange,
}: MSAToolbarProps) {

  const [showLegend, setShowLegend] = useState(false);
  const helpRef = useRef<HTMLSpanElement>(null);
  const [legendPos, setLegendPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (showLegend && helpRef.current) {
      const rect = helpRef.current.getBoundingClientRect();
      setLegendPos({ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - LEGEND_WIDTH - 8)) });
    } else {
      setLegendPos(null);
    }
  }, [showLegend]);

  const isSalience = SALIENCE_SCHEMES.has(currentScheme);
  const activePalette = saliencePalette(currentScheme);
  const legendTitle = SCHEME_LABELS[currentScheme] ?? 'Substitution Salience';

  const handleJumpToKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const val = (e.currentTarget.value ?? '').trim();
    // Accept "start-end" or "start end" or "start,end"; "start" alone jumps to [start, start]
    const m = val.match(/^(\d+)\s*(?:[-–,\s]+\s*(\d+))?$/);
    if (!m) return;
    const start = Math.max(1, parseInt(m[1], 10));
    const end = m[2] ? Math.min(maxLength, parseInt(m[2], 10)) : start;
    if (end < start) return;
    onJumpToRange(start, end);
  };

  return (
    <div className="flex items-center gap-1.5 flex-shrink-0">
      {/* ── Colour ── */}
      <span className="hb-label">Colour</span>
      <select
        value={currentScheme.startsWith('custom') ? '' : currentScheme}
        onChange={(e) => e.target.value && onSchemeChange(e.target.value)}
        className="hb-field"
        style={{ width: 138 }}
      >
        {currentScheme.startsWith('custom') && (
          <option value="">Custom</option>
        )}
        {BUILTIN_SCHEMES.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
      {isSalience && (
        <span
          ref={helpRef}
          className="hb-icon-btn cursor-help"
          onMouseEnter={() => setShowLegend(true)}
          onMouseLeave={() => setShowLegend(false)}
        >
          <HelpCircle size={12} strokeWidth={1.5} />
        </span>
      )}
      {onReset && (
        <button type="button" onClick={onReset} className="hb-icon-btn" title="Reset colours">
          <RotateCcw size={12} strokeWidth={1.5} />
        </button>
      )}
      {showLegend && legendPos && createPortal(
        <div
          className="hb-pop fixed z-[9999] px-[11px] pt-2 pb-2.5"
          style={{ top: legendPos.top, left: legendPos.left, width: LEGEND_WIDTH }}
          onMouseEnter={() => setShowLegend(true)}
          onMouseLeave={() => setShowLegend(false)}
        >
          <div className="hb-sec-head mb-1.5">
            <span className="hb-sec-title">{legendTitle}</span>
            <span className="hb-sec-rule" />
          </div>
          <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1">
            {LEGEND_ORDER.map(item => (
              <div key={item.label} className="contents">
                <span
                  className="inline-block w-[10px] h-[10px] rounded-[1px] border border-hb-line self-center"
                  style={{ backgroundColor: activePalette[item.category] }}
                />
                <span className="hb-label">{item.label}</span>
                <span className="text-[10.5px] leading-[1.35] text-hb-ink-3">{item.desc}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 pt-1.5 border-t border-hb-line text-[10px] leading-[1.4] text-hb-ink-4">
            Biochemical groups: hydrophobic (AVLIM), aromatic (FWY), small (GP), polar (STNQC), positive (KRH), negative (DE)
          </div>
        </div>,
        document.body
      )}

      {/* ── Where to ── */}
      <span className="hb-label ml-1.5">Go to</span>
      <input
        type="text"
        placeholder={`1-${maxLength}`}
        onKeyDown={handleJumpToKey}
        className="hb-field hb-field-num"
        style={{ width: 74 }}
        title="A position or a range (100-200), then Enter"
      />
      <button type="button" onClick={() => onJumpToRange(1, maxLength)} className="hb-btn hb-btn-sm">
        Full
      </button>
      {onInRangeOnlyChange != null && (
        <button
          type="button"
          role="checkbox"
          aria-checked={inRangeOnly ?? false}
          onClick={() => onInRangeOnlyChange(!(inRangeOnly ?? false))}
          className="hb-check ml-1.5"
        >
          <span className="hb-label">In-range only</span>
        </button>
      )}
    </div>
  );
}
