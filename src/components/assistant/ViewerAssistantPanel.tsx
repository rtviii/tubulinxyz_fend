'use client';

// In-page assistant panel for the structure detail page. Sits as a floating
// overlay on /structures/[rcsb_id] and lists the entities (chains, residue
// ranges, ligands) the LLM mentioned via the MentionEntities tool, alongside
// any viewer actions it dispatched.
//
// Each pill has bidirectional sync to molstar:
//   - hover  → highlight* (transient glow)
//   - leave  → highlight* false (removes only that highlight)
//   - click  → focus* (camera centering)
//   - X      → remove pill + clear that highlight
// Panel X dismisses everything and clears all highlights/focus.

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X, Sparkles } from 'lucide-react';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { ActionCard, EntityRef, QuerySpec } from './globalTypes';
import type { AssistantSuggestedAction, AssistantViewerActionCall } from './types';
import { asAssistantTable } from './types';
import { CardChip } from './AssistantResultsPanel';
import { AssistantAnswer } from './AssistantAnswer';
import { AssistantModelBadge, type AssistantRunMeta } from '@/lib/assistantModel';
import { AssistantTable } from './AssistantTable';
import { cardToHref } from './globalCommandDispatcher';
import {
  KIND_META,
  applyHighlight,
  applyFocus,
  isInteractive,
  matchesHover,
  labelFor,
} from './entityHighlight';
import { useAppDispatch } from '@/store/store';
import { setAssistantHandoff } from '@/store/slices/assistantHandoffSlice';
import { setArrivalActions } from '@/store/slices/arrivalActionsSlice';

export interface ViewerAssistantPanelProps {
  entities: EntityRef[];
  summary: string;
  // Optional navigation card — when the LLM emits EmitNavigationCard instead
  // of viewer actions. Rendered as a click-through chip; mutually exclusive
  // with `entities` in practice.
  navCard?: ActionCard | null;
  // Grounded textual answer (AssistantResult kind='answer'). Rendered as a
  // markdown block above the pills/cards.
  answer?: { markdown: string; data?: Record<string, unknown> | null; meta?: AssistantRunMeta } | null;
  // Routing cards (AssistantResult kind='cards' or attached to an answer).
  cards?: ActionCard[];
  // Query specs the cards reference by query_ref (drives full catalogue filters).
  queries?: QuerySpec[];
  // Viewer actions offered as clickable chips; clicking runs onRunAction.
  suggestedActions?: AssistantSuggestedAction[];
  onRunAction?: (action: AssistantViewerActionCall) => void | Promise<void>;
  // Lets the page apply a card itself (a card that targets the loaded
  // structure). Returns true when it did, and the panel then does not navigate.
  onCardHere?: (card: ActionCard) => boolean;
  instance: MolstarInstance | null;
  onDismiss: () => void;
}

