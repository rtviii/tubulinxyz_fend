'use client';

// Persistent, closeable summary of the assistant handoff that brought the user
// to this structure page. Replaces the old auto-dismiss toast: it prefaces the
// question the user typed, lists the actions that were taken, and exposes the
// raw llm/database exchange (tool trace + data + queries) as openable JSON.
//
// Reads the assistantHandoff slice (set just before router.push on the source
// page) and only renders when the handoff targets the currently loaded
// structure. No LLM call — everything is built from the captured response.

import { useEffect, useMemo, useState } from 'react';
import { Sparkles, Check, X, ChevronRight, Copy } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { selectAssistantHandoff } from '@/store/slices/assistantHandoffSlice';
import { summarizeCardLines } from './cardSummary';
import { humanizeViewerAction } from './actionHumanizer';

function eqId(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toUpperCase() === b.toUpperCase();
}

export function AssistantHandoffPanel({
  loadedStructure,
  yieldToLiveResponse = false,
}: {
  loadedStructure: string | null;
  // When a live in-page assistant response is showing, collapse to the dot so
  // the two don't compete for the bottom-right corner.
  yieldToLiveResponse?: boolean;
}) {
  const handoff = useAppSelector(selectAssistantHandoff);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);
  // Closing collapses to a small dot rather than disappearing — re-openable.
  const [collapsed, setCollapsed] = useState(false);
  // Re-expand whenever a fresh handoff arrives.
  useEffect(() => { setCollapsed(false); }, [handoff.nonce]);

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

  // Collapsed (by the user, or yielding to a live response): a small re-openable
  // dot instead of vanishing. While yielding, clicking can't expand it — the
  // live response owns the corner until dismissed.
  if (collapsed || yieldToLiveResponse) {
    return (
      <button
        type="button"
        onClick={() => { if (!yieldToLiveResponse) setCollapsed(false); }}
        title="Show assistant summary"
        aria-label="Show assistant summary"
        className="hb-pop hb-icon-btn pointer-events-auto"
        style={{ width: 24, height: 24, color: 'var(--hb-accent)' }}
      >
        <Sparkles size={12} strokeWidth={1.5} />
      </button>
    );
  }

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
        {/* Header */}
        <div className="pl-[11px] pr-1.5 py-1 flex items-center gap-1.5 border-b border-hb-line">
          <Sparkles size={11} strokeWidth={1.5} className="text-hb-accent" />
          <span className="hb-sec-title flex-1">
            Assistant
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="hb-icon-btn"
            aria-label="Minimize"
            title="Minimize"
          >
            <X size={12} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {/* The question the user actually typed. */}
          {handoff.question && (
            <div className="px-[11px] pt-2 pb-1.5">
              <p className="hb-label">You asked</p>
              <p className="mt-0.5 font-mono text-[11px] text-hb-ink-1 leading-[1.45]">
                &ldquo;{handoff.question}&rdquo;
              </p>
            </div>
          )}

          {/* Actions taken. */}
          {actionLines.length > 0 && (
            <div className="px-[11px] py-1.5">
              <p className="hb-label mb-1">
                What I did
              </p>
              <ul className="space-y-1">
                {actionLines.map((line, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-1.5 text-[11px] text-hb-ink-2 leading-[1.4]"
                  >
                    <Check size={11} strokeWidth={1.5} className="flex-shrink-0 mt-[2px] text-hb-ok" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Raw llm/database exchange as openable JSON. */}
          {exchange && (
            <div className="border-t border-hb-line">
              <button
                type="button"
                onClick={() => setShowJson((v) => !v)}
                className="hb-label w-full px-[11px] py-1.5 flex items-center gap-1 hover:text-hb-ink-1"
              >
                <ChevronRight
                  size={11}
                  className={`transition-transform ${showJson ? 'rotate-90' : ''}`}
                />
                Data used
              </button>
              {showJson && (
                <div className="px-[11px] pb-2">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={copyJson}
                      className="hb-tag hb-tag-pick absolute top-1 right-1 z-10"
                      style={{ background: 'var(--hb-page)' }}
                      title="Copy JSON"
                    >
                      <Copy size={9} />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <pre className="max-h-[34vh] overflow-auto border-l border-hb-line pl-2 py-1 text-[10px] leading-snug font-mono text-hb-ink-3 whitespace-pre">
                      {exchangeText}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
