// Execute viewer actions returned by the NL translator against a
// MolstarInstance. Pure dispatcher — no UI, no I/O. Call-site is responsible
// for having a live instance.
//
// Matches the Pydantic surface in
// `tubulinxyz/api/nl_translator/viewer_actions.py`. Each action type maps
// 1:1 to a public method on MolstarInstance (see
// `src/components/molstar/services/MolstarInstance.ts`).

import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import {
  addTrack,
  removeTrack,
  type FilterSpec,
  type TrackEntry,
} from '@/store/slices/annotationTracksSlice';
import type { ActionReport, ViewerAction, ViewerActionType } from './types';
import { makeChainKey } from '@/lib/chain_key';

// Extra capabilities the call-site (the structure page) supplies for actions
// that need more than a MolstarInstance — e.g. AlignChain needs the page's
// align flow; AddAnnotationTrack / RemoveAnnotationTrack need Redux access.
export interface ViewerDispatchContext {
  alignChain?: (rcsbId: string, authAsymId: string) => Promise<void> | void;
  // Redux dispatch — needed for annotation-track actions. The page closure
  // captures the store-bound dispatch.
  dispatch?: (action: unknown) => void;
  // Snapshot reader for existing tracks; needed by RemoveAnnotationTrack to
  // map a label substring to track ids. Closure should read state fresh on
  // each call (not capture a stale list).
  getTracks?: () => TrackEntry[];
  // Whether the page is currently in expert (monomer) view. AddAnnotationTrack
  // is only meaningful in expert mode (MSA is required to render).
  viewMode?: 'structure' | 'monomer';
  // Focus the binding site of a named ligand on a chain. Resolves the chemical
  // id to the actual contact residues from the page's annotations slice, draws
  // the binding-site representation in 3D, and jumps the MSA to the span.
  // authAsymId is optional; null/undefined falls back to the active monomer chain.
  focusBindingSite?: (chemicalId: string, authAsymId?: string | null) => Promise<void>;
  // Draw a chain's inter-chain contacts AND surface them in the bond-pill card.
  // When absent (e.g. landing, no card UI), the dispatcher calls the instance
  // method directly so the 3D still draws.
  showChainInterface?: (authAsymId: string, partnerAuthAsymIds?: string[]) => Promise<void>;
}

// Defense-in-depth guard. The backend validates action args against Pydantic
// models and drops bad ones, but the wire contract is stringly-typed
// (`{ type: string, args }`), so we re-check here before touching molstar: an
// unknown type or a missing required arg becomes a visible failed report
// instead of a call like `focusChain(undefined)` that silently no-ops. The
// Record<ViewerActionType, …> shape forces this table to track the union — add
// an action type and TypeScript makes you list its required args here.
const REQUIRED_ARGS: Record<ViewerActionType, string[]> = {
  FocusChain: ['auth_asym_id'],
  FocusResidue: ['auth_asym_id', 'auth_seq_id'],
  FocusResidueRange: ['auth_asym_id', 'start', 'end'],
  ClearFocus: [],
  SetChainVisibility: ['auth_asym_id', 'visible'],
  IsolateChain: ['auth_asym_id'],
  HighlightChain: ['auth_asym_id'],
  HighlightResidueRange: ['auth_asym_id', 'start', 'end'],
  ClearHighlight: [],
  AlignChain: ['rcsb_id', 'auth_asym_id'],
  AddAnnotationTrack: ['label', 'spec', 'color'],
  RemoveAnnotationTrack: ['label_match'],
  FocusBindingSite: ['chemical_id'],
  ShowChainInterface: ['auth_asym_id'],
  SetChainRepresentation: ['auth_asym_ids', 'representation'],
  SetChainColor: ['auth_asym_ids'], // color may be null (= family default)
  SetLigandVisibility: ['chemical_id', 'visible'],
  ShowResidues: ['auth_asym_id', 'start', 'end'],
  StyleResidues: ['targets'],
  IsolateResidues: ['targets'],
  ClearShownResidues: [],
  RotateCamera: ['degrees'],
  ZoomCamera: ['factor'],
  SetSpin: ['enabled'],
  ResetView: [],
  UndoLastChange: [],
};

// Actions whose effect instance.undoLastChange() can put back (visibility,
// chain style, shown residues, spin, camera). A batch gets one undo point if it
// holds any of them. Tracks, alignments and the binding-site / interface
// drawings are not covered, so they do not create one.
const UNDOABLE: ReadonlySet<ViewerActionType> = new Set<ViewerActionType>([
  'FocusChain', 'FocusResidue', 'FocusResidueRange', 'ClearFocus',
  'SetChainVisibility', 'IsolateChain',
  'SetChainRepresentation', 'SetChainColor', 'SetLigandVisibility',
  'ShowResidues', 'StyleResidues', 'IsolateResidues', 'ClearShownResidues',
  'RotateCamera', 'ZoomCamera', 'SetSpin', 'ResetView',
]);

