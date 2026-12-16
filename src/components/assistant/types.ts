// Types shared by the assistant chat UI and the page-provided dispatchers.
//
// Viewer action types mirror the Pydantic models in
// `tubulinxyz/api/nl_translator/viewer_actions.py`. Keep the two in sync
// manually — the surface is small (~12 action kinds), codegen is overkill
// for the MVP.

import type { FilterSpec } from '@/store/slices/annotationTracksSlice';

export type { FilterSpec } from '@/store/slices/annotationTracksSlice';

// ---------------------------------------------------------------------------
// Viewer actions
// ---------------------------------------------------------------------------

export type ViewerAction =
  | { type: 'FocusChain'; args: { auth_asym_id: string } }
  | { type: 'FocusResidue'; args: { auth_asym_id: string; auth_seq_id: number } }
  | { type: 'FocusResidueRange'; args: { auth_asym_id: string; start: number; end: number } }
  | { type: 'ClearFocus'; args: Record<string, never> }
  // `rcsb_id` is set when the chain is a structure on stage that belongs to ANOTHER entry (an
  // aligned chain, "hide structure 2"); `view` is its number there. Absent: a chain of the
  // loaded structure, as always.
  | { type: 'SetChainVisibility'; args: { auth_asym_id: string; visible: boolean; rcsb_id?: string | null; view?: number | null } }
  | { type: 'IsolateChain'; args: { auth_asym_id: string; keep_ligands: boolean } }
  | { type: 'HighlightChain'; args: { auth_asym_id: string } }
  | { type: 'HighlightResidueRange'; args: { auth_asym_id: string; start: number; end: number } }
  | { type: 'ClearHighlight'; args: Record<string, never> }
  // Add another organism's chain to the current expert-mode alignment. The
  // backend resolves organism_id -> a real (rcsb_id, auth_asym_id); the
  // dispatcher reads those two and runs the in-place align flow.
  | { type: 'AlignChain'; args: { rcsb_id: string; auth_asym_id: string; organism_id?: number | null; family?: string | null } }
  // Chain-independent MSA aux row, family-scoped, painted from a typed FilterSpec.
  // The dispatcher reads (label, spec, color) and dispatches addTrack with
  // source: 'ai' so the UI can badge it. Auto-resolved by useResolveTracks.
  // `chains` (optional, resolved by the backend from the user's "structure 2") limits the 3D
  // paint to those chains; without it the track paints every visible chain of its family.
  // `color_by: 'count'` shades the track by the number of records at each position instead of
  // painting it in the one `color`.
  | { type: 'AddAnnotationTrack'; args: { label: string; spec: FilterSpec; color: string; description?: string | null; chains?: StageChainRef[] | null; color_by?: 'count' | null } }
  // Substring-matches against existing track labels (case-insensitive).
  | { type: 'RemoveAnnotationTrack'; args: { label_match: string } }
  // Focus 3D camera + draw binding-site representation for a named ligand on a
  // loaded chain. Reuses already-fetched per-chain contact data (no fetch).
  // auth_asym_id defaults to the active monomer chain when null/undefined.
  | { type: 'FocusBindingSite'; args: { chemical_id: string; auth_asym_id?: string | null } }
  // Draw the real non-covalent contacts between a chain and the chains around
  // it, computed live from the loaded structure (no MSA / DB track). Works in
  // BOTH easy and expert mode — the assistant's "where does <chain/partner>
  // bind" path when the partner is physically present in the structure.
  // partner_auth_asym_ids restricts the partners; omitted = every other chain.
  | { type: 'ShowChainInterface'; args: { auth_asym_id: string; partner_auth_asym_ids?: string[] | null } }
  // View verbs (VIEW_VERB_MODELS in the backend). Each changes only what it
  // names. The backend has already resolved "all" / a family to explicit chain
  // ids and normalized the representation and colour.
  | { type: 'SetChainRepresentation'; args: { auth_asym_ids: string[]; representation: ChainReprName } }
  // color: '#RRGGBB', or null for the family default.
  | { type: 'SetChainColor'; args: { auth_asym_ids: string[]; color: string | null } }
  // chemical_id 'ALL' = every ligand.
  | { type: 'SetLigandVisibility'; args: { chemical_id: string; visible: boolean } }
  // Draws a residue range (author numbering) on top of the view until cleared.
  | { type: 'ShowResidues'; args: { auth_asym_id: string; start: number; end: number; representation?: ChainReprName } }
  // Draws residue sets the backend resolved (a lookup's positions, a ligand's
  // site, residue types) on top of the view, optionally coloured, until cleared.
  | { type: 'StyleResidues'; args: ResidueSetArgs }
  // The same sets, drawn alone: every chain is hidden, and every ligand that
  // is not in keep_ligands ("all", or chemical ids).
  | { type: 'IsolateResidues'; args: ResidueSetArgs & { keep_ligands?: string[] | 'all' } }
  | { type: 'ClearShownResidues'; args: Record<string, never> }
  // y: left/right (positive = right), x: up/down, z: roll.
  | { type: 'RotateCamera'; args: { axis: 'x' | 'y' | 'z'; degrees: number } }
  | { type: 'ZoomCamera'; args: { factor: number } }
  | { type: 'SetSpin'; args: { enabled: boolean } }
  | { type: 'ResetView'; args: Record<string, never> }
  | { type: 'UndoLastChange'; args: Record<string, never> };

export type ChainReprName = 'cartoon' | 'surface' | 'ball_and_stick' | 'spacefill';

/** Residue sets as the backend resolved them. A target's own colour (set when
 *  the set is coloured by a value, `color_by`) wins over the action's. */
