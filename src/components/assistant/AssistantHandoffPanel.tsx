'use client';

// Summary of the assistant handoff that brought the user to this structure
// page: the question the user typed, the actions that were taken, and the raw
// llm/database exchange (tool trace + data + queries) as openable JSON. It is
// shown in the prompt's pop-up on the structure page.
//
// Reads the assistantHandoff slice (set just before router.push on the source
// page) and only renders when the handoff targets the currently loaded
// structure. No LLM call — everything is built from the captured response.

import { useMemo, useState } from 'react';
import { X, ChevronRight } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { selectAssistantHandoff } from '@/store/slices/assistantHandoffSlice';
import { summarizeCardLines } from './cardSummary';
import { humanizeViewerAction } from './actionHumanizer';

function eqId(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toUpperCase() === b.toUpperCase();
}

/** True when a handoff was built for the structure now loaded, so there is a summary to show. */
export function useHandoffHere(loadedStructure: string | null): boolean {
  const handoff = useAppSelector(selectAssistantHandoff);
  return !!handoff.card && eqId(handoff.rcsbId, loadedStructure);
}

export function AssistantHandoffPanel({
  loadedStructure,
  onClose,
}: {
  loadedStructure: string | null;
  onClose: () => void;
}) {
  const handoff = useAppSelector(selectAssistantHandoff);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const card = handoff.card;

  // Actions taken: humanized lines from the card fields + one line per arrival
  // action (what auto-applied on landing). Same source the viewer replays from,
  // so the panel can't over-promise.
  const actionLines = useMemo(() => {
    if (!card) return [];
    return [
      ...summarizeCardLines(card),
      ...(card.arrival_actions ?? []).map((a) => {
        const h = humanizeViewerAction({ type: a.type, args: a.args });
        return h.detail ? `${h.label} ${h.detail}` : h.label;
      }),
    ];
  }, [card]);

  // The raw exchange to expose as JSON: only what the llm/database round-trip
  // produced (per-tool trace, structured data, the catalogue queries it built,
  // the entities it surfaced). Empty sections are omitted.
  const exchange = useMemo(() => {
    const r = handoff.result;
    if (!r) return null;
    const out: Record<string, unknown> = {};
    if (r.trace?.length) out.tools = r.trace;
    if (r.data && Object.keys(r.data).length) out.data = r.data;
    if (r.queries?.length) out.queries = r.queries;
    if (r.entities?.length) out.entities = r.entities;
    return Object.keys(out).length ? out : null;
  }, [handoff.result]);

  const exchangeText = useMemo(
    () => (exchange ? JSON.stringify(exchange, null, 2) : ''),
    [exchange],
  );

  // Only surface on the structure this handoff was built for. Cards without an
  // rcsb_id (e.g. open_catalogue) don't land on a structure page, so they never
  // show this panel.
  if (!card) return null;
  if (!eqId(handoff.rcsbId, loadedStructure)) return null;

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(exchangeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked — no-op */
    }
  };

  return (
    <div className="w-[340px] max-w-[calc(100vw-1.5rem)] pointer-events-auto">
      <div className="hb-pop overflow-hidden">
        {/* Head: the house section head, no icon. */}
        <div className="pl-[11px] pr-1.5 pt-1.5 pb-1">
          <div className="hb-sec-head">
            <span className="hb-sec-title">Applied on arrival</span>
            <span className="hb-sec-rule" />
            {actionLines.length > 0 && <span className="hb-sec-meta">{actionLines.length}</span>}
            <button type="button" onClick={onClose} className="hb-icon-btn" aria-label="Close" title="Close">
              <X size={12} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {/* The question, echoed as it was typed on the prompt line. */}
          {handoff.question && (
            <p className="px-[11px] pb-1.5 font-mono text-[11px] text-hb-ink-1 leading-[1.45] break-words">
              {handoff.question}
            </p>
          )}

          {/* What was done here because of it: one plain row each. */}
          {actionLines.length > 0 && (
            <ul className="px-[11px] pb-2">
              {actionLines.map((line, i) => (
                <li
                  key={i}
                  className="flex items-baseline gap-2 py-[3px] text-[11px] text-hb-ink-2 leading-[1.4] border-t border-hb-row-line first:border-t-0"
                >
                  <span className="hb-val" style={{ color: 'var(--hb-ink-4)' }}>{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0">{line}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Raw llm/database exchange as openable JSON. */}
          {exchange && (
            <div className="border-t border-hb-line">
              <div className="flex items-center pr-1.5">
                <button
                  type="button"
                  onClick={() => setShowJson((v) => !v)}
                  className="hb-label flex-1 px-[11px] py-1.5 flex items-center gap-1 hover:text-hb-ink-1"
                >
                  <ChevronRight size={11} strokeWidth={1.5} className={`transition-transform ${showJson ? 'rotate-90' : ''}`} />
                  Data used
                </button>
                {showJson && (
                  <button type="button" onClick={copyJson} className="hb-tag hb-tag-pick" title="Copy the JSON">
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
              {showJson && (
                <pre className="mx-[11px] mb-2 max-h-[34vh] overflow-auto border-l border-hb-line pl-2 py-1 text-[10px] leading-snug font-mono text-hb-ink-3 whitespace-pre">
                  {exchangeText}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