function validateAction(action: ViewerAction): string | null {
  const required = REQUIRED_ARGS[action.type];
  if (!required) return `unknown action type: ${(action as { type?: string }).type ?? '(none)'}`;
  const args = (action.args ?? {}) as Record<string, unknown>;
  const missing = required.filter((k) => args[k] === undefined || args[k] === null);
  return missing.length ? `missing arg(s) for ${action.type}: ${missing.join(', ')}` : null;
}

/** The aligned structure a resolved target is a chain of, or undefined for the loaded
 *  structure. An aligned copy wins over the loaded entry: a second chain of the same entry can
 *  be aligned onto the reference, and then that copy is what is on stage. */
function alignedTarget(
  instance: MolstarInstance,
  t: { auth_asym_id: string; rcsb_id?: string | null },
): string | undefined {
  if (!t.rcsb_id) return undefined;
  const alignedId = instance.findAlignedId(t.rcsb_id, t.auth_asym_id);
  if (alignedId) return alignedId;
  if (instance.isLoadedEntry(t.rcsb_id)) return undefined;
  throw new Error(`${t.rcsb_id.toUpperCase()}:${t.auth_asym_id} is not on stage`);
}

export async function dispatchViewerActions(
  instance: MolstarInstance,
  actions: ViewerAction[],
  ctx: ViewerDispatchContext = {},
): Promise<ActionReport[]> {
  const reports: ActionReport[] = [];
  if (actions.some((a) => UNDOABLE.has(a?.type))) instance.pushUndoPoint();
  for (const action of actions) {
    const invalid = validateAction(action);
    if (invalid) {
      console.warn('[viewerDispatcher] rejected action', action?.type, invalid);
      reports.push({ action, ok: false, error: invalid });
      continue;
    }
    try {
      await dispatchOne(instance, action, ctx);
      reports.push({ action, ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // A warning, not console.error: the failure is already reported to the
      // panel through `reports`, and Next's dev overlay opens on every
      // console.error as if the page had crashed.
      console.warn('[viewerDispatcher] action failed', action.type, action.args, msg);
      reports.push({ action, ok: false, error: msg });
      // Keep going — later actions may not depend on earlier ones succeeding.
    }
  }
  return reports;
}

async function dispatchOne(
  instance: MolstarInstance,
  a: ViewerAction,
  ctx: ViewerDispatchContext,
): Promise<void> {
  switch (a.type) {
    case 'FocusChain':
      instance.focusChain(a.args.auth_asym_id);
      return;
    case 'FocusResidue':
      instance.focusResidue(a.args.auth_asym_id, a.args.auth_seq_id);
      return;
    case 'FocusResidueRange':
      instance.focusResidueRange(a.args.auth_asym_id, a.args.start, a.args.end);
      return;
    case 'ClearFocus':
      instance.clearFocus();
      return;
    case 'SetChainVisibility': {
      // A numbered structure on stage that is a chain of another entry: its eye, as the
      // sequence panel toggles it (the tiled view follows the same flag).
      const alignedId = alignedTarget(instance, a.args);
      if (alignedId) instance.setAlignedVisibleById(alignedId, a.args.visible);
      else instance.setChainVisibility(a.args.auth_asym_id, a.args.visible);
      return;
    }
    case 'IsolateChain':
      instance.isolateChain(a.args.auth_asym_id, a.args.keep_ligands);
      return;
    case 'HighlightChain':
      instance.highlightChain(a.args.auth_asym_id, true);
      return;
    case 'HighlightResidueRange':
      instance.highlightResidueRange(a.args.auth_asym_id, a.args.start, a.args.end, true);
      return;
    case 'ClearHighlight':
      instance.clearHighlight();
      return;
    case 'AlignChain':
      if (!ctx.alignChain) {
        throw new Error('Alignment is only available in expert mode');
      }
      await ctx.alignChain(a.args.rcsb_id, a.args.auth_asym_id);
      return;
    case 'AddAnnotationTrack': {
      if (!ctx.dispatch) {
        throw new Error('Annotation tracks require dispatch in ViewerDispatchContext');
      }
      if (ctx.viewMode !== 'monomer') {
        // Honesty over silence: fail loudly so the assistant reports it rather
        // than claiming a track was added when nothing happened. (The prompt
        // also tells the model to avoid this outside expert mode.)
        throw new Error('Annotation tracks require expert (monomer) mode — switch to expert mode first');
      }
      const spec = a.args.spec as FilterSpec;
      ctx.dispatch(
        addTrack({
          label: a.args.label,
          family: spec.family,
          filters: spec,
          paint: a.args.color_by === 'count' ? { kind: 'byCount' } : { kind: 'flat', color: a.args.color },
          source: 'ai',
          chains: a.args.chains?.map(c => makeChainKey(c.rcsb_id, c.auth_asym_id)),
        }),
      );
      return;
    }
    case 'RemoveAnnotationTrack': {
      if (!ctx.dispatch || !ctx.getTracks) {
        throw new Error('Annotation tracks require dispatch + getTracks in ViewerDispatchContext');
      }
      const needle = a.args.label_match.toLowerCase();
      const tracks = ctx.getTracks();
      const matches = tracks.filter(t => t.spec.label.toLowerCase().includes(needle));
      if (matches.length === 0) {
        console.warn('[viewerDispatcher] RemoveAnnotationTrack: no track matched', needle);
        return;
      }
      for (const t of matches) {
        ctx.dispatch(removeTrack(t.spec.id));
      }
      return;
    }
    case 'FocusBindingSite': {
      console.log('[viewerDispatcher] FocusBindingSite ENTER', a.args);
      if (!ctx.focusBindingSite) {
        throw new Error('FocusBindingSite requires focusBindingSite in ViewerDispatchContext');
      }
      await ctx.focusBindingSite(a.args.chemical_id, a.args.auth_asym_id);
      console.log('[viewerDispatcher] FocusBindingSite OK');
      return;
    }
    case 'ShowChainInterface': {
      // Computed live from the loaded structure — no monomer-mode gate, so it
      // works in easy AND expert mode. Prefer the page callback (it also feeds
      // the bond-pill card); fall back to the bare instance draw when absent.
      const partners = a.args.partner_auth_asym_ids ?? undefined;
      if (ctx.showChainInterface) {
        await ctx.showChainInterface(a.args.auth_asym_id, partners);
      } else {
        await instance.focusChainInterface(a.args.auth_asym_id, partners);
      }
      return;
    }
    case 'SetChainRepresentation':
      await instance.setChainStyle(a.args.auth_asym_ids, { representation: a.args.representation });
      return;
    case 'SetChainColor':
      await instance.setChainStyle(a.args.auth_asym_ids, { color: a.args.color ?? null });
      return;
    case 'SetLigandVisibility':
      instance.setLigandsVisibility(a.args.chemical_id, a.args.visible);
      return;
    case 'ShowResidues':
      await instance.showResidues(a.args.auth_asym_id, a.args.start, a.args.end, a.args.representation ?? 'ball_and_stick');
      return;
    case 'StyleResidues': {
      let drawn = 0;
      for (const t of a.args.targets ?? []) {
        drawn += await instance.styleResidues(
          t.auth_asym_id,
          { authSeqIds: t.auth_seq_ids, residueNames: t.residue_names },
          a.args.representation ?? 'ball_and_stick',
          t.color ?? a.args.color ?? undefined,
          a.args.label ?? undefined,
          alignedTarget(instance, t),
        );
      }
      if (drawn === 0) throw new Error(`no residues matched${a.args.label ? ` (${a.args.label})` : ''} in this structure`);
      return;
    }
    case 'IsolateResidues': {
      if ((a.args.targets ?? []).some(t => alignedTarget(instance, t))) {
        throw new Error('showing only a residue set works on the reference structure (1) so far, not on an aligned one');
      }
      const drawn = await instance.isolateResidues(
        (a.args.targets ?? []).map(t => ({
          chainId: t.auth_asym_id, authSeqIds: t.auth_seq_ids, residueNames: t.residue_names, color: t.color ?? undefined,
        })),
        a.args.representation ?? 'ball_and_stick',
        a.args.color ?? undefined,
        a.args.label ?? undefined,
        a.args.keep_ligands ?? [],
      );
      if (drawn === 0) throw new Error(`no residues matched${a.args.label ? ` (${a.args.label})` : ''} in this structure; nothing was hidden`);
      return;
    }
    case 'ClearShownResidues':
      await instance.clearShownResidues();
      return;
    case 'RotateCamera':
      instance.rotateCamera(a.args.axis ?? 'y', a.args.degrees);
      return;
    case 'ZoomCamera':
      instance.zoomCamera(a.args.factor);
      return;
    case 'SetSpin':
      instance.setSpin(a.args.enabled);
      return;
    case 'ResetView':
      await instance.resetView();
      return;
    case 'UndoLastChange':
      // Honest failure rather than a silent no-op when the stack is empty.
      if (!(await instance.undoLastChange())) throw new Error('there is nothing to undo');
      return;
    default: {
      // Exhaustiveness check — if a new action type is added to the union
      // and not handled here, TypeScript errors at compile time.
      const _exhaustive: never = a;
      void _exhaustive;
      throw new Error(`Unknown viewer action type`);
    }
  }
}