export interface ResidueSetArgs {
  // `rcsb_id` is set on a target that is a chain of ANOTHER structure on stage (an aligned
  // chain); `view` is its number there. Absent: the loaded structure, as always.
  targets: Array<{ auth_asym_id: string; auth_seq_ids?: number[]; residue_names?: string[]; color?: string | null; rcsb_id?: string | null; view?: number | null }>;
  representation?: ChainReprName;
  color?: string | null;
  color_by?: string | null;
  label?: string | null;
  note?: string | null;
}

/** One chain of a structure on stage, as the backend names it. */
export interface StageChainRef { rcsb_id: string; auth_asym_id: string }

export type ViewerActionType = ViewerAction['type'];

// ---------------------------------------------------------------------------
// Backend response envelopes
// ---------------------------------------------------------------------------

import type { ActionCard, EntityRef, QuerySpec } from './globalTypes';

export interface ViewerResponseActions {
  kind: 'viewer_actions';
  actions: ViewerAction[];
  // Entities surfaced via the MentionEntities tool; rendered as interactive
  // pills with bidirectional sync to molstar.
  entities?: EntityRef[];
  summary: string;
  clarification?: null;
}

export interface ViewerResponseClarify {
  kind: 'clarify';
  actions?: never;
  summary?: string;
  clarification: string;
  // Optional companion nav card — backend attaches when the LLM emits both
  // RequestClarification and EmitNavigationCard (e.g. "we can't do that
  // here, but here's a card to do it elsewhere").
  card?: ActionCard;
}

// Emitted via the EmitNavigationCard tool when the user's question is
// catalogue/navigation intent rather than an in-page operation.
export interface ViewerResponseNavCard {
  kind: 'nav_card';
  card: ActionCard;
  summary?: string;
  actions?: never;
}

export type ViewerResponse = ViewerResponseActions | ViewerResponseClarify | ViewerResponseNavCard;

// Filter response — mirrors the existing /nl_query/filters output, kept here
// only so the shared panel can discriminate without importing the filter
// module.
export interface FilterResponse {
  target?: 'structures' | 'polymers' | 'ligands';
  filters?: Record<string, unknown>;
  summary: string;
  clarification?: string;
}

// ---------------------------------------------------------------------------
// Dispatcher report — per-action execution status.
// ---------------------------------------------------------------------------

export interface ActionReport {
  action: ViewerAction;
  ok: boolean;
  error?: string;
}

// ---------------------------------------------------------------------------
// Grounded orchestrator result (mirrors AssistantResult in
// `tubulinxyz/api/nl_translator/orchestrator.py`). One discriminated shape for
// all pages; `kind` selects how the frontend renders it.
// ---------------------------------------------------------------------------

// A viewer action as the backend emits it: {type, args}. Matches the ViewerAction
// union shape so it can be passed straight to dispatchViewerActions.
export interface AssistantViewerActionCall {
  type: string;
  args: Record<string, unknown>;
}

// A viewer action offered to the user as a clickable chip (not auto-applied).
export interface AssistantSuggestedAction {
  label: string;
  action: AssistantViewerActionCall;
}

export interface AssistantTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

// kind ∈ {'respond','clarify','cannot'}. A 'respond' may carry any combination
// of answer text, auto-applied viewer actions, offered suggested actions,
// routing cards (+ queries), and entity pills — render whatever is present.
export interface AssistantResult {
  kind: 'respond' | 'clarify' | 'cannot';
  answer_markdown?: string | null;
  data?: Record<string, unknown> | null;
  summary?: string | null;
  clarification?: string | null;
  reason?: string | null;
  cards?: ActionCard[];
  queries?: QuerySpec[];
  entities?: EntityRef[];
  viewer_actions?: AssistantViewerActionCall[];
  suggested_actions?: AssistantSuggestedAction[];
  // `on` marks an action that was aimed at a numbered structure on stage: its reason is then a
  // sentence written for the user.
  dropped_actions?: Array<{ type: string; reason: string; on?: boolean }>;
  // Per-card {ok, reason} keyed by card.id (mirrors GlobalNLResponse.validation).
  // The landing panel keys card dimming on it.
  validation?: Record<string, { ok: boolean; reason?: string }>;
  trace?: AssistantTraceEntry[];
  // Run diagnostics: the model that answered and the total latency.
  meta?: AssistantRunMeta;
}

// ---------------------------------------------------------------------------
// Structured tables. The backend puts tabular results in `AssistantResult.data`
// as `{ table: { columns, rows } }` (instead of mangling them into markdown).
// Shared by ViewerAssistantPanel (structured channel) and AssistantAnswer
// (markdown pipe-table fallback). See orchestrator `_ANSWER_FORMATTING`.
// ---------------------------------------------------------------------------

export interface AssistantTableData {
  columns: string[];
  rows: (string | number)[][];
}

// Narrow the untyped `data.table` JSON to a usable table, or null if malformed.
export function asAssistantTable(value: unknown): AssistantTableData | null {
  if (!value || typeof value !== 'object') return null;
  const { columns, rows } = value as { columns?: unknown; rows?: unknown };
  if (!Array.isArray(columns) || columns.length === 0) return null;
  if (!Array.isArray(rows)) return null;
  const cleanRows = rows.filter((r): r is unknown[] => Array.isArray(r));
  if (cleanRows.length === 0) return null;
  return {
    columns: columns.map((c) => String(c)),
    rows: cleanRows.map((r) => r.map((cell) => (cell == null ? '' : (cell as string | number)))),
  };
}

/** Run diagnostics the backend attaches to every assistant result. */
export type AssistantRunMeta = { model?: string; served_model?: string; total_ms?: number } | null;
