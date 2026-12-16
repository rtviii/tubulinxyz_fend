// Turn a raw viewer action ({type, args}) into a legible step row for the
// ActionPlanCard: an icon + a short label + an optional muted detail. Used for
// both a card's arrival_actions (what happens after you navigate) and a landing
// suggested_action (what clicking the chip does). Never throws — an unknown type
// falls back to a generic row so a new backend verb degrades gracefully.

import {
  Layers, MapPin, Eye, EyeOff, Crosshair, FlaskConical, Tag, Dna, GitCompare,
  Eraser, Sparkles, Palette, Box, RotateCw, ZoomIn, ZoomOut, Undo2, RefreshCw, type LucideIcon,
} from 'lucide-react';
import type { AssistantViewerActionCall } from './types';

export interface HumanStep {
  icon: LucideIcon;
  label: string;
  detail?: string;
}

function familySym(f?: unknown): string | null {
  if (typeof f !== 'string') return null;
  if (f.startsWith('tubulin_')) {
    const sym = ({ alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε' } as Record<string, string>)[
      f.slice('tubulin_'.length)
    ];
    return sym ? `${sym}-tubulin` : f;
  }
  return f;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

export function humanizeViewerAction(call: AssistantViewerActionCall): HumanStep {
  const a = (call.args ?? {}) as Record<string, unknown>;
  const chain = str(a.auth_asym_id);

  switch (call.type) {
    case 'FocusChain':
      return { icon: Crosshair, label: 'Focus chain', detail: chain };
    case 'HighlightChain':
      return { icon: Layers, label: 'Highlight chain', detail: chain };
    case 'SetChainVisibility':
      if (num(a.view) !== undefined) {
        return { icon: a.visible === false ? EyeOff : Eye, label: a.visible === false ? 'Hide structure' : 'Show structure', detail: stageName(a) };
      }
      return {
        icon: a.visible === false ? EyeOff : Eye,
        label: a.visible === false ? 'Hide chain' : 'Show chain',
        detail: chain,
      };
    case 'IsolateChain':
      return { icon: Eye, label: 'Isolate chain', detail: chain };
    case 'FocusResidue':
      return { icon: MapPin, label: 'Focus residue', detail: chain && num(a.auth_seq_id) !== undefined ? `${chain}:${num(a.auth_seq_id)}` : chain };
    case 'FocusResidueRange':
      return { icon: MapPin, label: 'Focus residues', detail: chain ? `${chain}:${num(a.start)}–${num(a.end)}` : undefined };
    case 'HighlightResidueRange':
      return { icon: MapPin, label: 'Highlight residues', detail: chain ? `${chain}:${num(a.start)}–${num(a.end)}` : undefined };
    case 'ClearFocus':
      return { icon: Eraser, label: 'Reset camera' };
    case 'ClearHighlight':
      return { icon: Eraser, label: 'Clear highlights' };
    case 'AlignChain': {
      const rcsb = str(a.rcsb_id);
      const detail = rcsb ? `${rcsb}${chain ? `:${chain}` : ''}` : familySym(a.family) ?? undefined;
      return { icon: GitCompare, label: 'Add to alignment', detail };
    }
    case 'AddAnnotationTrack': {
      const spec = (a.spec ?? {}) as Record<string, unknown>;
      const kind = str(spec.kind);
      const fam = familySym(spec.family);
      const label = str(a.label);
      if (kind === 'binding_contacts') {
        const ligs = Array.isArray(spec.chemical_ids) ? (spec.chemical_ids as unknown[]).map(String).join(', ') : undefined;
        return { icon: FlaskConical, label: label || 'Paint binding site', detail: [ligs, fam].filter(Boolean).join(' · ') || undefined };
      }
      if (kind === 'modifications') {
        return { icon: Tag, label: label || 'Paint modifications', detail: fam ?? undefined };
      }
      if (kind === 'variants') {
        return { icon: Dna, label: label || 'Paint variants', detail: fam ?? undefined };
      }
      return { icon: Tag, label: label || 'Add annotation track', detail: fam ?? undefined };
    }
    case 'RemoveAnnotationTrack':
      return { icon: Eraser, label: 'Remove track', detail: str(a.label_match) };
    case 'FocusBindingSite':
      return { icon: FlaskConical, label: 'Focus binding site', detail: [str(a.chemical_id), chain].filter(Boolean).join(' on ') || undefined };
    case 'SetChainRepresentation':
      return { icon: Box, label: `Show as ${REPR_LABEL[String(a.representation)] ?? String(a.representation)}`, detail: chainList(a.auth_asym_ids) };
    case 'SetChainColor':
      return a.color
        ? { icon: Palette, label: `Colour ${String(a.color)}`, detail: chainList(a.auth_asym_ids) }
        : { icon: Palette, label: 'Default colour', detail: chainList(a.auth_asym_ids) };
    case 'SetLigandVisibility': {
      const what = String(a.chemical_id ?? '').toUpperCase() === 'ALL' ? 'all ligands' : str(a.chemical_id);
      return { icon: a.visible === false ? EyeOff : Eye, label: a.visible === false ? 'Hide ligand' : 'Show ligand', detail: what };
    }
    case 'ShowResidues':
      return { icon: MapPin, label: `Show residues as ${REPR_LABEL[String(a.representation ?? 'ball_and_stick')] ?? 'sticks'}`, detail: chain ? `${chain}:${num(a.start)}–${num(a.end)}` : undefined };
    case 'StyleResidues':
      return { icon: MapPin, label: `Show ${String(a.label ?? 'residues')} as ${REPR_LABEL[String(a.representation ?? 'ball_and_stick')] ?? 'sticks'}` };
    case 'IsolateResidues':
      return { icon: Eye, label: `Show only ${String(a.label ?? 'these residues')}` };
    case 'ClearShownResidues':
      return { icon: Eraser, label: 'Clear shown residues' };
    case 'RotateCamera':
      return { icon: RotateCw, label: 'Rotate', detail: rotationText(a) };
    case 'ZoomCamera':
      return (num(a.factor) ?? 1) >= 1 ? { icon: ZoomIn, label: 'Zoom in' } : { icon: ZoomOut, label: 'Zoom out' };
    case 'SetSpin':
      return { icon: RefreshCw, label: a.enabled === false ? 'Stop spinning' : 'Spin' };
    case 'ResetView':
      return { icon: Eraser, label: 'Reset view' };
    case 'UndoLastChange':
      return { icon: Undo2, label: 'Undo last change' };
    default:
      return { icon: Sparkles, label: call.type };
  }
}

const REPR_LABEL: Record<string, string> = {
  cartoon: 'cartoon', surface: 'surface', ball_and_stick: 'sticks', spacefill: 'spheres',
};

/** A numbered structure on stage, as "2 (6S8L:B)", or "1" for the reference (its entry is the
 *  loaded one, so the action does not carry it). */
function stageName(a: Record<string, unknown>): string {
  const rcsb = str(a.rcsb_id);
  return rcsb ? `${num(a.view)} (${rcsb}:${String(a.auth_asym_id)})` : `${num(a.view)} (chain ${String(a.auth_asym_id)})`;
}

function chainList(v: unknown): string | undefined {
  if (!Array.isArray(v) || v.length === 0) return undefined;
  const ids = v.map(String);
  return ids.length > 6 ? `${ids.length} chains` : ids.join(', ');
}

function rotationText(a: Record<string, unknown>): string | undefined {
  const deg = num(a.degrees);
  if (deg === undefined) return undefined;
  const axis = str(a.axis) ?? 'y';
  const dir = axis === 'y' ? (deg >= 0 ? 'right' : 'left') : axis === 'x' ? (deg >= 0 ? 'down' : 'up') : (deg >= 0 ? 'clockwise' : 'anticlockwise');
  return `${Math.abs(deg)}° ${dir}`;
}

/**
 * One line saying what was applied to the viewer, built from the actions that
 * actually ran. This is the confirmation for a pure view command: the model
 * writes no prose for those, so the text can never claim more than happened.
 */
export function describeAppliedActions(actions: AssistantViewerActionCall[]): string {
  const parts = actions.map((call) => {
    const a = (call.args ?? {}) as Record<string, unknown>;
    const chains = chainList(a.auth_asym_ids);
    const chainWord = Array.isArray(a.auth_asym_ids) && a.auth_asym_ids.length === 1 ? 'Chain' : 'Chains';
    switch (call.type) {
      case 'SetChainRepresentation':
        return `${chainWord} ${chains} shown as ${REPR_LABEL[String(a.representation)] ?? String(a.representation)}`;
      case 'SetChainColor':
        return a.color ? `${chainWord} ${chains} coloured ${String(a.color)}` : `${chainWord} ${chains} back to the default colour`;
      case 'SetLigandVisibility': {
        const what = String(a.chemical_id ?? '').toUpperCase() === 'ALL' ? 'All ligands' : String(a.chemical_id);
        return `${what} ${a.visible === false ? 'hidden' : 'shown'}`;
      }
      case 'SetChainVisibility':
        if (num(a.view) !== undefined) return `Structure ${stageName(a)} ${a.visible === false ? 'hidden' : 'shown'}`;
        return `Chain ${String(a.auth_asym_id)} ${a.visible === false ? 'hidden' : 'shown'}`;
      case 'IsolateChain':
        return `Only chain ${String(a.auth_asym_id)} shown`;
      case 'ShowResidues':
        return `Residues ${String(a.auth_asym_id)}:${num(a.start)}–${num(a.end)} shown as ${REPR_LABEL[String(a.representation ?? 'ball_and_stick')] ?? 'sticks'}`;
      case 'StyleResidues': {
        const what = String(a.label ?? 'Residues');
        const how = REPR_LABEL[String(a.representation ?? 'ball_and_stick')] ?? 'sticks';
        const line = `${what.charAt(0).toUpperCase()}${what.slice(1)} shown as ${how}${a.color && !a.color_by ? ` in ${String(a.color)}` : ''}`;
        return a.note ? `${line}. ${String(a.note)}` : line;
      }
      case 'IsolateResidues': {
        const what = String(a.label ?? 'these residues');
        const how = REPR_LABEL[String(a.representation ?? 'ball_and_stick')] ?? 'sticks';
        const line = `Only ${what} shown, as ${how}; the rest is hidden (undo or reset brings it back)`;
        return a.note ? `${line}. ${String(a.note)}` : line;
      }
      case 'ClearShownResidues':
        return 'Shown residues cleared';
      case 'RotateCamera':
        return `Rotated ${rotationText(a) ?? ''}`.trim();
      case 'ZoomCamera':
        return (num(a.factor) ?? 1) >= 1 ? 'Zoomed in' : 'Zoomed out';
      case 'SetSpin':
        return a.enabled === false ? 'Spin stopped' : 'Spinning';
      case 'ResetView':
        return 'View reset';
      case 'UndoLastChange':
        return 'Last change undone';
      default: {
        const h = humanizeViewerAction(call);
        return h.detail ? `${h.label}: ${h.detail}` : h.label;
      }
    }
  });
  return parts.length ? `${parts.join('; ')}.` : '';
}