export function ViewerAssistantPanel({ entities, summary, navCard, answer, cards, queries, suggestedActions, onRunAction, onCardHere, instance, onDismiss }: ViewerAssistantPanelProps) {
  const router = useRouter();
  const dispatch = useAppDispatch();

  // Local copy so users can dismiss individual pills without bouncing back.
  const [pills, setPills] = useState<EntityRef[]>(entities);
  useEffect(() => setPills(entities), [entities]);

  // Reverse sync: molstar hover → pill emphasis. Subscribe to the viewer's
  // hover stream and track which pill (if any) the cursor is over in 3D.
  const [hoveredPillIdx, setHoveredPillIdx] = useState<number | null>(null);
  useEffect(() => {
    if (!instance?.viewer) return;
    const unsub = instance.viewer.subscribeToHover((info) => {
      if (!info) { setHoveredPillIdx(null); return; }
      const idx = pills.findIndex(e => matchesHover(e, info.chainId, info.authSeqId));
      setHoveredPillIdx(idx >= 0 ? idx : null);
    });
    return unsub;
  }, [instance, pills]);

  const handleDismiss = () => {
    if (instance) {
      try { instance.clearHighlight(); } catch { /* noop */ }
      try { instance.clearFocus(); } catch { /* noop */ }
    }
    onDismiss();
  };

  const handleNavClick = (card: ActionCard) => {
    // A card for the structure that is already open is applied in place: the
    // page reads its URL once at mount, so a push to the same structure with a
    // different mode would change nothing.
    if (onCardHere?.(card)) return;
    const { href } = cardToHref(card, queries ?? []);
    if (href && href !== '#') {
      // Stash what the card paints on arrival (tracks, pocket focus); the
      // destination page replays it once its view has settled.
      if (card.arrival_actions?.length) {
        dispatch(setArrivalActions({
          rcsbId: card.rcsb_id ?? null,
          actions: card.arrival_actions as unknown as AssistantViewerActionCall[],
        }));
      }
      // No captured prompt here (the in-page input lives upstream), but carry
      // whatever exchange the answer produced so the destination panel can show
      // the actions taken + data used.
      const result = answer
        ? { kind: 'respond' as const, answer_markdown: answer.markdown, data: answer.data, cards, queries }
        : null;
      dispatch(setAssistantHandoff({ question: null, card, result }));
      router.push(href);
    }
  };

  const cardList = cards ?? [];
  const chips = suggestedActions ?? [];
  if (pills.length === 0 && !summary && !navCard && !answer && cardList.length === 0 && chips.length === 0) return null;

  return (
    <div className="w-[320px] max-w-[calc(100vw-1.5rem)] pointer-events-auto">
      <div className="hb-pop overflow-hidden flex flex-col max-h-[70vh]">
        {/* Header: unified with the handoff panel (Sparkles + label + dismiss).
            No "N items" count — it was meaningless when the answer has no pills. */}
        <div className="pl-[11px] pr-1.5 py-1 flex items-center gap-1.5 border-b border-hb-line flex-shrink-0">
          <Sparkles size={11} className="text-hb-accent" />
          <span className="hb-sec-title flex-1">Assistant</span>
          <AssistantModelBadge meta={answer?.meta} />
          <button
            onClick={handleDismiss}
            className="hb-icon-btn"
            aria-label="Dismiss panel"
          >
            <X size={12} />
          </button>
        </div>
        {summary && (
          <p className="px-[11px] pt-2 text-[11px] text-hb-ink-2 leading-[1.45]">{summary}</p>
        )}

        {/* Grounded textual answer (+ optional structured table from data.table) */}
        {answer && (() => {
          const table = asAssistantTable((answer.data as Record<string, unknown> | null)?.table);
          return (
            <div className="px-[11px] py-2 space-y-2 overflow-y-auto min-h-0">
              {answer.markdown && <AssistantAnswer markdown={answer.markdown} />}
              {table && <AssistantTable table={table} />}
            </div>
          );
        })()}

        {/* Suggested actions — clickable chips that visualize the answer's data */}
        {chips.length > 0 && (
          <div className="px-[11px] pb-2 flex flex-wrap gap-1">
            {chips.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onRunAction?.(s.action)}
                className="hb-tag hb-tag-pick"
                title="Visualize this in the viewer / MSA"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {/* Navigation card (when LLM emitted EmitNavigationCard instead of actions) */}
        {navCard && (
          <div className="px-[11px] pb-2">
            <CardChip
              card={navCard}
              queries={[]}
              ok={true}
              onClick={() => handleNavClick(navCard)}
            />
          </div>
        )}

        {/* Routing cards (kind='cards', or cards attached to an answer) */}
        {cardList.length > 0 && (
          <div className="px-[11px] pb-2 flex flex-col gap-1.5">
            {cardList.map((card, i) => (
              <CardChip
                key={i}
                card={card}
                queries={[]}
                ok={true}
                onClick={() => handleNavClick(card)}
              />
            ))}
          </div>
        )}

        {/* Pills */}
        {pills.length > 0 && (
          <div className="px-[11px] pb-2 flex flex-wrap gap-1">
            {pills.map((e, i) => (
              <EntityPill
                key={`${e.kind}-${i}`}
                entity={e}
                instance={instance}
                hoveredFrom3D={hoveredPillIdx === i}
                onRemove={() => {
                  applyHighlight(instance, e, false);
                  setPills(prev => prev.filter((_, idx) => idx !== i));
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Individual entity pill
// ---------------------------------------------------------------------------

function EntityPill({
  entity,
  instance,
  hoveredFrom3D = false,
  onRemove,
}: {
  entity: EntityRef;
  instance: MolstarInstance | null;
  hoveredFrom3D?: boolean;
  onRemove: () => void;
}) {
  const meta = KIND_META[entity.kind] ?? KIND_META.structure;
  const interactive = isInteractive(entity);
  const label = labelFor(entity);

  return (
    <div
      className={`hb-tag ${interactive ? 'hb-tag-pick' : ''}`}
      data-on={hoveredFrom3D ? '' : undefined}
      style={interactive ? undefined : { opacity: 0.75 }}
      onMouseEnter={() => interactive && applyHighlight(instance, entity, true)}
      onMouseLeave={() => interactive && applyHighlight(instance, entity, false)}
      onClick={() => interactive && applyFocus(instance, entity)}
      title={interactive ? 'Click to focus, hover to highlight' : meta.label}
    >
      <meta.Icon size={9} strokeWidth={1.5} />
      <span>{label}</span>
      <button
        type="button"
        onClick={(ev) => {
          ev.stopPropagation();
          onRemove();
        }}
        className="x"
        aria-label="Remove"
      >
        <X size={9} strokeWidth={1.5} />
      </button>
    </div>
  );
}

