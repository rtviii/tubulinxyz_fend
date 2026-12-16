'use client';

// The assistant's prompt line: a borderless mono input, set under a card's
// title line. It is the Harbor form of PillChatInput (components/ui/AppPill.tsx) and talks to the
// same AssistantTargetProvider: Enter calls the page's `handle(text)`, and what comes back
// (a summary, a clarification, an error, or changes to confirm) shows in a pop-up under the line.
//
// `inline` is the form that sits inside a card's title line, as a field among the other
// controls. There the page can hand it the conversation (`panel`): it opens as a pop-up under
// the field and stays until closed; the Answer tag brings it back.
//
// Undo sits at the far end while the page holds an undo point for the last view change
// (`target.undo`).

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  useAssistantTarget,
  type AssistantConfirmPayload,
} from '@/components/assistant/AssistantTargetContext';
import { logQuery } from '@/lib/queryLog';
import { Busy, SectionHead } from './controls';

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'applying' }
  | { kind: 'done'; summary: string }
  | { kind: 'clarify'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'confirm'; payload: AssistantConfirmPayload };

/** What opens under an inline prompt, portal-rendered so it can leave its card: it follows the
 *  field as the layout changes and does not close on a press outside. */
function PromptPopup({
  anchor,
  popupRef,
  children,
}: {
  anchor: HTMLElement | null;
  popupRef: React.RefObject<HTMLDivElement>;
  children: React.ReactNode;
}) {
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      setPos({
        top: a.bottom + 5,
        left: Math.max(6, Math.min(a.left, window.innerWidth - 352)),
        maxHeight: Math.max(160, window.innerHeight - a.bottom - 14),
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    if (anchor.parentElement) observer.observe(anchor.parentElement);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [anchor]);

  if (!anchor || !pos || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={popupRef}
      className="fixed z-[900] flex flex-col items-start gap-1.5 overflow-y-auto"
      style={{ top: pos.top, left: pos.left, maxHeight: pos.maxHeight }}
    >
      {children}
    </div>,
    document.body,
  );
}

export function PromptLine({
  placeholder,
  children,
  inline = false,
  panel,
}: {
  placeholder?: string;
  /** Controls at the far end of the line. */
  children?: React.ReactNode;
  /** A field inside a card's title line instead of a line of its own. */
  inline?: boolean;
  /** Inline only: the conversation, shown in a pop-up under the field. `close` hides the
   *  pop-up; the content stays and the Answer tag shows it again. */
  panel?: ((close: () => void) => React.ReactNode) | null;
}) {
  const target = useAssistantTarget();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [wrapperEl, setWrapperEl] = useState<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const hasPanel = inline && !!panel;
  const [panelOpen, setPanelOpen] = useState(false);
  // The conversation opens when there first is one (an answer carried here from another page).
  useEffect(() => { if (hasPanel) setPanelOpen(true); }, [hasPanel]);
  const closePanel = useCallback(() => setPanelOpen(false), []);

  const dismiss = useCallback(() => {
    setStatus((prev) => {
      // A press outside a confirm panel counts as Cancel.
      if (prev.kind === 'confirm') prev.payload.onCancel?.();
      return { kind: 'idle' };
    });
  }, []);

  // Close the pop-up on a press outside, but never while a request is in flight.
  useEffect(() => {
    if (status.kind === 'idle' || status.kind === 'loading' || status.kind === 'applying') return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapperRef.current?.contains(t) || popupRef.current?.contains(t)) return;
      dismiss();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [status.kind, dismiss]);

  // A plain success clears itself.
  useEffect(() => {
    if (status.kind !== 'done') return;
    const t = setTimeout(() => setStatus({ kind: 'idle' }), 2400);
    return () => clearTimeout(t);
  }, [status.kind]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!target) {
    return (
      <div className={inline ? 'hb-prompt hb-prompt-inline' : 'hb-prompt'}>
        <input disabled placeholder={placeholder ?? 'ask...'} />
        <span className="hb-tag">soon</span>
        {children}
      </div>
    );
  }

  const busy = status.kind === 'loading' || status.kind === 'applying';
  const canUndo = !!target.undo?.available;

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    logQuery(target.target, trimmed);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus({ kind: 'loading' });
    try {
      const r = await target.handle(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      if (r.error) setStatus({ kind: 'error', message: r.error });
      else if (r.clarification) setStatus({ kind: 'clarify', message: r.clarification });
      else if (r.confirm) {
        // The text stays, so it can be reworded after a Cancel.
        setStatus({ kind: 'confirm', payload: r.confirm });
        return;
      } else setStatus({ kind: 'done', summary: r.summary ?? '' });
      setText('');
      setPanelOpen(true);
    } catch (e) {
      if (controller.signal.aborted) return;
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const apply = async () => {
    if (status.kind !== 'confirm') return;
    const payload = status.payload;
    setStatus({ kind: 'applying' });
    try {
      await payload.onApply();
      setStatus({ kind: 'done', summary: payload.summary || 'Applied.' });
      setText('');
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const cancel = () => {
    if (status.kind !== 'confirm') return;
    status.payload.onCancel?.();
    setStatus({ kind: 'idle' });
  };

  const undo = async () => {
    if (!target.undo) return;
    setStatus({ kind: 'loading' });
    try {
      const r = await target.undo.run();
      setStatus(r.error ? { kind: 'error', message: r.error } : { kind: 'done', summary: r.summary ?? 'Last change undone.' });
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const statusBox = status.kind === 'confirm' ? (
    <div className="hb-pop w-[420px] max-w-[calc(100vw-5rem)] px-[11px] pt-2 pb-2.5 flex flex-col gap-2">
      <SectionHead title={status.payload.summary || 'Apply these changes?'} />
      {status.payload.items.length > 0 && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1">
          {status.payload.items.map((item, i) => (
            <div key={i} className="contents">
              <span className="hb-label">{item.label}</span>
              <span className="hb-val break-words">{item.value}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-end gap-1.5">
        <button type="button" className="hb-btn hb-btn-sm" onClick={cancel}>{status.payload.cancelLabel ?? 'Cancel'}</button>
        <button type="button" className="hb-btn hb-btn-sm hb-btn-accent" onClick={apply}>{status.payload.applyLabel ?? 'Apply'}</button>
      </div>
    </div>
  ) : status.kind === 'done' || status.kind === 'clarify' || status.kind === 'error' ? (
    <div className="hb-pop max-w-[420px] px-[11px] py-1.5 flex items-baseline gap-2">
      <span className="hb-label" style={{ color: status.kind === 'error' ? 'var(--hb-bad-ink)' : 'var(--hb-head-accent)' }}>
        {status.kind === 'error' ? 'error' : status.kind === 'clarify' ? 'note' : 'done'}
      </span>
      <span className="text-[11px] leading-[1.4]">
        {status.kind === 'done' ? status.summary || 'Done.' : status.message}
      </span>
      {status.kind === 'done' && canUndo && (
        <button type="button" className="hb-link" onClick={undo}>undo</button>
      )}
    </div>
  ) : null;
  const panelNode = hasPanel && panelOpen ? panel!(closePanel) : null;

  return (
    <div
      ref={el => { wrapperRef.current = el; setWrapperEl(el); }}
      className={inline ? 'hb-prompt hb-prompt-inline' : 'hb-prompt'}
      data-busy={busy ? '' : undefined}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder ?? target.placeholder ?? 'ask...'}
        disabled={busy}
      />
      {busy ? (
        <Busy label={status.kind === 'applying' ? 'applying' : 'thinking'} />
      ) : (
        <>
          {canUndo && (
            <button type="button" className="hb-tag hb-tag-pick" onClick={undo} title="Undo the last view change">
              Undo
            </button>
          )}
          {hasPanel && (
            <button type="button" className="hb-tag hb-tag-pick" data-on={panelOpen ? '' : undefined} onClick={() => setPanelOpen(v => !v)}>
              Answer
            </button>
          )}
          {!inline && <span className="hb-tag" title="Press Enter to ask">Enter</span>}
        </>
      )}
      {children}

      {inline ? (
        (statusBox || panelNode) && (
          <PromptPopup anchor={wrapperEl} popupRef={popupRef}>
            {statusBox}
            {panelNode}
          </PromptPopup>
        )
      ) : (
        statusBox && <div className="absolute left-3 top-[calc(100%+4px)] z-50">{statusBox}</div>
      )}
    </div>
  );
}
