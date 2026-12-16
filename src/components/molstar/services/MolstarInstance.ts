import { AppDispatch, RootState } from '@/store/store';
import { MolstarViewer } from '../core/MolstarViewer';
import { rcsbModelSource } from '../core/rcsbSource';
import { setStructureTransparency } from 'molstar/lib/mol-plugin-state/helpers/structure-transparency';
import {  getMolstarLigandColor } from '../colors/palette';
import {
  computeStructureInteractions,
  extractLigandBonds,
  extractInterChainBonds,
  type LigandBondInfo,
  type BondPairInfo,
} from '../core/bindingSite';
import {
  MolstarInstanceId,
  ViewMode,
  Component,
  PolymerComponent,
  LigandComponent,
  AlignedStructure,
  TubulinClassification,
  isPolymerComponent,
  isLigandComponent,
  ObservedSequenceData,
  SequenceData,
} from '../core/types';
import {
  buildChainQuery,
  buildResidueQuery,
  buildResidueSetQuery,
  buildLigandQuery,
  buildSurroundingsQuery,
  executeQuery,
  structureToLoci,
  extractObservedSequence,
  buildMultiResidueQuery,
  buildMultiChainQuery,
} from '../core/queries';
import {
  setLoadedStructure,
  registerComponents,
  setComponentVisibility,
  setUserLigandVisibility,
  clearUserLigandVisibility,
  setComponentHovered,
  setActiveColorscheme,
  setViewMode,
  setGhostMode,
  addAlignedStructure,
  removeAlignedStructure,
  setAlignedStructureVisibility,
  clearInstance,
} from '../state/molstarInstancesSlice';
import { Structure, StructureElement } from 'molstar/lib/mol-model/structure';
import { Color } from 'molstar/lib/mol-util/color';
import { Mat4, Quat, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { createStructureRepresentationParams } from 'molstar/lib/mol-plugin-state/helpers/structure-representation-params';
import { isAlignableFamily } from '@/lib/profile_utils';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { StateSelection } from 'molstar/lib/mol-state';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { StateObjectRef } from 'molstar/lib/mol-state';
import { setSubtreeVisibility } from 'molstar/lib/mol-plugin/behavior/static/state';
import { STYLIZED_POSTPROCESSING, flatBallAndStickParams } from '../rendering/postprocessing-config';
import { alignAndSuperpose } from 'molstar/lib/mol-model/structure/structure/util/superposition';
import { StructureSelectionQueries } from 'molstar/lib/mol-plugin-state/helpers/structure-selection-query';
import { StructureSelection, QueryContext } from 'molstar/lib/mol-model/structure';
import { setStructureOverpaint } from 'molstar/lib/mol-plugin-state/helpers/structure-overpaint';
import { OrderedSet } from 'molstar/lib/mol-data/int';
import { ResidueColoring } from '../coloring/types';
import { removeSequence } from '@/store/slices/sequence_registry';
import {
  getMolstarColorForFamily,
  getMolstarGhostColor,
} from '../colors/palette';
import { StructureProperties } from 'molstar/lib/mol-model/structure';

import { LabelManager } from '../labels/LabelManager';
import type { TileBus } from '../tiles/TileBus';
import type { TileMask, TilePaint, TileSet } from '../tiles/TileViewer';
import { formatFamilyShort } from '@/lib/formatters';

const ALIGNED_CHAIN_COLOR = Color(0xE57373);
const GHOST_ALPHA = 0.12;
const LIGAND_PROXIMITY_RADIUS = 8; // angstroms
const STRUCTURE_GHOST_TRANSPARENCY = 0.55;

// ------------------------------------------------------------
// Assistant-driven view state (per-chain style, shown residues, undo)
// ------------------------------------------------------------

export type ChainRepr = 'cartoon' | 'surface' | 'ball_and_stick' | 'spacefill';

/** How a chain is drawn. `color` is '#RRGGBB', or null for the family default. */
export interface ChainStyle {
  representation: ChainRepr;
  color: string | null;
}

export interface ShownResidues {
  id: string;
  auth_asym_id: string;
  start: number;
  end: number;
  representation: ChainRepr;
  // Set form (styleResidues): a residue list and/or residue names instead of a
  // plain range; start/end then hold the extent of the list.
  auth_seq_ids?: number[];
  residue_names?: string[];
  color?: string;   // "#RRGGBB"; absent = the chain's colour
  label?: string;   // what the set is, in words ("LYS in the TA1 site")
  count?: number;   // residues drawn
  // Set on a set drawn on an ALIGNED chain: that aligned structure's id. Then
  // auth_asym_id is the chain's letter in its own entry, not in the primary one.
  aligned_id?: string;
}

/** What differs from the default view, as plain data. Sent to the assistant
 *  with each question so "the other chain" or "undo that" has a referent. */
export interface AssistantViewState {
  hidden_chains: string[];
  hidden_ligands: string[];
  styled_chains: Record<string, ChainStyle>;
  shown_residues: ShownResidues[];
  spin: boolean;
  can_undo: boolean;
}

interface ViewSnapshot {
  visibility: Record<string, boolean>;
  /** Aligned structure id to whether its eye was on. */
  alignedVisible: Record<string, boolean>;
  chainStyles: [string, ChainStyle][];
  shownResidues: ShownResidues[];
  spinning: boolean;
  camera: Camera.Snapshot | null;
}

const DEFAULT_CHAIN_STYLE: ChainStyle = { representation: 'cartoon', color: null };
const UNDO_DEPTH = 20;
// A molecular surface for every chain of a large assembly can freeze the tab;
// past this many chains in one change the cheaper gaussian surface is used.
const CHEAP_SURFACE_ABOVE = 6;

export function molstarRepr(r: ChainRepr, cheapSurface: boolean): { type: string; typeParams: Record<string, unknown> } {
  // ignoreLight keeps every type in the flat, outlined style of the cartoon.
  switch (r) {
    case 'surface':
      return { type: cheapSurface ? 'gaussian-surface' : 'molecular-surface', typeParams: { ignoreLight: true } };
    case 'ball_and_stick':
      return { type: 'ball-and-stick', typeParams: flatBallAndStickParams(0.2) };
    case 'spacefill':
      return { type: 'spacefill', typeParams: { ignoreLight: true } };
    default:
      return { type: 'cartoon', typeParams: { ignoreLight: true } };
  }
}

export class MolstarInstance {
  // Track active window mask so we can re-apply after colorscheme changes
  private activeWindowMask: {
    chainId: string;
    visibleAuthSeqIds: number[];
    pinnedAuthSeqIds: number[];
  } | null = null;


  private labelManager: LabelManager | null = null;
  private activeAlignedWindowMasks: Map<string, {
    targetChainId: string;
    alignedStructureId: string;
    sourceChainId: string;
    visibleAuthSeqIds: number[];
    pinnedAuthSeqIds: number[];
  }> = new Map();

  // In-flight `loadAlignedStructure` calls keyed by alignedId. Concurrent callers
  // for the same id join the same promise instead of racing. The Redux-based
  // `selectIsChainAligned` guards at call sites don't help here: the second call
  // can fire before the first call's `addAlignedStructure` dispatch lands,
  // producing two parallel Molstar subtrees and an orphan cartoon that
  // `setAlignedStructureVisible` can't reach (it only holds the ref of the most
  // recent Redux-registered subtree).
  private inFlightAlignedLoads: Map<string, Promise<string | null>> = new Map();

  // Entity-hover Loci cache. highlightChains() over a huge structure (dozens of
  // copies) compiles+runs a MolScript query against the whole structure; cache
  // the result per chain-id set so repeat hovers are free. Self-invalidates when
  // the underlying structure object changes (reload).
  private hoverLociCache: Map<string, StructureElement.Loci | null> = new Map();
  private hoverLociCacheStructure: Structure | null = null;

  // Active binding-site representation refs. focusLigandBindingSite() builds
  // up to three Molstar components (ligand B&S, pocket B&S per chain,
  // interactions layer) and we track their refs so the next call (or an
  // explicit clear) can remove them.
  private bindingSiteRefs: string[] = [];
  private bindingSiteLabelKey: string | null = null;
  private activeBindingSiteKey: string | null = null;
  // The display-only shell around the open ligand (setLigandShell).
  private ligandShellRef: string | null = null;
  // Per chain, the ligand components in typed contact with it (setBoundLigands). Expert mode
  // shows these for its chain and nothing else; null until the entry's profile is known.
  private boundLigandsByChain: Record<string, Set<string>> | null = null;

  // Active chain-interface representation refs (focusChainInterface()).
  private chainInterfaceRefs: string[] = [];

  constructor(
    public readonly id: MolstarInstanceId,
    public readonly viewer: MolstarViewer,
    private dispatch: AppDispatch,
    private getState: () => RootState
  ) { }

  // ============================================================
  // State Access
  // ============================================================

  private focusColorOverrideSetup = false;

  // Assistant-driven view state. Only chains that differ from the default are
  // in chainStyles. All of it is dropped when the structure is cleared.
  private chainStyles: Map<string, ChainStyle> = new Map();
  private shownResidues: Map<string, ShownResidues & { ref: string }> = new Map();
  // The annotation paint now on the primary structure (applyColorscheme), kept so
  // a residue set drawn afterwards can carry the same paint as its chain.
  private activeColorings: ResidueColoring[] = [];

  // ── The tiled 3D view (components/molstar/tiles) ──
  // While it is on, each aligned chain is drawn in a viewer of its own and hidden here; this
  // viewer keeps the active chain. The bus is what the aligned-chain methods below forward to.
  tileBus: TileBus | null = null;
  // The matrix that put each aligned chain onto the active one, so a tile can draw it in this
  // viewer's frame; and the paint last asked for, to hand to a tile and to restore on the way back.
  private alignedTransforms = new Map<string, Mat4>();
  private lastAlignedColorings = new Map<string, ResidueColoring[]>();
  private spinning = false;
  private undoStack: ViewSnapshot[] = [];
  // Chains and ligands that isolateResidues() hid, so resetView() can show them
  // again in expert view, where it otherwise leaves visibility alone.
  private isolationHid: Set<string> = new Set();
  private get instanceState() {
    return this.getState().molstarInstances.instances[this.id];
  }

  private get loadedStructure(): string | null {
    return this.instanceState.loadedStructure;
  }

  private get viewMode(): ViewMode {
    return this.instanceState.viewMode;
  }

  private get activeMonomerChainId(): string | null {
    return this.instanceState.activeMonomerChainId;
  }

  private getComponent(key: string): Component | undefined {
    return this.instanceState.components[key];
  }

  private getMonomerChainState(chainId: string) {
    return this.instanceState.monomerChainStates[chainId];
  }

  private getChainFamily(chainId: string): string | undefined {
    return this.instanceState.tubulinClassification?.[chainId];
  }

  private async applyStylizedLighting() {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    plugin.managers.structure.component.setOptions({
      ...plugin.managers.structure.component.state.options,
      ignoreLight: true,
    });

    if (plugin.canvas3d) {
      plugin.canvas3d.setProps({
        postprocessing: STYLIZED_POSTPROCESSING,
        renderer: { pickingAlphaThreshold: 0.1 },
      });
    }
  }
  private ensureLabelManager(): LabelManager | null {
    if (this.labelManager) return this.labelManager;
    const plugin = this.viewer.ctx;
    if (!plugin) return null;
    this.labelManager = new LabelManager(plugin);
    return this.labelManager;
  }

  removeExplorerLabel(key: string): void {
  this.labelManager?.removePersistent(key);
}

removeAllExplorerLabels(): void {
  this.labelManager?.removeAllPersistent();
}
/**
 * Show a 3D label on the component identified by key (chainId for polymers,
 * uniqueKey for ligands). Call with null to hide.
 */
// In MolstarInstance.ts — replace the label-related methods:

async showComponentLabel(componentKey: string | null): Promise<void> {
  const mgr = this.ensureLabelManager();
  if (!mgr) return;

  if (!componentKey) {
    mgr.hideHover();
    return;
  }

  const component = this.getComponent(componentKey);
  if (!component) { mgr.hideHover(); return; }

  const structure = this.viewer.getStructureFromRef(component.ref);
  if (!structure) { mgr.hideHover(); return; }

  const loci = structureToLoci(structure);
  const text = this.componentLabelText(componentKey, component);
  const color = this.componentColor(component);
  await mgr.showHover(loci, text, color);
}

async addComponentExplorerLabel(componentKey: string, labelKey: string, text: string): Promise<void> {
  const mgr = this.ensureLabelManager();
  if (!mgr) return;

  const component = this.getComponent(componentKey);
  if (!component) return;

  const structure = this.viewer.getStructureFromRef(component.ref);
  if (!structure) return;

  const loci = structureToLoci(structure);
  const color = this.componentColor(component);
  await mgr.addPersistent(labelKey, loci, text, color);
}

async addExplorerLabel(
  key: string,
  loci: import('molstar/lib/mol-model/structure').StructureElement.Loci,
  text: string,
  accentColor?: Color,
  paramOverrides?: Record<string, any>
): Promise<void> {
  const mgr = this.ensureLabelManager();
  if (!mgr) return;
  await mgr.addPersistent(key, loci, text, accentColor, paramOverrides);
}

private componentColor(component: Component): Color {
  const ghost = this.instanceState.ghostMode;
  if (isPolymerComponent(component)) {
    const family = this.getChainFamily(component.chainId);
    return ghost ? getMolstarGhostColor(family) : getMolstarColorForFamily(family);
  }
  if (isLigandComponent(component)) {
    return getMolstarLigandColor(component.compId);
  }
  return Color(0x888888);
}

hideComponentLabel(): void {
  this.labelManager?.hideHover();
}

/**
 * Transient 3D label for an arbitrary residue selection — styled like the
 * component hover labels. Used by the assistant's ephemeral entity highlights
 * (hover a residue/range/pocket/region → label shows; mouse-out → hideHoverLabel).
 */
async showResiduesLabel(chainId: string, authSeqIds: number[], text: string, color?: Color): Promise<void> {
  const mgr = this.ensureLabelManager();
  const structure = this.viewer.getCurrentStructure();
  if (!mgr || !structure || !authSeqIds.length) return;
  const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
  if (loci) await mgr.showHover(loci, text, color);
}

hideHoverLabel(): void {
  this.labelManager?.hideHover();
}

private componentLabelText(key: string, component: Component): string {
  if (isPolymerComponent(component)) {
    const family = this.getChainFamily(component.chainId);
    const familyName = family ? formatFamilyShort(family) : '';
    return familyName
      ? `Chain ${component.chainId} \u00B7 ${familyName}`
      : `Chain ${component.chainId}`;
  }
  if (isLigandComponent(component)) {
    return `${component.compId} (${component.authAsymId}:${component.authSeqId})`;
  }
  return key;
}

  // ============================================================
  // Repr Helpers -- find and update representation state nodes
  // ============================================================

  /**
   * Find all StructureRepresentation3D cells that are direct or indirect
   * children of a given component ref in the state tree.
   */
  private findReprCells(componentRef: string) {
    const plugin = this.viewer.ctx;
    if (!plugin) return [];
    return plugin.state.data.select(
      StateSelection.Generators
        .byRef(componentRef)
        .subtree()
        .withTransformer(StateTransforms.Representation.StructureRepresentation3D)
    );
  }

  /**
     * Find the hierarchy structure entry that owns a given component ref.
     * Aligned chains live in separate hierarchy structures from the primary.
     */
  private findHierarchyComponentsForRef(componentRef: string) {
    const plugin = this.viewer.ctx;
    if (!plugin) return [];
    const hierarchy = plugin.managers.structure.hierarchy.current;
    for (const struct of hierarchy.structures) {
      for (const comp of struct.components) {
        if (comp.cell.transform.ref === componentRef) {
          return [comp];
        }
      }
    }
    return [];
  }
  highlightAlignedChain(
    targetChainId: string,
    alignedStructureId: string,
    highlight: boolean
  ): void {
    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const structure = this.viewer.getStructureFromRef(aligned.chainComponentRef);
    if (!structure) {
      if (!highlight) this.viewer.highlightLoci(null);
      return;
    }

    if (highlight) {
      this.viewer.highlightLoci(structureToLoci(structure));
    } else {
      this.viewer.highlightLoci(null);
    }
  }

  highlightAlignedResidue(
    targetChainId: string,
    alignedStructureId: string,
    sourceChainId: string,
    authSeqId: number,
    highlight: boolean
  ): void {
    if (this.tileBus) {
      if (highlight) this.tileBus.highlightFrom(alignedStructureId, authSeqId, true);
      else this.tileBus.clearHighlights();
      return;
    }
    if (!highlight) { this.viewer.highlightLoci(null); return; }
    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const structure = this.viewer.getStructureFromRef(aligned.chainComponentRef);
    if (!structure) return;
    const loci = executeQuery(buildResidueQuery(sourceChainId, authSeqId), structure);
    this.viewer.highlightLoci(loci);
  }

  /**
   * Iterate all visible aligned structures for the active chain
   * and return their Redux entries.
   */
  private getActiveAlignedStructures(): AlignedStructure[] {
    const activeChainId = this.activeMonomerChainId;
    if (!activeChainId) return [];
    const chainState = this.getMonomerChainState(activeChainId);
    if (!chainState) return [];
    return Object.values(chainState.alignedStructures).filter(a => a.visible);
  }
  async clearAlignedOverpaint(
    targetChainId: string,
    alignedStructureId: string
  ): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin || this.tileBus) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const components = this.findHierarchyComponentsForRef(aligned.chainComponentRef);
    if (components.length === 0) return;

    // Clear overpaint
    try {
      await setStructureOverpaint(
        plugin, components, -1 as any,
        async (structure) => Structure.toStructureElementLoci(structure)
      );
    } catch (_) { /* ignore */ }

    // Restore ghost transparency
    try {
      await setStructureTransparency(
        plugin, components, 0.75,
        async (structure) => Structure.toStructureElementLoci(structure)
      );
    } catch (_) { /* ignore */ }
  }

  async applyColorschemeToAligned(
    targetChainId: string,
    alignedStructureId: string,
    colorings: ResidueColoring[]
  ): Promise<void> {
    this.lastAlignedColorings.set(alignedStructureId, colorings);
    // Tiled: the chain is drawn in its own viewer and hidden here. Its copy here is left alone
    // (touching a hidden subtree's paint can un-hide it) and brought up to date on the way back.
    if (this.tileBus) {
      this.tileBus.setPaint(alignedStructureId, colorings.map(c => ({ authSeqId: c.authSeqId, color: c.color })));
      return;
    }
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const components = this.findHierarchyComponentsForRef(aligned.chainComponentRef);
    if (components.length === 0) return;

    // When a window mask is active for this aligned chain, transparency is owned
    // entirely by the mask (applyWindowMaskToAligned). Touching transparency here
    // would wipe the mask and force it to be reapplied, causing the "in-range only"
    // mode to thrash Molstar on every toggle. We only update overpaint in that
    // case; the mask is re-asserted separately when the range changes.
    const hasActiveMask = this.activeAlignedWindowMasks.has(alignedStructureId);

    // Always clear existing overpaint first. Without this, sequential toggles can
    // leave stale paint from a prior set of residues that aren't in the current
    // colorings, and the MSA/3D go out of sync. This makes the call idempotent:
    // empty colorings == fully cleared (ghost) aligned chain.
    try {
      await setStructureOverpaint(
        plugin, components, -1 as any,
        async (structure) => Structure.toStructureElementLoci(structure)
      );
      if (!hasActiveMask) {
        await setStructureTransparency(
          plugin, components, 0.75,
          async (structure) => Structure.toStructureElementLoci(structure)
        );
      }
    } catch (err) {
      console.error(`[${this.id}] Failed to clear aligned ${alignedStructureId} overpaint:`, err);
    }

    if (colorings.length === 0) return;

    // Group by color for batch application
    const colorGroups = new Map<number, number[]>();
    for (const c of colorings) {
      const key = c.color as number;
      if (!colorGroups.has(key)) colorGroups.set(key, []);
      colorGroups.get(key)!.push(c.authSeqId);
    }

    for (const [color, authSeqIds] of colorGroups.entries()) {
      const lociGetter = async (structure: Structure) => {
        const loci = executeQuery(
          buildMultiResidueQuery(aligned.sourceChainId, authSeqIds),
          structure
        );
        return loci ?? StructureElement.Loci.none(structure);
      };

      try {
        await setStructureOverpaint(plugin, components, Color(color), lociGetter);
        if (!hasActiveMask) {
          await setStructureTransparency(plugin, components, 0, lociGetter);
        }
      } catch (err) {
        console.error(`[${this.id}] Failed to apply colorscheme to aligned ${alignedStructureId}:`, err);
      }
    }
  }
  async styleAlignedChainAsGhost(
    targetChainId: string,
    alignedStructureId: string,
    family: string
  ): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const ghostColor = getMolstarGhostColor(family);
    const reprCells = this.findReprCells(aligned.chainComponentRef);
    if (reprCells.length === 0) return;

    const builder = plugin.build();
    for (const cell of reprCells) {
      builder.to(cell.transform.ref).update(
        StateTransforms.Representation.StructureRepresentation3D,
        old => ({ ...old, colorTheme: { name: 'uniform', params: { value: ghostColor } } })
      );
    }
    await builder.commit();
  }

  async setStructureGhostColors(enabled: boolean): Promise<void> {
    this.dispatch(setGhostMode({ instanceId: this.id, ghostMode: enabled }));

    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    const components = this.instanceState.components;
    const builder = plugin.build();

    for (const [, component] of Object.entries(components)) {
      if (!isPolymerComponent(component)) continue;

      const family = this.getChainFamily(component.chainId);
      const isAlphaBeta = family === 'tubulin_alpha' || family === 'tubulin_beta';

      const color = this.chainColorOverride(component.chainId) ?? ((enabled && isAlphaBeta)
        ? getMolstarGhostColor(family)
        : getMolstarColorForFamily(family));

      const reprCells = this.findReprCells(component.ref);
      for (const cell of reprCells) {
        builder.to(cell.transform.ref).update(
          StateTransforms.Representation.StructureRepresentation3D,
          old => ({ ...old, colorTheme: { name: 'uniform', params: { value: color } } })
        );
      }
    }

    await builder.commit();

    // Now handle transparency per-component to avoid cross-contamination
    for (const [, component] of Object.entries(components)) {
      if (!isPolymerComponent(component)) continue;

      const family = this.getChainFamily(component.chainId);
      const isAlphaBeta = family === 'tubulin_alpha' || family === 'tubulin_beta';
      const transparency = (enabled && isAlphaBeta) ? STRUCTURE_GHOST_TRANSPARENCY : 0;

      const chainComponents = hierarchy.structures[0].components.filter(
        c => c.cell.transform.ref === component.ref
      );
      if (chainComponents.length === 0) continue;

      try {
        await setStructureTransparency(
          plugin,
          chainComponents,
          transparency,
          async (structure) => {
            const loci = executeQuery(buildChainQuery(component.chainId), structure);
            return loci ?? StructureElement.Loci.none(structure);
          }
        );
      } catch (err) {
        console.error(`[${this.id}] Failed to set transparency for ${component.chainId}:`, err);
      }
    }
    await this.recolorShownResidues();
  }
  /**
   * Apply ghost appearance (very low alpha, muted color) to the active chain's
   * representation when entering monomer view.
   */
  private async applyGhostToChain(chainId: string): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) return;

    const family = this.getChainFamily(chainId);
    const ghostColor = getMolstarGhostColor(family);
    const reprCells = this.findReprCells(component.ref);
    if (reprCells.length === 0) return;

    const builder = plugin.build();
    for (const cell of reprCells) {
      builder.to(cell.transform.ref).update(
        StateTransforms.Representation.StructureRepresentation3D,
        old => ({ ...old, colorTheme: { name: 'uniform', params: { value: ghostColor } } })
      );
    }
    await builder.commit();

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    // Scope to only this chain's component -- prevents ligand textures being touched
    const chainComponents = hierarchy.structures[0].components.filter(
      c => c.cell.transform.ref === component.ref
    );
    if (chainComponents.length === 0) return;

    await setStructureTransparency(
      plugin,
      chainComponents,
      0.75,  // ta=0.25, safely above uPickingAlphaThreshold
      async (structure) => {
        const loci = executeQuery(buildChainQuery(chainId), structure);
        return loci ?? StructureElement.Loci.none(structure);
      }
    );
  }

  private async restoreChainAppearance(chainId: string): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) return;

    const family = this.getChainFamily(chainId);
    const ghost = this.instanceState.ghostMode;
    const isAlphaBeta = family === 'tubulin_alpha' || family === 'tubulin_beta';
    const originalColor = this.chainColorOverride(chainId) ?? ((ghost && isAlphaBeta)
      ? getMolstarGhostColor(family)
      : getMolstarColorForFamily(family));
    const reprCells = this.findReprCells(component.ref);
    if (reprCells.length === 0) return;

    const builder = plugin.build();
    for (const cell of reprCells) {
      builder.to(cell.transform.ref).update(
        StateTransforms.Representation.StructureRepresentation3D,
        old => ({ ...old, colorTheme: { name: 'uniform', params: { value: originalColor } } })
      );
    }
    await builder.commit();

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    const chainComponents = hierarchy.structures[0].components.filter(
      c => c.cell.transform.ref === component.ref
    );
    if (chainComponents.length === 0) return;

    const transparency = (ghost && isAlphaBeta) ? STRUCTURE_GHOST_TRANSPARENCY : 0;
    await setStructureTransparency(
      plugin,
      chainComponents,
      transparency,
      async (structure) => {
        const loci = executeQuery(buildChainQuery(chainId), structure);
        return loci ?? StructureElement.Loci.none(structure);
      }
    );
  }




  /**
   * Hide ligands that have no atoms within LIGAND_PROXIMITY_RADIUS of the
   * active chain. Shows all ligands that are nearby.
   *
   * Uses molstar's surroundings query to compute the neighborhood, then
   * checks each ligand's loci for intersection via OrderedSet index lookup.
   */
  private filterLigandsForChain(chainId: string): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;

    // The profile is known: a ligand comes along only if it is bound to this chain (a typed
    // contact). A toggle made on a ligand that is not bound to it is dropped, so nothing
    // switched on elsewhere stays in view with no row to switch it off; a toggle on a bound
    // ligand is kept.
    if (this.boundLigandsByChain) {
      const bound = this.boundLigandsByChain[chainId];
      const overrides = this.instanceState.userLigandVisibility ?? {};
      for (const [key, component] of Object.entries(this.instanceState.components)) {
        if (!isLigandComponent(component)) continue;
        const isBound = bound?.has(key) ?? false;
        if (!isBound && key in overrides) {
          this.dispatch(clearUserLigandVisibility({ instanceId: this.id, componentKey: key }));
        }
        const visible = isBound ? (key in overrides ? overrides[key] : true) : false;
        this.viewer.setSubtreeVisibility(component.ref, visible);
        this.dispatch(setComponentVisibility({ instanceId: this.id, componentKey: key, visible }));
      }
      return;
    }

    const surroundingsExpr = buildSurroundingsQuery(
      buildChainQuery(chainId),
      LIGAND_PROXIMITY_RADIUS
    );
    const surroundingsLoci = executeQuery(surroundingsExpr, structure);

    // Build a fast-lookup map: unitId -> Set of UnitIndex values in neighborhood
    const nearbyByUnit = new Map<number, Set<number>>();
    if (surroundingsLoci) {
      for (const { unit, indices } of surroundingsLoci.elements) {
        const set = new Set<number>();
        OrderedSet.forEach(indices, idx => set.add(idx));
        nearbyByUnit.set(unit.id, set);
      }
    }

    const userOverrides = this.instanceState.userLigandVisibility ?? {};

    for (const [key, component] of Object.entries(this.instanceState.components)) {
      if (!isLigandComponent(component)) continue;

      let isNear = false;

      if (nearbyByUnit.size > 0) {
        const ligandLoci = executeQuery(buildLigandQuery(component), structure);
        if (ligandLoci) {
          outer: for (const { unit, indices } of ligandLoci.elements) {
            const unitSet = nearbyByUnit.get(unit.id);
            if (!unitSet) continue;
            OrderedSet.forEach(indices, idx => {
              if (unitSet.has(idx)) isNear = true;
            });
            if (isNear) break outer;
          }
        }
      }

      // An explicit user toggle wins over the geometry default so visibility
      // persists across chain switches; untouched ligands follow proximity.
      const finalVisible = key in userOverrides ? userOverrides[key] : isNear;

      this.viewer.setSubtreeVisibility(component.ref, finalVisible);
      this.dispatch(
        setComponentVisibility({
          instanceId: this.id,
          componentKey: key,
          visible: finalVisible,
        })
      );
    }
  }




  /**
   * Which ligand components are in typed contact with which chain, from the entry's profile
   * (component key: `compId_chainId_seqId`). Expert mode uses it to decide what comes along;
   * until it is set, proximity decides.
   */
  setBoundLigands(byChain: Record<string, string[]> | null): void {
    this.boundLigandsByChain = byChain
      ? Object.fromEntries(Object.entries(byChain).map(([chainId, keys]) => [chainId, new Set(keys)]))
      : null;
    const active = this.activeMonomerChainId;
    if (active && this.instanceState?.viewMode === 'monomer') this.filterLigandsForChain(active);
  }

  private setupFocusColorOverride(): void {
    if (this.focusColorOverrideSetup) return;
    const plugin = this.viewer.ctx;
    if (!plugin) return;
    this.focusColorOverrideSetup = true;

    plugin.managers.structure.focus.behaviors.current.subscribe(async (entry) => {
      if (!entry) return;
      // StructureFocusRepresentationBehavior doesn't await its own async work,
      // so we yield to let it finish building the SurrSel/SurrRepr nodes.
      await new Promise<void>(r => setTimeout(r, 50));
      await this.colorFocusSurroundings();
    });
  }

  private async colorFocusSurroundings(): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    // The focus behavior tags its surroundings selection component with this string.
    const surrComponents = hierarchy.structures[0].components.filter(c =>
      (c.cell.transform.tags ?? []).includes('structure-focus-surr-sel')
    );
    if (surrComponents.length === 0) return;

    const surrStructure = surrComponents[0].cell.obj?.data as Structure | undefined;
    if (!surrStructure) return;

    // Collect which chains ended up in the surroundings.
    const chainsInSurroundings = new Set<string>();
    for (const unit of surrStructure.units) {
      const loc = StructureElement.Location.create(surrStructure, unit, unit.elements[0]);
      chainsInSurroundings.add(StructureProperties.chain.auth_asym_id(loc));
    }

    // Overpaint each chain with its family color.
    for (const chainId of chainsInSurroundings) {
      const family = this.getChainFamily(chainId);

const color = getMolstarGhostColor(family);

      await setStructureOverpaint(
        plugin,
        surrComponents,
        color,
        async (structure) => {
          const loci = executeQuery(buildChainQuery(chainId), structure);
          return loci ?? StructureElement.Loci.none(structure);
        }
      );
    }
  }


  // ============================================================
  // Structure Loading
  // ============================================================

  async loadStructure(pdbId: string, classification: TubulinClassification, chainFilter?: string[]): Promise<boolean> {
    try {
      await this.clearCurrentStructure();

      const source = await rcsbModelSource(pdbId);
      const structureRef = await this.viewer.loadFromUrl(source.url, source.isBinary, pdbId.toUpperCase());

      if (!this.viewer.ctx) throw new Error('Viewer not initialized');

      const result = await this.viewer.ctx.builders.structure.representation.applyPreset(
        structureRef,
        'tubulin-split-preset-computed-res',
        {
          pdbId: pdbId.toUpperCase(),
          tubulinClassification: classification,
          chainFilter: chainFilter ?? null,
        }
      );

      const components = this.extractComponentsFromPreset(pdbId.toUpperCase(), result);

      this.dispatch(
        setLoadedStructure({
          instanceId: this.id,
          pdbId: pdbId.toUpperCase(),
          structureRef: structureRef.ref,
          tubulinClassification: classification,  // stored for later use by ghost methods
        })
      );

      this.dispatch(registerComponents({ instanceId: this.id, components }));

      await this.applyStylizedLighting();
      this.setupFocusColorOverride();
      return true;
    } catch (error) {
      console.error(`[${this.id}] Failed to load structure:`, error);
      return false;
    }
  }

  private extractComponentsFromPreset(pdbId: string, presetResult: any): Component[] {
    const components: Component[] = [];
    const { objects_polymer, objects_ligand } = presetResult || {};

    if (objects_polymer) {
      for (const [chainId, data] of Object.entries(objects_polymer)) {
        components.push({ type: 'polymer', pdbId, ref: (data as any).ref, chainId });
      }
    }

    if (objects_ligand) {
      for (const [uniqueKey, data] of Object.entries(objects_ligand)) {
        const [compId, authAsymId, authSeqIdStr] = uniqueKey.split('_');
        components.push({
          type: 'ligand',
          pdbId,
          ref: (data as any).ref,
          uniqueKey,
          compId,
          authAsymId,
          authSeqId: parseInt(authSeqIdStr, 10),
        });
      }
    }

    return components;
  }

  // ============================================================
  // View Mode Switching
  // ============================================================

  async enterMonomerView(chainId: string): Promise<void> {
    this.undoStack = [];
    this.isolationHid.clear();
    // Expert mode requires a populated MSA, which only exists for families with
    // an alignment (alpha/beta tubulin). Block other families here as a backstop
    // so no entry path (URL deep-link, assistant, stray sidebar) can open an
    // empty MSA. UI controls disable + disclaim this ahead of time.
    if (!isAlignableFamily(this.getChainFamily(chainId))) {
      console.warn(`[${this.id}] expert view blocked for chain ${chainId} (family ${this.getChainFamily(chainId) ?? 'unknown'}): no MSA alignment available`);
      return;
    }

    // Clear any lingering focus/selection from structure mode
    this.viewer.clearFocus();
    this.viewer.clearSelection();

    const components = this.instanceState.components;

    // Hide all polymer chains except the target
    for (const [key, component] of Object.entries(components)) {
      if (isPolymerComponent(component)) {
        const shouldShow = key === chainId;
        this.viewer.setSubtreeVisibility(component.ref, shouldShow);
        this.dispatch(
          setComponentVisibility({ instanceId: this.id, componentKey: key, visible: shouldShow })
        );
      }
    }

    // Show/hide aligned structures per chain
    for (const [otherChainId, chainState] of Object.entries(this.instanceState.monomerChainStates)) {
      for (const aligned of Object.values(chainState.alignedStructures)) {
        const show = otherChainId === chainId && aligned.visible && !this.tileBus;
        this.viewer.setSubtreeVisibility(aligned.parentRef, show);
      }
    }

    // Ghost the active chain's cartoon
    await this.applyGhostToChain(chainId);

    // Hide ligands that are geometrically far from this chain
    this.filterLigandsForChain(chainId);

    this.dispatch(setViewMode({ instanceId: this.id, viewMode: 'monomer', activeChainId: chainId }));

    this.focusChain(chainId);
  }

  async exitMonomerView(): Promise<void> {
    this.undoStack = [];
    this.isolationHid.clear();
    const previousChainId = this.activeMonomerChainId;

    // Restore ghost chain's original appearance before showing everything
    if (previousChainId) {
      await this.restoreChainAppearance(previousChainId);
    }

    // Show all components
    for (const [key, component] of Object.entries(this.instanceState.components)) {
      this.viewer.setSubtreeVisibility(component.ref, true);
      this.dispatch(
        setComponentVisibility({ instanceId: this.id, componentKey: key, visible: true })
      );
    }

    // Hide all aligned structures (they only belong in monomer view)
    for (const chainState of Object.values(this.instanceState.monomerChainStates)) {
      for (const aligned of Object.values(chainState.alignedStructures)) {
        this.viewer.setSubtreeVisibility(aligned.parentRef, false);
      }
    }

    this.dispatch(setViewMode({ instanceId: this.id, viewMode: 'structure', activeChainId: null }));

    // Reapply ghost colors to all chains if ghost mode is on
    if (this.instanceState.ghostMode) {
      await this.setStructureGhostColors(true);
    }

    this.viewer.clearFocus();
  }

  async switchMonomerChain(newChainId: string): Promise<void> {
    this.undoStack = [];
    this.isolationHid.clear();
    const currentChainId = this.activeMonomerChainId;
    if (currentChainId === newChainId) return;

    // Same MSA-availability guard as enterMonomerView: only switch to a chain
    // whose family has an alignment, so the bottom panel never goes empty.
    if (!isAlignableFamily(this.getChainFamily(newChainId))) {
      console.warn(`[${this.id}] chain switch blocked for ${newChainId} (family ${this.getChainFamily(newChainId) ?? 'unknown'}): no MSA alignment available`);
      return;
    }

    // Restore the outgoing chain's appearance
    if (currentChainId) {
      await this.restoreChainAppearance(currentChainId);
    }

    const components = this.instanceState.components;

    for (const [key, component] of Object.entries(components)) {
      if (isPolymerComponent(component)) {
        const shouldShow = key === newChainId;
        this.viewer.setSubtreeVisibility(component.ref, shouldShow);
        this.dispatch(
          setComponentVisibility({ instanceId: this.id, componentKey: key, visible: shouldShow })
        );
      }
    }

    // Aligned structures: hide every aligned chain belonging to any *other*
    // monomer chain (not just the previous one) — otherwise navigating through
    // multiple chains can leave phantom subtrees from intermediate chains
    // floating in 3D. Then re-show the visible ones for the new chain.
    for (const [chId, chainState] of Object.entries(this.instanceState.monomerChainStates)) {
      if (chId === newChainId) continue;
      for (const aligned of Object.values(chainState.alignedStructures)) {
        this.viewer.setSubtreeVisibility(aligned.parentRef, false);
      }
    }
    const newState = this.getMonomerChainState(newChainId);
    if (newState) {
      for (const aligned of Object.values(newState.alignedStructures)) {
        if (aligned.visible && !this.tileBus) this.viewer.setSubtreeVisibility(aligned.parentRef, true);
      }
    }

    // Ghost the incoming chain
    await this.applyGhostToChain(newChainId);
    this.filterLigandsForChain(newChainId);

    this.dispatch(setViewMode({ instanceId: this.id, viewMode: 'monomer', activeChainId: newChainId }));
    this.focusChain(newChainId);
  }

  // ============================================================
  // The rest of the methods are unchanged from the original.
  // (aligned structure ops, visibility, highlight, focus,
  //  colorscheme, sequence, cleanup)
  // ============================================================

  async loadAlignedStructure(
    targetChainId: string,
    sourcePdbId: string,
    sourceChainId: string,
    family?: string,
  ): Promise<string | null> {
    const plugin = this.viewer.ctx;
    if (!plugin) return null;

    const alignedId = `${sourcePdbId}_${sourceChainId}_on_${targetChainId}`;

    // Join any in-flight load for this id. Covers the race window where a
    // caller fires while a prior call for the same id is mid-flight (before
    // Redux has received addAlignedStructure). Without this, parallel pipelines
    // both slip past the Redux-based selectIsChainAligned guard at call sites,
    // and the first pipeline's Molstar subtree becomes an orphan — an extra
    // cartoon that can never be hidden because Redux only holds the refs of
    // the second (winning) subtree.
    const inFlight = this.inFlightAlignedLoads.get(alignedId);
    if (inFlight) return inFlight;
    const loadPromise = this.doLoadAlignedStructure(targetChainId, sourcePdbId, sourceChainId, family, alignedId);
    this.inFlightAlignedLoads.set(alignedId, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.inFlightAlignedLoads.delete(alignedId);
    }
  }

  private async doLoadAlignedStructure(
    targetChainId: string,
    sourcePdbId: string,
    sourceChainId: string,
    family: string | undefined,
    alignedId: string,
  ): Promise<string | null> {
    const plugin = this.viewer.ctx;
    if (!plugin) return null;

    // If an entry for this id already exists in Redux (e.g. a sequential second
    // add after the first completed), tear it down before rebuilding. Concurrent
    // second calls are handled by the in-flight dedup in loadAlignedStructure.
    if (this.getMonomerChainState(targetChainId)?.alignedStructures[alignedId]) {
      await this.removeAlignedStructureById(targetChainId, alignedId);
    }

    let fullStructure: Awaited<ReturnType<typeof plugin.builders.structure.createStructure>> | null = null;
    try {
      const source = await rcsbModelSource(sourcePdbId);
      const data = await plugin.builders.data.download({ ...source, label: sourcePdbId });
      const trajectory = await plugin.builders.structure.parseTrajectory(data, 'mmcif');
      const model = await plugin.builders.structure.createModel(trajectory);
      fullStructure = await plugin.builders.structure.createStructure(model);
      console.debug(`[${this.id}][align ${alignedId}] fullStructure.ref=${fullStructure.ref}`);

      const structureCell = StateObjectRef.resolveAndCheck(plugin.state.data, fullStructure);
      if (!structureCell) throw new Error('Could not resolve structure cell');

      const chainComponent = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureCell,
        MS.struct.generator.atomGroups({
          'chain-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), sourceChainId]),
        }),
        `aligned_${alignedId}`,
        { label: `${sourcePdbId} Chain ${sourceChainId}` }
      );

      const _cc = chainComponent as any;
      console.debug(
        `[${this.id}][align ${alignedId}] chainComponent.ref=${_cc?.ref}`,
        `elementCount=${_cc?.data?.elementCount}`,
        `sourceChainId=${sourceChainId}`
      );

      if (!chainComponent) throw new Error(`Chain ${sourceChainId} not found in ${sourcePdbId}`);
      const elementCount = (chainComponent as any).data?.elementCount ?? 0;
      if (elementCount === 0) {
        await plugin.build().delete(fullStructure.ref).commit();
        throw new Error(
          `Chain ${sourceChainId} produced empty selection in ${sourcePdbId} (auth_asym_id match failed)`
        );
      }

      const targetComponent = this.getComponent(targetChainId);
      if (!targetComponent || !isPolymerComponent(targetComponent)) {
        throw new Error(`Target chain ${targetChainId} not found`);
      }

      const targetStructure = this.viewer.getStructureFromRef(targetComponent.ref);
      const mobileStructure = chainComponent.data;
      if (!targetStructure || !mobileStructure) throw new Error('Could not get structure data');

      const { query: traceQuery } = StructureSelectionQueries.trace;
      const targetTraceLoci = StructureSelection.toLociWithSourceUnits(
        traceQuery(new QueryContext(targetStructure))
      );
      const mobileTraceLoci = StructureSelection.toLociWithSourceUnits(
        traceQuery(new QueryContext(mobileStructure))
      );

      const results = alignAndSuperpose([targetTraceLoci, mobileTraceLoci]);
      let rmsd: number | null = null;

      if (results.length > 0 && !Number.isNaN(results[0].rmsd)) {
        rmsd = results[0].rmsd;
        this.alignedTransforms.set(alignedId, Mat4.clone(results[0].bTransform));
        await plugin
          .build()
          .to(chainComponent)
          .apply(StateTransforms.Model.TransformStructureConformation, {
            transform: { name: 'matrix' as const, params: { data: results[0].bTransform, transpose: false } },
          })
          .commit();
      }

      // Ghost style: family-colored, semi-transparent.
      // typeParams.ignoreLight matches the primary representation (see preset_structure.tsx)
      // so the aligned chain renders with the same flat/matte look — without it the aligned
      // cartoon picks up Molstar's default lit material and shows specular highlights the
      // primary doesn't have.
      const ghostColor = getMolstarGhostColor(family);
      await plugin.builders.structure.representation.addRepresentation(chainComponent, {
        type: 'cartoon',
        typeParams: { ignoreLight: true },
        color: 'uniform',
        colorParams: { value: ghostColor },
      });

      // Apply ghost transparency to match the primary chain's style
      const alignedComponents = this.findHierarchyComponentsForRef(chainComponent.ref);
      if (alignedComponents.length > 0) {
        await setStructureTransparency(
          plugin, alignedComponents, 0.75,
          async (structure) => Structure.toStructureElementLoci(structure)
        );
      }

      const shouldShow =
        this.viewMode === 'monomer' && this.activeMonomerChainId === targetChainId && !this.tileBus;
      this.viewer.setSubtreeVisibility(chainComponent.ref, shouldShow);

      const alignedStructure: AlignedStructure = {
        id: alignedId,
        sourcePdbId: sourcePdbId.toUpperCase(),
        sourceChainId,
        targetChainId,
        parentRef: fullStructure!.ref,
        chainComponentRef: chainComponent.ref,
        visible: true,
        rmsd,
        family,
      };

      this.dispatch(addAlignedStructure({ instanceId: this.id, targetChainId, alignedStructure }));
      return alignedId;
    } catch (error) {
      console.error(`[${this.id}] Failed to load aligned structure:`, error);
      try {
        if (fullStructure?.ref) {
          await plugin.build().delete(fullStructure.ref).commit();
        }
      } catch (cleanupErr) {
        console.error(`[${this.id}] Cleanup of orphan parent failed:`, cleanupErr);
      }
      return null;
    }
  }

  async removeAlignedStructureById(targetChainId: string, alignedStructureId: string): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    await plugin.build().delete(aligned.parentRef).commit();
    // Its residue sets were nodes under that parent and went with it.
    for (const [key, r] of Array.from(this.shownResidues.entries())) {
      if (r.aligned_id === alignedStructureId) this.shownResidues.delete(key);
    }
    this.alignedTransforms.delete(alignedStructureId);
    this.lastAlignedColorings.delete(alignedStructureId);
    this.dispatch(removeSequence(`${aligned.sourcePdbId}_${aligned.sourceChainId}`));
    this.dispatch(removeAlignedStructure({ instanceId: this.id, targetChainId, alignedStructureId }));
  }


  setChainVisibility(chainId: string, visible: boolean): void {
    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) return;
    this.viewer.setSubtreeVisibility(component.ref, visible);
    this.dispatch(setComponentVisibility({ instanceId: this.id, componentKey: chainId, visible }));
  }

  setLigandVisibility(uniqueKey: string, visible: boolean): void {
    const component = this.getComponent(uniqueKey);
    if (!component || !isLigandComponent(component)) return;
    this.viewer.setSubtreeVisibility(component.ref, visible);
    this.dispatch(setComponentVisibility({ instanceId: this.id, componentKey: uniqueKey, visible }));
    // Record the explicit user intent so the geometry-based proximity filter in
    // filterLigandsForChain() honors it across chain switches (otherwise the
    // ligand pops back on when re-entering / switching the monomer view).
    this.dispatch(setUserLigandVisibility({ instanceId: this.id, componentKey: uniqueKey, visible }));
  }

  setAllChainsVisibility(visible: boolean): void {
    for (const [key, component] of Object.entries(this.instanceState.components)) {
      if (isPolymerComponent(component)) this.setChainVisibility(key, visible);
    }
  }

  isolateChain(chainId: string, keepLigands = true): void {
    for (const [key, component] of Object.entries(this.instanceState.components)) {
      if (isPolymerComponent(component)) this.setChainVisibility(key, key === chainId);
      else if (isLigandComponent(component)) this.setLigandVisibility(key, keepLigands);
    }
  }

  highlightChain(chainId: string, highlight: boolean): void {
    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) {
      if (!highlight) this.viewer.highlightLoci(null);
      return;
    }
    if (!highlight) {
      this.viewer.highlightLoci(null);
      this.dispatch(setComponentHovered({ instanceId: this.id, componentKey: chainId, hovered: false }));
      return;
    }
    const structure = this.viewer.getStructureFromRef(component.ref);
    if (!structure) return;
    this.viewer.highlightLoci(structureToLoci(structure));
    this.dispatch(setComponentHovered({ instanceId: this.id, componentKey: chainId, hovered: true }));
  }

  /**
   * Highlight every given chain at once with a single Loci + single GPU mark.
   * Used for entity-header hover: large structures have dozens of copies of a
   * chain, and one multi-chain query is dramatically cheaper than one
   * highlightChain() call per copy.
   */
  highlightChains(chainIds: string[], highlight: boolean): void {
    if (!highlight || chainIds.length === 0) {
      this.viewer.highlightLoci(null);
      return;
    }
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;

    if (structure !== this.hoverLociCacheStructure) {
      this.hoverLociCache.clear();
      this.hoverLociCacheStructure = structure;
    }
    const key = chainIds.slice().sort().join('|');
    let loci = this.hoverLociCache.get(key);
    if (loci === undefined) {
      loci = executeQuery(buildMultiChainQuery(chainIds), structure);
      this.hoverLociCache.set(key, loci);
    }
    this.viewer.highlightLoci(loci);
  }

  highlightLigand(uniqueKey: string, highlight: boolean): void {
    const component = this.getComponent(uniqueKey);
    if (!component || !isLigandComponent(component)) {
      if (!highlight) this.viewer.highlightLoci(null);
      return;
    }
    if (!highlight) {
      this.viewer.highlightLoci(null);
      this.dispatch(setComponentHovered({ instanceId: this.id, componentKey: uniqueKey, hovered: false }));
      return;
    }
    const structure = this.viewer.getStructureFromRef(component.ref);
    if (!structure) return;
    this.viewer.highlightLoci(structureToLoci(structure));
    this.dispatch(setComponentHovered({ instanceId: this.id, componentKey: uniqueKey, hovered: true }));
  }

  highlightResidue(chainId: string, authSeqId: number, highlight: boolean): void {
    if (!highlight) { this.clearHighlight(); return; }
    this.highlightPrimaryOnly(chainId, authSeqId);
    if (chainId === this.activeMonomerChainId) this.tileBus?.highlightFrom('main', authSeqId, false);
  }

  /** Highlight in this viewer alone (the tile bus calls this; it must not call back into it). */
  highlightPrimaryOnly(chainId: string, authSeqId: number): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueQuery(chainId, authSeqId), structure);
    this.viewer.highlightLoci(loci);
  }

  highlightResidueRange(chainId: string, start: number, end: number, highlight: boolean): void {
    if (!highlight) { this.viewer.highlightLoci(null); return; }
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueQuery(chainId, start, end), structure);
    this.viewer.highlightLoci(loci);
  }

  /** Highlight a discrete set of residues at once (e.g. a whole binding pocket). */
  highlightResidues(chainId: string, authSeqIds: number[], highlight: boolean): void {
    if (!highlight || authSeqIds.length === 0) { this.viewer.highlightLoci(null); return; }
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
    this.viewer.highlightLoci(loci);
  }

  /** Frame the camera on a discrete set of residues (e.g. a binding pocket). */
  focusResidues(chainId: string, authSeqIds: number[]): void {
    if (authSeqIds.length === 0) return;
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
    if (loci) this.viewer.focusLoci(loci);
  }

  /** Add residues of a chain to the selection. To replace it, call viewer.clearSelection() first. */
  selectResidues(chainId: string, authSeqIds: number[]): void {
    if (authSeqIds.length === 0) return;
    this.selectPrimaryOnly(chainId, authSeqIds);
    if (chainId === this.activeMonomerChainId) this.tileBus?.selectFrom('main', authSeqIds);
  }

  /** Select in this viewer alone (the tile bus calls this). */
  selectPrimaryOnly(chainId: string, authSeqIds: number[]): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure || authSeqIds.length === 0) return;
    const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
    if (loci) this.viewer.addToSelection(loci);
  }

  /** Add residues of an aligned chain to the selection. */
  selectAlignedResidues(
    targetChainId: string,
    alignedStructureId: string,
    sourceChainId: string,
    authSeqIds: number[]
  ): void {
    if (authSeqIds.length === 0) return;
    if (this.tileBus) { this.tileBus.selectFrom(alignedStructureId, authSeqIds); return; }
    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;
    const structure = this.viewer.getStructureFromRef(aligned.chainComponentRef);
    if (!structure) return;
    const loci = executeQuery(buildMultiResidueQuery(sourceChainId, authSeqIds), structure);
    if (loci) this.viewer.addToSelection(loci);
  }

  clearHighlight(): void {
    this.tileBus?.clearHighlights('main');
    this.viewer.highlightLoci(null);
  }

  focusChain(chainId: string): void {
    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) return;
    const structure = this.viewer.getStructureFromRef(component.ref);
    if (!structure) return;
    this.viewer.focusLoci(structureToLoci(structure));
  }

  focusLigand(uniqueKey: string): void {
    const component = this.getComponent(uniqueKey);
    if (!component || !isLigandComponent(component)) return;
    const structure = this.viewer.getStructureFromRef(component.ref);
    if (!structure) return;
    const loci = structureToLoci(structure);
    this.viewer.focusLoci(loci);
    this.viewer.setFocusFromLoci(loci);
  }

  /**
   * Clear any binding-site representation built by focusLigandBindingSite().
   * Safe to call when no representation is active.
   */
  async clearBindingSite(): Promise<void> {
    const plugin = this.viewer?.ctx;
    if (plugin) {
      for (const ref of this.bindingSiteRefs) {
        try { await plugin.build().delete(ref).commit(); } catch { /* gone */ }
      }
    }
    this.bindingSiteRefs = [];
    if (this.ligandShellRef) {
      if (plugin) {
        try { await plugin.build().delete(this.ligandShellRef).commit(); } catch { /* gone */ }
      }
      this.ligandShellRef = null;
    }
    if (this.bindingSiteLabelKey) {
      this.removeExplorerLabel(this.bindingSiteLabelKey);
      this.bindingSiteLabelKey = null;
    }
    this.activeBindingSiteKey = null;
  }

  /**
   * Display only: draw the polymer residues within `radius` A of the open ligand as thin grey
   * sticks, or remove them (`radius` null). Mol* computes the set here, on the open structure;
   * it feeds nothing else (not the sequence rows, tracks, filters or the assistant).
   */
  async setLigandShell(uniqueKey: string, radius: number | null): Promise<void> {
    const plugin = this.viewer?.ctx;
    if (!plugin) return;
    if (this.ligandShellRef) {
      try { await plugin.build().delete(this.ligandShellRef).commit(); } catch { /* gone */ }
      this.ligandShellRef = null;
    }
    if (radius == null || !(radius > 0)) return;
    const component = this.getComponent(uniqueKey);
    if (!component || !isLigandComponent(component)) return;
    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    const shellExpr = MS.struct.modifier.intersectBy({
      0: buildSurroundingsQuery(buildLigandQuery(component), radius),
      by: MS.struct.generator.atomGroups({
        'entity-test': MS.core.rel.eq([MS.ammp('entityType'), 'polymer']),
      }),
    });
    const shellComp = await plugin.builders.structure.tryCreateComponentFromExpression(
      hierarchy.structures[0].cell,
      shellExpr,
      `ligand-shell-${uniqueKey}-${radius}`,
      { label: `within ${radius} A of ${component.compId}` },
    );
    if (!shellComp) return;
    this.ligandShellRef = shellComp.ref;
    await plugin.builders.structure.representation.addRepresentation(shellComp, {
      type: 'ball-and-stick',
      color: 'uniform',
      colorParams: { value: Color(0x9aa5b1) },
      typeParams: flatBallAndStickParams(0.07),
    });
  }

  getActiveBindingSiteKey(): string | null {
    return this.activeBindingSiteKey;
  }

  /** Distinct auth_asym_ids of the polymer chains in the loaded structure. */
  private getPolymerChainIds(): string[] {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return [];
    const ids = new Set<string>();
    for (const unit of structure.units) {
      const loc = StructureElement.Location.create(structure, unit, unit.elements[0]);
      if (StructureProperties.entity.type(loc) === 'polymer') {
        ids.add(StructureProperties.chain.auth_asym_id(loc));
      }
    }
    return Array.from(ids);
  }

  /** Clear any chain-interface representation built by focusChainInterface(). */
  async clearChainInterface(): Promise<void> {
    const plugin = this.viewer?.ctx;
    if (plugin) {
      for (const ref of this.chainInterfaceRefs) {
        try { await plugin.build().delete(ref).commit(); } catch { /* gone */ }
      }
    }
    this.chainInterfaceRefs = [];
  }

  /**
   * Draw the real non-covalent contacts between `chainId` and the polymer
   * chains around it, as an ephemeral representation: ball-and-stick on the
   * contacting residues of each chain (ghost-coloured by family) plus a Molstar
   * 'interactions' layer for the bonds. Camera focuses on `chainId`.
   *
   * Works in BOTH easy and expert mode — it reads the loaded assembly directly
   * and needs no MSA / master-index track (unlike AddAnnotationTrack). This is
   * the assistant's "where does <chain> bind" path for a partner that is
   * actually present in the structure (e.g. a MAP like EB on a microtubule).
   *
   * `partnerChainIds` restricts the contacts to those chains; if omitted, every
   * other polymer chain is treated as a potential partner. Returns the bond
   * pairs (for an optional pill UI), or null if nothing was drawn.
   */
  async focusChainInterface(chainId: string, partnerChainIds?: string[]): Promise<BondPairInfo[] | null> {
    const plugin = this.viewer?.ctx;
    const structure = this.viewer.getCurrentStructure();
    if (!plugin || !structure) return null;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return null;
    const structureCell = hierarchy.structures[0].cell;

    await this.clearChainInterface();

    let partners = (partnerChainIds ?? []).filter(c => c && c !== chainId);
    if (partners.length === 0) {
      partners = this.getPolymerChainIds().filter(c => c !== chainId);
    }
    if (partners.length === 0) return null;

    let interactions: any = null;
    try {
      interactions = await computeStructureInteractions(plugin, structure);
    } catch (err) {
      console.warn('[chain-interface] interaction computation failed:', err);
    }
    if (!interactions) return null;

    // Aggregate the focused chain's contacts across every partner.
    const selfResidues = new Set<number>();
    const partnerResidues = new Map<string, Set<number>>();
    const pairs: BondPairInfo[] = [];
    for (const partner of partners) {
      const bonds = extractInterChainBonds(structure, interactions, chainId, partner);
      if (bonds.bondCount === 0) continue;
      bonds.residuesA.forEach(r => selfResidues.add(r));
      let pset = partnerResidues.get(partner);
      if (!pset) { pset = new Set(); partnerResidues.set(partner, pset); }
      bonds.residuesB.forEach(r => pset!.add(r));
      pairs.push(...bonds.pairs);
    }
    if (selfResidues.size === 0) return null;

    const classification = this.instanceState?.tubulinClassification ?? {};
    const exprs: any[] = [];

    // Ball-and-stick for the focused chain's contacting residues.
    const selfQuery = buildMultiResidueQuery(chainId, Array.from(selfResidues));
    exprs.push(selfQuery);
    const selfComp = await plugin.builders.structure.tryCreateComponentFromExpression(
      structureCell, selfQuery, `chain-iface-self-${chainId}`, { label: `Interface (${chainId})` },
    );
    if (selfComp) {
      this.chainInterfaceRefs.push(selfComp.ref);
      await plugin.builders.structure.representation.addRepresentation(selfComp, {
        type: 'ball-and-stick', color: 'uniform',
        colorParams: { value: getMolstarGhostColor(classification[chainId]) },
        typeParams: flatBallAndStickParams(0.15),
      });
    }

    // Ball-and-stick for each partner chain's contacting residues.
    for (const [partner, pset] of partnerResidues) {
      const pQuery = buildMultiResidueQuery(partner, Array.from(pset));
      exprs.push(pQuery);
      const pComp = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureCell, pQuery, `chain-iface-partner-${chainId}-${partner}`, { label: `Interface (${partner})` },
      );
      if (pComp) {
        this.chainInterfaceRefs.push(pComp.ref);
        await plugin.builders.structure.representation.addRepresentation(pComp, {
          type: 'ball-and-stick', color: 'uniform',
          colorParams: { value: getMolstarGhostColor(classification[partner]) },
          typeParams: flatBallAndStickParams(0.15),
        });
      }
    }

    // Dashed interaction lines across all involved residues.
    if (exprs.length > 1) {
      const ifaceExpr = MS.struct.combinator.merge(exprs);
      const ifaceComp = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureCell, ifaceExpr, `chain-iface-interactions-${chainId}`, { label: `${chainId} interactions` },
      );
      if (ifaceComp) {
        this.chainInterfaceRefs.push(ifaceComp.ref);
        try {
          await plugin.builders.structure.representation.addRepresentation(ifaceComp, {
            type: 'interactions', color: 'interaction-type',
          });
        } catch { /* interactions repr unavailable; skip */ }
      }
    }

    if (plugin.canvas3d) {
      plugin.canvas3d.setProps({
        postprocessing: STYLIZED_POSTPROCESSING,
        renderer: { pickingAlphaThreshold: 0.1 },
      });
    }

    // Camera on the focused chain.
    const chainLoci = executeQuery(buildChainQuery(chainId), structure);
    if (chainLoci) {
      this.viewer.clearFocus();
      this.viewer.focusLoci(chainLoci);
    }

    return pairs;
  }

  /**
   * Build a binding-site representation for the ligand identified by
   * uniqueKey: contacting polymer residues as small ball-and-stick (ghost
   * colours by chain family), and a Molstar 'interactions' layer showing
   * the non-covalent bonds between the ligand and those residues. The
   * ligand itself is rendered by the default component already loaded
   * with the structure -- this method ensures that component is visible
   * but does not duplicate it. Camera focuses on the ligand. Calling
   * again with a different ligand replaces the previous representation.
   *
   * `pocket` is the stored set of residues in typed contact with the ligand
   * (the entry's profile); they are the residues drawn, so the 3D view shows
   * what the page and the API list. Without it the residues come from Mol*'s
   * own interaction computation, which is also what is returned.
   */
  async focusLigandBindingSite(
    uniqueKey: string,
    pocket?: Array<{ chainId: string; authSeqId: number }>,
  ): Promise<LigandBondInfo[] | null> {
    const component = this.getComponent(uniqueKey);
    if (!component || !isLigandComponent(component)) return null;

    const plugin = this.viewer?.ctx;
    const structure = this.viewer.getCurrentStructure();
    if (!plugin || !structure) return null;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return null;
    const structureCell = hierarchy.structures[0].cell;

    // Wipe any previous binding-site representation first.
    await this.clearBindingSite();

    // Make sure the default ligand component is visible, since this is the
    // ball-and-stick the user actually sees for the molecule.
    this.setLigandVisibility(uniqueKey, true);

    // Group contacting residues by their chain (a ligand may sit at an interface
    // and touch residues on multiple chains).
    const residuesByChain = new Map<string, Set<number>>();
    let liveContacts: LigandBondInfo[] = [];
    if (pocket) {
      for (const r of pocket) {
        let set = residuesByChain.get(r.chainId);
        if (!set) { set = new Set(); residuesByChain.set(r.chainId, set); }
        set.add(r.authSeqId);
      }
    } else {
      // No stored contacts given: Mol*'s own computation. This can be slow for huge
      // structures; suppress failures so a stale interaction graph never crashes the UI.
      let interactions: any = null;
      try {
        interactions = await computeStructureInteractions(plugin, structure);
      } catch (err) {
        console.warn('[binding-site] interaction computation failed:', err);
      }
      if (interactions) {
        liveContacts = extractLigandBonds(structure, interactions, component.compId, component.authAsymId, component.authSeqId).contacts;
      }
      for (const c of liveContacts) {
        let set = residuesByChain.get(c.residue.chainId);
        if (!set) { set = new Set(); residuesByChain.set(c.residue.chainId, set); }
        set.add(c.residue.authSeqId);
      }
    }

    // Ligand-residue selection expression — used in the iface merge below.
    const ligandExpr = MS.struct.generator.atomGroups({
      'residue-test': MS.core.logic.and([
        MS.core.rel.eq([MS.ammp('auth_comp_id'), component.compId]),
        MS.core.rel.eq([MS.ammp('auth_asym_id'), component.authAsymId]),
        MS.core.rel.eq([MS.ammp('auth_seq_id'), component.authSeqId]),
      ]),
    });

    // Per-chain pocket ball-and-stick (smaller spheres, ghost-colored by family).
    const classification = this.instanceState?.tubulinClassification ?? {};
    const pocketExprs: any[] = [];
    for (const [chainId, residueSet] of residuesByChain) {
      const residueArr = Array.from(residueSet);
      const pocketQuery = buildMultiResidueQuery(chainId, residueArr);
      pocketExprs.push(pocketQuery);
      const ghostColor = getMolstarGhostColor(classification[chainId]);
      const pocketComp = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureCell,
        pocketQuery,
        `binding-site-pocket-${uniqueKey}-${chainId}`,
        { label: `${component.compId} pocket (${chainId})` },
      );
      if (pocketComp) {
        this.bindingSiteRefs.push(pocketComp.ref);
        await plugin.builders.structure.representation.addRepresentation(pocketComp, {
          type: 'ball-and-stick',
          color: 'uniform',
          colorParams: { value: ghostColor },
          typeParams: flatBallAndStickParams(0.15),
        });
      }
    }

    // Interaction lines (auto-colored by bond type). Skip if no contacts found.
    if (pocketExprs.length > 0) {
      const ifaceExpr = MS.struct.combinator.merge([ligandExpr, ...pocketExprs]);
      const ifaceComp = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureCell,
        ifaceExpr,
        `binding-site-iface-${uniqueKey}`,
        { label: `${component.compId} interactions` },
      );
      if (ifaceComp) {
        this.bindingSiteRefs.push(ifaceComp.ref);
        try {
          await plugin.builders.structure.representation.addRepresentation(ifaceComp, {
            type: 'interactions',
            color: 'interaction-type',
          });
        } catch { /* interactions repr unavailable; skip */ }
      }
    }

    // Stylized rendering (outline + AO) for the demo-like look.
    if (plugin.canvas3d) {
      plugin.canvas3d.setProps({
        postprocessing: STYLIZED_POSTPROCESSING,
        renderer: { pickingAlphaThreshold: 0.1 },
      });
    }

    // Camera on the ligand (no persistent label — the bond-pill card UI
    // takes that role now).
    const ligandLoci = executeQuery(ligandExpr, structure);
    if (ligandLoci) {
      this.viewer.clearFocus();
      this.viewer.focusLoci(ligandLoci);
    }

    this.activeBindingSiteKey = uniqueKey;
    return liveContacts;
  }

  focusResidue(chainId: string, authSeqId: number): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    // Clear any stale structure focus (e.g. from a previous focusLigand call)
    // so it doesn't interfere with the new camera position
    this.viewer.clearFocus();
    const loci = executeQuery(buildResidueQuery(chainId, authSeqId), structure);
    if (loci) this.viewer.focusLoci(loci);
  }

  /** Get the 3D center position of a residue (average of all atom positions). */
  getResidueCenterPosition(chainId: string, authSeqId: number): [number, number, number] | null {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return null;
    const loci = executeQuery(buildResidueQuery(chainId, authSeqId), structure);
    if (!loci) return null;

    let sumX = 0, sumY = 0, sumZ = 0, count = 0;
    StructureElement.Loci.forEachLocation(loci, (location) => {
      sumX += StructureProperties.atom.x(location);
      sumY += StructureProperties.atom.y(location);
      sumZ += StructureProperties.atom.z(location);
      count++;
    });
    if (count === 0) return null;
    return [sumX / count, sumY / count, sumZ / count];
  }

  triggerNeighborhoodFocus(chainId: string, authSeqId: number): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueQuery(chainId, authSeqId), structure);
    if (!loci) return;
    this.viewer.setFocusFromLoci(loci);
    this.viewer.focusLoci(loci);
  }

  focusResidueRange(chainId: string, start: number, end: number): void {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueQuery(chainId, start, end), structure);
    if (loci) this.viewer.focusLoci(loci);
  }

  clearFocus(): void {
    this.viewer.clearFocus();
  }

  getObservedSequence(chainId: string): ObservedSequenceData | null {
    const structure = this.viewer.getCurrentStructure();
    if (!structure) return null;
    return extractObservedSequence(structure, chainId);
  }

  getSequenceData(chainId: string): SequenceData | null {
    const pdbId = this.loadedStructure;
    if (!pdbId) return null;
    const observed = this.getObservedSequence(chainId);
    if (!observed) return null;
    return { chainId, pdbId, sequence: observed.sequence, name: `${pdbId} Chain ${chainId}`, chainType: 'polymer' };
  }

  getAllChainIds(): string[] {
    return Object.entries(this.instanceState.components)
      .filter(([, c]) => isPolymerComponent(c))
      .map(([key]) => key)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }


  async reapplyWindowMasks(): Promise<void> {
    await this.reapplyPrimaryWindowMask();
    await this.reapplyAlignedWindowMasks();
  }

  async reapplyPrimaryWindowMask(): Promise<void> {
    if (this.activeWindowMask) {
      const { chainId, visibleAuthSeqIds, pinnedAuthSeqIds } = this.activeWindowMask;
      // Temporarily clear stored state to avoid infinite recursion,
      // then restore it after re-application
      this.activeWindowMask = null;
      await this.applyWindowMask(chainId, visibleAuthSeqIds, pinnedAuthSeqIds);
    }
  }

  async reapplyAlignedWindowMasks(): Promise<void> {
    for (const mask of this.activeAlignedWindowMasks.values()) {
      const { targetChainId, alignedStructureId, sourceChainId, visibleAuthSeqIds, pinnedAuthSeqIds } = mask;
      this.activeAlignedWindowMasks.delete(alignedStructureId);
      await this.applyWindowMaskToAligned(targetChainId, alignedStructureId, sourceChainId, visibleAuthSeqIds, pinnedAuthSeqIds);
    }
  }
  async applyColorscheme(
    colorschemeId: string,
    colorings: ResidueColoring[],
    opts: { skipReapplyMasks?: boolean } = {},
  ): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    await this.restoreDefaultColors();
    this.activeColorings = colorings;

    if (colorings.length === 0) {
      this.dispatch(setActiveColorscheme({ instanceId: this.id, colorschemeId: null }));
      return;
    }

    const colorChainGroups = new Map<string, { color: Color; chainId: string; authSeqIds: number[] }>();
    for (const coloring of colorings) {
      const key = `${coloring.color}-${coloring.chainId}`;
      if (!colorChainGroups.has(key)) {
        colorChainGroups.set(key, { color: coloring.color, chainId: coloring.chainId, authSeqIds: [] });
      }
      colorChainGroups.get(key)!.authSeqIds.push(coloring.authSeqId);
    }

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;
    const structureRef = hierarchy.structures[0];

    for (const { color, chainId, authSeqIds } of colorChainGroups.values()) {
      const lociGetter = async (structure: Structure) => {
        const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
        return loci ?? StructureElement.Loci.none(structure);
      };

      try {
        await setStructureOverpaint(plugin, structureRef.components, color, lociGetter);
      } catch (err) {
        console.error(`[${this.id}] Failed to apply overpaint:`, err);
      }

      try {
        await setStructureTransparency(plugin, structureRef.components, 0, lociGetter);
      } catch (err) {
        console.error(`[${this.id}] Failed to clear transparency for annotated residues:`, err);
      }
    }

    this.dispatch(setActiveColorscheme({ instanceId: this.id, colorschemeId }));

    // Re-apply window mask if active -- colorscheme reset clobbered the per-residue transparency.
    // runColorSync passes skipReapplyMasks=true and reapplies once at the end of its pipeline
    // (otherwise every variant/ligand toggle in in-range-only mode would reapply aligned masks
    // mid-sync, only to have applyColorschemeToAligned run right after — redundant work that
    // hangs the browser on any moderately sized structure).
    if (!opts.skipReapplyMasks) {
      await this.reapplyWindowMasks();
    }
  }

  /**
   * Re-color every ligand ball-and-stick representation according to an override map,
   * falling back to the default palette color per ligand compId when no override is present.
   * Always applies — this keeps the visual in sync whether an override was just set OR cleared.
   */
  async applyLigandRepresentationColors(
    ligandOverrides: Record<string, string>,
  ): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;
    const structureRef = hierarchy.structures[0];

    for (const component of Object.values(this.instanceState.components)) {
      if (!isLigandComponent(component)) continue;

      const overrideHex = ligandOverrides[component.compId];
      const effectiveColor = overrideHex
        ? Color(parseInt(overrideHex.replace('#', ''), 16))
        : getMolstarLigandColor(component.compId);

      const lociGetter = async (structure: Structure) => {
        const loci = executeQuery(buildLigandQuery(component), structure);
        return loci ?? StructureElement.Loci.none(structure);
      };

      try {
        await setStructureOverpaint(plugin, structureRef.components, effectiveColor, lociGetter);
      } catch (err) {
        console.error(`[${this.id}] Failed to apply ligand overpaint for ${component.compId}:`, err);
      }
    }
  }

  async restoreDefaultColors(): Promise<void> {
    const previousColorings = this.activeColorings;
    this.activeColorings = [];
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;
    const structureRef = hierarchy.structures[0];

    try {
      await setStructureOverpaint(
        plugin,
        structureRef.components,
        -1 as any,
        async (structure) => Structure.toStructureElementLoci(structure)
      );
    } catch (err) {
      console.error(`[${this.id}] Failed to clear overpaint:`, err);
    }

    // Overview in ghost mode: applyColorscheme made the residues it painted opaque. Hand the
    // ones on ghosted (alpha / beta) chains back to the ghost transparency, or they stay solid
    // after their paint is gone.
    if (this.viewMode !== 'monomer' && this.instanceState.ghostMode && previousColorings.length > 0) {
      const paintedByChain = new Map<string, number[]>();
      for (const c of previousColorings) {
        const family = this.getChainFamily(c.chainId);
        if (family !== 'tubulin_alpha' && family !== 'tubulin_beta') continue;
        const ids = paintedByChain.get(c.chainId) ?? [];
        ids.push(c.authSeqId);
        paintedByChain.set(c.chainId, ids);
      }
      for (const [chainId, authSeqIds] of paintedByChain) {
        try {
          await setStructureTransparency(
            plugin,
            structureRef.components,
            STRUCTURE_GHOST_TRANSPARENCY,
            async (structure) => {
              const loci = executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure);
              return loci ?? StructureElement.Loci.none(structure);
            }
          );
        } catch (err) {
          console.error(`[${this.id}] Failed to restore ghost transparency for ${chainId}:`, err);
        }
      }
    }

    // Only restore ghost transparency if no window mask is active.
    // If a mask IS active, reapplyWindowMasks() will handle transparency.
    const activeChainId = this.activeMonomerChainId;
    if (this.viewMode === 'monomer' && activeChainId && !this.activeWindowMask) {
      const activeComponent = this.getComponent(activeChainId);
      if (activeComponent && isPolymerComponent(activeComponent)) {
        const chainComponents = hierarchy.structures[0].components.filter(
          c => c.cell.transform.ref === activeComponent.ref
        );
        if (chainComponents.length > 0) {
          try {
            await setStructureTransparency(
              plugin,
              chainComponents,
              0.75,
              async (structure) => {
                const loci = executeQuery(buildChainQuery(activeChainId), structure);
                return loci ?? StructureElement.Loci.none(structure);
              }
            );
          } catch (err) {
            console.error(`[${this.id}] Failed to restore ghost transparency:`, err);
          }
        }
      }
    }

    this.dispatch(setActiveColorscheme({ instanceId: this.id, colorschemeId: null }));
  }

  async colorResidues(chainId: string, authSeqIds: number[], color: Color): Promise<void> {
    await this.applyColorscheme('custom', authSeqIds.map(authSeqId => ({ chainId, authSeqId, color })));
  }

  async clearCurrentStructure(): Promise<void> {
  this.labelManager?.dispose();
  this.labelManager = null;
  this.chainStyles.clear();
  this.shownResidues.clear();
  this.undoStack = [];
  this.isolationHid.clear();
  this.viewer.clearFocus();
  await this.viewer.clear();
  this.dispatch(clearInstance(this.id));
}


  // ============================================================
  // Outline mode toggle (for window mask)
  // ============================================================

  private setIncludeTransparent(include: boolean): void {
    const plugin = this.viewer.ctx;
    if (!plugin?.canvas3d) return;

    const current = plugin.canvas3d.props.postprocessing;
    if (current.outline.name !== 'on') return;

    plugin.canvas3d.setProps({
      postprocessing: {
        ...current,
        outline: {
          name: 'on' as const,
          params: {
            ...current.outline.params,
            includeTransparent: include,
          }
        }
      }
    });
  }

  // ============================================================
  // Window mask -- primary chain
  // ============================================================

  async applyWindowMask(chainId: string, visibleAuthSeqIds: number[], pinnedAuthSeqIds: number[] = []): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const component = this.getComponent(chainId);
    if (!component || !isPolymerComponent(component)) return;

    const hierarchy = plugin.managers.structure.hierarchy.current;
    if (hierarchy.structures.length === 0) return;

    const chainComponents = hierarchy.structures[0].components.filter(
      c => c.cell.transform.ref === component.ref
    );
    if (chainComponents.length === 0) return;

    const structure = this.viewer.getCurrentStructure();
    if (!structure) return;

    const observed = extractObservedSequence(structure, chainId);
    if (!observed) return;

    // Store mask state for re-application after colorscheme changes
    this.activeWindowMask = { chainId, visibleAuthSeqIds, pinnedAuthSeqIds };

    this.setIncludeTransparent(false);

    const visibleSet = new Set(visibleAuthSeqIds);
    const outOfRange = observed.authSeqIds.filter(id => !visibleSet.has(id));

    if (outOfRange.length > 0) {
      await setStructureTransparency(
        plugin, chainComponents, 1,
        async (s) => executeQuery(buildMultiResidueQuery(chainId, outOfRange), s)
          ?? StructureElement.Loci.none(s)
      );
    }

    // In range: the same ghost transparency the whole chain has without a mask
    // (applyGhostToChain), so switching "in-range only" on does not turn the
    // chain solid. Annotated residues in range (pinned) are solid, as always.
    if (visibleAuthSeqIds.length > 0) {
      await setStructureTransparency(
        plugin, chainComponents, 0.75,
        async (s) => executeQuery(buildMultiResidueQuery(chainId, visibleAuthSeqIds), s)
          ?? StructureElement.Loci.none(s)
      );
    }

    if (pinnedAuthSeqIds.length > 0) {
      await setStructureTransparency(
        plugin, chainComponents, 0,
        async (s) => executeQuery(buildMultiResidueQuery(chainId, pinnedAuthSeqIds), s)
          ?? StructureElement.Loci.none(s)
      );
    }

    const focusLoci = executeQuery(buildMultiResidueQuery(chainId, visibleAuthSeqIds), structure);
    if (focusLoci) this.viewer.focusLoci(focusLoci);
  }

  async clearWindowMask(chainId: string): Promise<void> {
    this.activeWindowMask = null;
    await this.applyGhostToChain(chainId);
    this.setIncludeTransparent(true);
  }

  // ============================================================
  // Window mask -- aligned chains
  // ============================================================

  async applyWindowMaskToAligned(
    targetChainId: string,
    alignedStructureId: string,
    sourceChainId: string,
    visibleAuthSeqIds: number[],
    pinnedAuthSeqIds: number[] = []
  ): Promise<void> {
    if (this.tileBus) {
      this.activeAlignedWindowMasks.set(alignedStructureId, {
        targetChainId, alignedStructureId, sourceChainId, visibleAuthSeqIds, pinnedAuthSeqIds,
      });
      this.tileBus.setMask(alignedStructureId, { visible: visibleAuthSeqIds, pinned: pinnedAuthSeqIds });
      return;
    }
    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const components = this.findHierarchyComponentsForRef(aligned.chainComponentRef);
    if (components.length === 0) return;

    const cell = plugin.state.data.select(
      StateSelection.Generators.byRef(aligned.chainComponentRef)
    )[0];
    const alignedStructure = cell?.obj?.data as Structure | undefined;
    if (!alignedStructure) return;

    const observed = extractObservedSequence(alignedStructure, sourceChainId);
    if (!observed) return;

    // Store for re-application
    this.activeAlignedWindowMasks.set(alignedStructureId, {
      targetChainId, alignedStructureId, sourceChainId, visibleAuthSeqIds, pinnedAuthSeqIds,
    });

    const visibleSet = new Set(visibleAuthSeqIds);
    const outOfRange = observed.authSeqIds.filter(id => !visibleSet.has(id));

    if (outOfRange.length > 0) {
      await setStructureTransparency(
        plugin, components, 1,
        async (s) => executeQuery(buildMultiResidueQuery(sourceChainId, outOfRange), s)
          ?? StructureElement.Loci.none(s)
      );
    }

    if (visibleAuthSeqIds.length > 0) {
      // 0.75 matches the aligned-chain ghost baseline (see loadAlignedStructure).
      // Using the primary's 0.35 here would visually un-ghost the aligned chain
      // in in-range mode — the user sees "solid beige" instead of a translucent
      // ghost overlay.
      await setStructureTransparency(
        plugin, components, 0.75,
        async (s) => executeQuery(buildMultiResidueQuery(sourceChainId, visibleAuthSeqIds), s)
          ?? StructureElement.Loci.none(s)
      );
    }

    if (pinnedAuthSeqIds.length > 0) {
      await setStructureTransparency(
        plugin, components, 0,
        async (s) => executeQuery(buildMultiResidueQuery(sourceChainId, pinnedAuthSeqIds), s)
          ?? StructureElement.Loci.none(s)
      );
    }
  }

  async clearWindowMaskForAligned(
    targetChainId: string,
    alignedStructureId: string
  ): Promise<void> {
    this.activeAlignedWindowMasks.delete(alignedStructureId);
    if (this.tileBus) { this.tileBus.setMask(alignedStructureId, null); return; }

    const plugin = this.viewer.ctx;
    if (!plugin) return;

    const chainState = this.getMonomerChainState(targetChainId);
    const aligned = chainState?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const components = this.findHierarchyComponentsForRef(aligned.chainComponentRef);
    if (components.length === 0) return;

    await setStructureTransparency(
      plugin, components, 0.75,
      async (structure) => Structure.toStructureElementLoci(structure)
    );
  }


  // ============================================================
  // Tiled 3D view
  // ============================================================

  getAlignedTransform(alignedStructureId: string): Mat4 | null {
    return this.alignedTransforms.get(alignedStructureId) ?? null;
  }

  /** The paint and the in-range mask an aligned chain has now, for a tile that has just loaded. */
  getAlignedLook(alignedStructureId: string): { paint: TilePaint[]; mask: TileMask | null; sets: TileSet[] } {
    const mask = this.activeAlignedWindowMasks.get(alignedStructureId);
    return {
      sets: this.alignedSets(alignedStructureId),
      paint: (this.lastAlignedColorings.get(alignedStructureId) ?? []).map(c => ({ authSeqId: c.authSeqId, color: c.color })),
      mask: mask ? { visible: mask.visibleAuthSeqIds, pinned: mask.pinnedAuthSeqIds } : null,
    };
  }

  /** Turn the tiled view on (a bus) or off (null). On: the aligned chains leave this viewer.
   *  Off: they come back, with the paint and masks they were given meanwhile. */
  async setTileBus(bus: TileBus | null): Promise<void> {
    if (this.tileBus === bus) return;
    this.tileBus = bus;
    this.viewer.onClearSelection = bus ? () => bus.clearSelections() : null;
    const targetChainId = this.activeMonomerChainId;
    const aligned = targetChainId
      ? Object.values(this.getMonomerChainState(targetChainId)?.alignedStructures ?? {})
      : [];
    for (const a of aligned) {
      const show = !bus && a.visible && this.viewMode === 'monomer';
      this.viewer.setSubtreeVisibility(a.parentRef, show);
      this.viewer.setSubtreeVisibility(a.chainComponentRef, show);
    }
    if (bus || !targetChainId) return;
    for (const a of aligned) {
      if (!a.visible) continue;
      // A mask that was lifted while the chain was in a tile is still on its copy here.
      if (!this.activeAlignedWindowMasks.has(a.id)) await this.clearWindowMaskForAligned(targetChainId, a.id);
      await this.applyColorschemeToAligned(targetChainId, a.id, this.lastAlignedColorings.get(a.id) ?? []);
    }
    await this.reapplyAlignedWindowMasks();
  }

  // ============================================================
  // Aligned chain visibility -- use parentRef to fully hide
  // ============================================================

  setAlignedStructureVisible(targetChainId: string, alignedStructureId: string, visible: boolean): void {
    const aligned = this.getMonomerChainState(targetChainId)?.alignedStructures[alignedStructureId];
    if (!aligned) return;

    const shouldReallyShow =
      visible && this.viewMode === 'monomer' && this.activeMonomerChainId === targetChainId && !this.tileBus;

    // Toggle both the parent structure subtree and the chain-component subtree.
    // Redundant in normal conditions (the parentRef subtree contains the
    // chain-component subtree), but cheap; leaving both guarded against past
    // fragility where a rebuild could clear isHidden on one while the other stayed set.
    this.viewer.setSubtreeVisibility(aligned.parentRef, shouldReallyShow);
    this.viewer.setSubtreeVisibility(aligned.chainComponentRef, shouldReallyShow);

    this.dispatch(
      setAlignedStructureVisibility({ instanceId: this.id, targetChainId, alignedStructureId, visible })
    );
  }


  /** The same, for a caller that holds only the aligned structure's id (the assistant's
   *  "hide structure 2"). */
  setAlignedVisibleById(alignedStructureId: string, visible: boolean): void {
    const a = this.alignedById(alignedStructureId);
    if (a) this.setAlignedStructureVisible(a.targetChainId, a.id, visible);
  }

  /**
   * Create a temporary ball-and-stick representation for a single residue,
   * colored by its chain's family color. Returns a cleanup function that
   * removes the component+representation when called.
   * Works for both the primary structure and aligned structures.
   */
  async addTemporaryResidueRepr(
    chainId: string,
    authSeqId: number,
    pdbId?: string
  ): Promise<(() => Promise<void>) | null> {
    const plugin = this.viewer.ctx;
    if (!plugin) return null;

    // Determine if this is the primary structure or an aligned one
    const isPrimary = !pdbId || pdbId === this.loadedStructure;
    let structureRef: string | undefined;
    // Use broad family keys (tubulin_alpha, tubulin_beta) for color lookup,
    // NOT gene-level families (TUBA1A, TUBB) which don't map to TUBULIN_COLORS.
    let colorFamily: string | undefined;
    let needsChainFilter = true;

    if (isPrimary) {
      structureRef = this.viewer.getCurrentStructureRef();
      colorFamily = this.getChainFamily(chainId);
    } else {
      // Find the aligned structure by pdbId + chainId.
      // chainComponentRef has untransformed coords; we need the
      // TransformStructureConformation child which holds the superposed coords.
      const chainStates = this.instanceState.monomerChainStates;
      for (const cs of Object.values(chainStates)) {
        for (const aligned of Object.values(cs.alignedStructures)) {
          if (aligned.sourcePdbId === pdbId && aligned.sourceChainId === chainId) {
            const transformNode = plugin.state.data.selectQ(q =>
              q.byRef(aligned.chainComponentRef)
               .subtree()
               .withTransformer(StateTransforms.Model.TransformStructureConformation)
            )[0];
            structureRef = transformNode?.transform.ref ?? aligned.chainComponentRef;
            needsChainFilter = false;
            colorFamily = aligned.family;
            break;
          }
        }
        if (structureRef) break;
      }
    }

    if (!structureRef) return null;

    const color = getMolstarColorForFamily(colorFamily);

    // For aligned structures, chainComponentRef is already chain-filtered
    const expression = needsChainFilter
      ? MS.struct.generator.atomGroups({
          'chain-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), chainId]),
          'residue-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_seq_id(), authSeqId]),
        })
      : MS.struct.generator.atomGroups({
          'residue-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_seq_id(), authSeqId]),
        });

    const component = await plugin.builders.structure.tryCreateComponentFromExpression(
      structureRef,
      expression,
      `_tmp_residue_${pdbId ?? 'primary'}_${chainId}_${authSeqId}`,
      { label: `Residue ${chainId}:${authSeqId}` }
    );

    if (!component) return null;

    await plugin.builders.structure.representation.addRepresentation(component, {
      type: 'ball-and-stick',
      color: 'uniform',
      colorParams: { value: color },
      typeParams: flatBallAndStickParams(0.3),
    } as any);

    const ref = component.ref;
    return async () => {
      try {
        await plugin.build().delete(ref).commit();
      } catch { /* component may already be gone */ }
    };
  }

  // ============================================================
  // Assistant view verbs: chain style, shown residues, camera, undo
  // ============================================================

  private chainColorOverride(chainId: string): Color | undefined {
    const hex = this.chainStyles.get(chainId)?.color;
    return hex ? Color.fromHexStyle(hex) : undefined;
  }

  /** The colour a chain's representation should carry now: the assistant's
   *  override if there is one, otherwise the ghost or family colour. */
  private currentChainColor(chainId: string): Color {
    const override = this.chainColorOverride(chainId);
    if (override !== undefined) return override;
    const family = this.getChainFamily(chainId);
    const isAlphaBeta = family === 'tubulin_alpha' || family === 'tubulin_beta';
    return (this.instanceState.ghostMode && isAlphaBeta)
      ? getMolstarGhostColor(family)
      : getMolstarColorForFamily(family);
  }

  /** Bring each chain to its target style in one state update. A colour-only
   *  change keeps the geometry; a type change rebuilds that chain's. */
  private async applyChainStyles(targets: Map<string, ChainStyle>): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin || targets.size === 0) return;
    const builder = plugin.build();
    const cheapSurface = targets.size > CHEAP_SURFACE_ABOVE;
    let touched = false;

    for (const [chainId, next] of Array.from(targets.entries())) {
      const component = this.getComponent(chainId);
      if (!component || !isPolymerComponent(component)) continue;
      const prev = this.chainStyles.get(chainId) ?? DEFAULT_CHAIN_STYLE;

      // Record first, so currentChainColor() sees the new override.
      if (next.representation === 'cartoon' && next.color === null) this.chainStyles.delete(chainId);
      else this.chainStyles.set(chainId, { ...next });
      const value = this.currentChainColor(chainId);

      for (const cell of this.findReprCells(component.ref)) {
        if (next.representation !== prev.representation) {
          const { type, typeParams } = molstarRepr(next.representation, cheapSurface);
          const structure = this.viewer.getStructureFromRef(component.ref);
          builder.to(cell.transform.ref).update(
            createStructureRepresentationParams(plugin, structure, {
              type, typeParams, color: 'uniform', colorParams: { value },
            } as any)
          );
        } else {
          builder.to(cell.transform.ref).update(
            StateTransforms.Representation.StructureRepresentation3D,
            old => ({ ...old, colorTheme: { name: 'uniform', params: { value } } })
          );
        }
        touched = true;
      }
    }
    if (touched) await builder.commit();
  }

  /** Change the representation and/or colour of some chains, leaving the rest
   *  of the view alone. Returns how many chains were changed. */
  async setChainStyle(chainIds: string[], patch: Partial<ChainStyle>): Promise<number> {
    const targets = new Map<string, ChainStyle>();
    for (const id of chainIds) {
      const component = this.getComponent(id);
      if (!component || !isPolymerComponent(component)) continue;
      targets.set(id, { ...(this.chainStyles.get(id) ?? DEFAULT_CHAIN_STYLE), ...patch });
    }
    if (targets.size === 0) throw new Error(`no such chain here: ${chainIds.join(', ')}`);
    await this.applyChainStyles(targets);
    await this.recolorShownResidues();
    return targets.size;
  }

  /** Show or hide every instance of a ligand ('all' for every ligand). */
  setLigandsVisibility(chemicalId: string, visible: boolean): number {
    const want = chemicalId.trim().toUpperCase();
    let n = 0;
    for (const [key, component] of Object.entries(this.instanceState.components)) {
      if (!isLigandComponent(component)) continue;
      if (want !== 'ALL' && component.compId.toUpperCase() !== want) continue;
      this.setLigandVisibility(key, visible);
      n++;
    }
    if (n === 0) throw new Error(want === 'ALL' ? 'this structure has no ligands' : `no ${want} in this structure`);
    return n;
  }

  /** Draw a residue range of a chain on top of what is there (sticks by
   *  default), and keep it until clearShownResidues(). Author numbering. */
  async showResidues(chainId: string, start: number, end: number, representation: ChainRepr = 'ball_and_stick'): Promise<void> {
    const plugin = this.viewer.ctx;
    const structureRef = this.instanceState.structureRef;
    if (!plugin || !structureRef) throw new Error('no structure is loaded');
    const [lo, hi] = start <= end ? [start, end] : [end, start];
    const id = `${chainId}:${lo}-${hi}`;
    await this.clearShownResidues(id);

    const component = await plugin.builders.structure.tryCreateComponentFromExpression(
      structureRef,
      buildResidueQuery(chainId, lo, hi),
      `shown-residues-${this.loadedStructure ?? 'primary'}-${id}`,
      { label: `Residues ${id}` }
    );
    if (!component) throw new Error(`chain ${chainId} has no residues ${lo}-${hi} in this structure`);

    const { type, typeParams } = molstarRepr(representation, false);
    await plugin.builders.structure.representation.addRepresentation(component, {
      type,
      typeParams,
      color: 'uniform',
      colorParams: { value: this.currentChainColor(chainId) },
    } as any);
    await this.paintSetLikeChain(component.ref, chainId);
    this.shownResidues.set(id, { id, auth_asym_id: chainId, start: lo, end: hi, representation, ref: component.ref });
  }

  /** Give a residue-set component the annotation paint its chain carries now, so
   *  the set looks like the part of the model it was cut from. */
  private async paintSetLikeChain(componentRef: string, chainId: string): Promise<void> {
    const plugin = this.viewer.ctx;
    const mine = this.activeColorings.filter(c => c.chainId === chainId);
    if (!plugin || mine.length === 0) return;
    const components = this.findHierarchyComponentsForRef(componentRef);
    if (components.length === 0) return;
    const byColor = new Map<Color, number[]>();
    for (const c of mine) {
      if (!byColor.has(c.color)) byColor.set(c.color, []);
      byColor.get(c.color)!.push(c.authSeqId);
    }
    for (const [color, authSeqIds] of Array.from(byColor.entries())) {
      await setStructureOverpaint(plugin, components, color, async (structure) =>
        executeQuery(buildMultiResidueQuery(chainId, authSeqIds), structure) ?? StructureElement.Loci.none(structure));
    }
  }

  /** Residue sets drawn without a colour of their own follow their chain: called
   *  when the chains' base colour changes (ghost mode on or off). */
  private async recolorShownResidues(): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin || this.shownResidues.size === 0) return;
    const builder = plugin.build();
    let touched = false;
    for (const r of Array.from(this.shownResidues.values())) {
      if (r.color || r.aligned_id) continue;
      const value = this.currentChainColor(r.auth_asym_id);
      for (const cell of this.findReprCells(r.ref)) {
        builder.to(cell.transform.ref).update(
          StateTransforms.Representation.StructureRepresentation3D,
          old => ({ ...old, colorTheme: { name: 'uniform', params: { value } } })
        );
        touched = true;
      }
    }
    if (touched) await builder.commit();
  }

  /**
   * Draw a residue SET of a chain on top of what is there and keep it until
   * clearShownResidues(): residues picked by a number list (author numbering),
   * by residue name, or both. With `color` the set is that colour; without it
   * the set looks like its chain does now (ghost, family or assistant colour,
   * plus any annotation paint). Returns how many residues were drawn.
   */
  async styleResidues(
    chainId: string,
    sel: { authSeqIds?: number[]; residueNames?: string[] },
    representation: ChainRepr = 'ball_and_stick',
    color?: string,
    label?: string,
    alignedId?: string,
  ): Promise<number> {
    if (alignedId) return this.styleAlignedResidues(alignedId, sel, representation, color, label);
    const plugin = this.viewer.ctx;
    const structureRef = this.instanceState.structureRef;
    if (!plugin || !structureRef) throw new Error('no structure is loaded');
    const ids = sel.authSeqIds?.length ? Array.from(new Set(sel.authSeqIds)).sort((a, b) => a - b) : undefined;
    const names = sel.residueNames?.length ? sel.residueNames.map(n => n.toUpperCase()) : undefined;
    if (!ids && !names) throw new Error('no residues were named');

    // Same set drawn again (another style or colour) replaces the earlier one.
    let h = 5381;
    for (const ch of `${ids?.join(',') ?? '*'}|${names?.join(',') ?? '*'}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    const id = `${chainId}:set-${h.toString(36)}`;
    await this.clearShownResidues(id);

    const component = await plugin.builders.structure.tryCreateComponentFromExpression(
      structureRef,
      buildResidueSetQuery(chainId, ids, names),
      `shown-residues-${this.loadedStructure ?? 'primary'}-${id}`,
      { label: label ?? `Residues ${id}` }
    );
    if (!component) return 0;
    const count = (component.cell?.obj?.data as { polymerResidueCount?: number } | undefined)?.polymerResidueCount ?? 0;

    const { type, typeParams } = molstarRepr(representation, false);
    await plugin.builders.structure.representation.addRepresentation(component, {
      type,
      typeParams,
      color: 'uniform',
      colorParams: { value: color ? Color.fromHexStyle(color) : this.currentChainColor(chainId) },
    } as any);
    if (!color) await this.paintSetLikeChain(component.ref, chainId);
    this.shownResidues.set(id, {
      id, auth_asym_id: chainId,
      start: ids ? ids[0] : 0, end: ids ? ids[ids.length - 1] : 0,
      representation, auth_seq_ids: ids, residue_names: names, color, label, count,
      ref: component.ref,
    });
    return count;
  }

  // ── Residue sets on an aligned chain ─────────────────────────────────────
  // The same thing styleResidues() draws on the primary structure, on the copy of an aligned
  // chain this viewer holds: a component cut from the aligned entry, moved by the chain's
  // superposition matrix. The sets live in shownResidues with `aligned_id`, so clearing, undo
  // and the view state cover them; while the tiled view is on they are also handed to the
  // chain's tile, which draws its own copy (the one here is hidden with the chain).

  /** The aligned structure of the active chain that is this entry's chain, or null. */
  findAlignedId(pdbId: string, chainId: string): string | null {
    const active = this.activeMonomerChainId;
    const aligned = active ? Object.values(this.getMonomerChainState(active)?.alignedStructures ?? {}) : [];
    const want = pdbId.toUpperCase();
    return aligned.find(a => a.sourcePdbId.toUpperCase() === want && a.sourceChainId === chainId)?.id ?? null;
  }

  isLoadedEntry(pdbId: string): boolean {
    return (this.loadedStructure ?? '').toUpperCase() === pdbId.toUpperCase();
  }

  private alignedById(alignedId: string): AlignedStructure | null {
    for (const chain of Object.values(this.instanceState.monomerChainStates ?? {})) {
      const hit = chain?.alignedStructures?.[alignedId];
      if (hit) return hit;
    }
    return null;
  }

  private async styleAlignedResidues(
    alignedId: string,
    sel: { authSeqIds?: number[]; residueNames?: string[] },
    representation: ChainRepr,
    color?: string,
    label?: string,
  ): Promise<number> {
    const plugin = this.viewer.ctx;
    const aligned = this.alignedById(alignedId);
    if (!plugin || !aligned) throw new Error('that aligned chain is not loaded');
    const ids = sel.authSeqIds?.length ? Array.from(new Set(sel.authSeqIds)).sort((a, b) => a - b) : undefined;
    const names = sel.residueNames?.length ? sel.residueNames.map(n => n.toUpperCase()) : undefined;
    if (!ids && !names) throw new Error('no residues were named');

    let h = 5381;
    for (const ch of `${ids?.join(',') ?? '*'}|${names?.join(',') ?? '*'}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    const id = `${alignedId}:set-${h.toString(36)}`;
    await this.clearShownResidues(id);

    const component = await plugin.builders.structure.tryCreateComponentFromExpression(
      aligned.parentRef,
      buildResidueSetQuery(aligned.sourceChainId, ids, names),
      `shown-residues-${id}`,
      { label: label ?? `Residues ${id}` }
    );
    if (!component) return 0;
    const count = (component.cell?.obj?.data as { polymerResidueCount?: number } | undefined)?.polymerResidueCount ?? 0;

    const matrix = this.alignedTransforms.get(alignedId);
    if (matrix) {
      await plugin.build().to(component)
        .apply(StateTransforms.Model.TransformStructureConformation, {
          transform: { name: 'matrix' as const, params: { data: matrix, transpose: false } },
        })
        .commit();
    }
    const { type, typeParams } = molstarRepr(representation, false);
    await plugin.builders.structure.representation.addRepresentation(component, {
      type,
      typeParams,
      color: 'uniform',
      colorParams: { value: color ? Color.fromHexStyle(color) : getMolstarGhostColor(aligned.family) },
    } as any);
    // A node added under a hidden parent is not hidden by itself.
    const show = aligned.visible && this.viewMode === 'monomer'
      && this.activeMonomerChainId === aligned.targetChainId && !this.tileBus;
    this.viewer.setSubtreeVisibility(component.ref, show);

    this.shownResidues.set(id, {
      id, auth_asym_id: aligned.sourceChainId, aligned_id: alignedId,
      start: ids ? ids[0] : 0, end: ids ? ids[ids.length - 1] : 0,
      representation, auth_seq_ids: ids, residue_names: names, color, label, count,
      ref: component.ref,
    });
    this.tileBus?.setSets(alignedId, this.alignedSets(alignedId));
    return count;
  }

  /** The residue sets now drawn on an aligned chain, in the form a tile takes. */
  private alignedSets(alignedId: string): TileSet[] {
    return Array.from(this.shownResidues.values())
      .filter(r => r.aligned_id === alignedId)
      .map(r => ({
        id: r.id, authSeqIds: r.auth_seq_ids, residueNames: r.residue_names,
        representation: r.representation, color: r.color,
      }));
  }

  /**
   * Show ONLY these residue sets: draw them as styleResidues() does (a target's
   * own colour wins over `color`), drop the sets drawn earlier, and hide every
   * chain, and every ligand whose chemical id is not in `keepLigands`. The
   * chains' components are hidden, not masked with transparency, so this shares
   * nothing with ghost mode or the sequence-window mask. Undo and resetView()
   * bring the rest back. Returns how many residues were drawn; when nothing
   * matched, nothing is hidden.
   */
  async isolateResidues(
    targets: Array<{ chainId: string; authSeqIds?: number[]; residueNames?: string[]; color?: string }>,
    representation: ChainRepr = 'ball_and_stick',
    color?: string,
    label?: string,
    keepLigands: string[] | 'all' = [],
  ): Promise<number> {
    const earlier = Array.from(this.shownResidues.entries()).map(([id, r]) => [id, r.ref] as [string, string]);
    let drawn = 0;
    for (const t of targets) {
      drawn += await this.styleResidues(
        t.chainId, { authSeqIds: t.authSeqIds, residueNames: t.residueNames }, representation, t.color ?? color, label);
    }
    if (drawn === 0) return 0;
    // A set this call redrew has a new ref; one it did not touch still has its old one.
    for (const [id, ref] of earlier) {
      if (this.shownResidues.get(id)?.ref === ref) await this.clearShownResidues(id);
    }

    const state = this.instanceState;
    const keep = keepLigands === 'all' ? null : new Set(keepLigands.map(k => k.toUpperCase()));
    for (const [key, component] of Object.entries(state.components)) {
      if (state.componentStates[key]?.visible === false) continue;
      if (isPolymerComponent(component)) {
        this.setChainVisibility(key, false);
        this.isolationHid.add(key);
      } else if (isLigandComponent(component) && keep && !keep.has(component.compId.toUpperCase())) {
        this.setLigandVisibility(key, false);
        this.isolationHid.add(key);
      }
    }

    const structure = this.viewer.getCurrentStructure();
    if (structure) {
      let all: StructureElement.Loci | null = null;
      for (const t of targets) {
        const ids = t.authSeqIds?.length ? t.authSeqIds : undefined;
        const names = t.residueNames?.length ? t.residueNames.map(n => n.toUpperCase()) : undefined;
        const loci = executeQuery(buildResidueSetQuery(t.chainId, ids, names), structure);
        if (loci) all = all ? StructureElement.Loci.union(all, loci) : loci;
      }
      if (all) this.viewer.focusLoci(all, 300);
    }
    return drawn;
  }

  /** Remove one shown-residue component by id, or all of them. */
  async clearShownResidues(id?: string): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin) return;
    const ids = id ? [id] : Array.from(this.shownResidues.keys());
    const touched = new Set<string>();
    for (const key of ids) {
      const entry = this.shownResidues.get(key);
      if (!entry) continue;
      try { await plugin.build().delete(entry.ref).commit(); } catch { /* already gone */ }
      this.shownResidues.delete(key);
      if (entry.aligned_id) touched.add(entry.aligned_id);
    }
    for (const alignedId of Array.from(touched)) this.tileBus?.setSets(alignedId, this.alignedSets(alignedId));
  }

  /**
   * Turn the view by `degrees` about a screen axis, around the current target.
   * Positive y turns the structure to the right, positive x tips its top toward
   * the viewer, positive z rolls it clockwise. (The camera orbits the other way.)
   */
  rotateCamera(axis: 'x' | 'y' | 'z', degrees: number, durationMs = 450): void {
    const plugin = this.viewer.ctx;
    const canvas = plugin?.canvas3d;
    if (!plugin || !canvas) throw new Error('the viewer is not ready');
    const snap = canvas.camera.getSnapshot();
    const dir = Vec3.sub(Vec3(), snap.position, snap.target);
    const view = Vec3.normalize(Vec3(), dir);
    const up = Vec3.normalize(Vec3(), snap.up);
    const side = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), up, view));
    const worldAxis = axis === 'x' ? side : axis === 'y' ? up : view;
    const rot = Quat.setAxisAngle(Quat(), worldAxis, (-degrees * Math.PI) / 180);
    const position = Vec3.add(Vec3(), snap.target, Vec3.transformQuat(Vec3(), dir, rot));
    const newUp = Vec3.transformQuat(Vec3(), snap.up, rot);
    plugin.managers.camera.setSnapshot({ position, up: newUp }, durationMs);
  }

  /** factor > 1 zooms in, < 1 zooms out; target and direction are kept. */
  zoomCamera(factor: number, durationMs = 300): void {
    const plugin = this.viewer.ctx;
    const canvas = plugin?.canvas3d;
    if (!plugin || !canvas) throw new Error('the viewer is not ready');
    const { target, radius } = canvas.camera.state;
    const snapshot = canvas.camera.getFocus(target, Math.max(radius, 0.01) / Math.max(factor, 0.01));
    plugin.managers.camera.setSnapshot(snapshot, durationMs);
  }

  setSpin(enabled: boolean): void {
    const canvas = this.viewer.ctx?.canvas3d;
    if (!canvas) throw new Error('the viewer is not ready');
    canvas.setProps({
      trackball: {
        ...canvas.props.trackball,
        animate: enabled ? { name: 'spin', params: { speed: 0.15 } } : { name: 'off', params: {} },
      },
    } as any);
    this.spinning = enabled;
  }

  /** What currently differs from the default view, as plain data. */
  getViewState(): AssistantViewState {
    const state = this.instanceState;
    const hiddenChains: string[] = [];
    const hiddenLigands = new Set<string>();
    for (const [key, component] of Object.entries(state.components)) {
      if (state.componentStates[key]?.visible !== false) continue;
      if (isPolymerComponent(component)) hiddenChains.push(key);
      else hiddenLigands.add(component.compId);
    }
    return {
      hidden_chains: hiddenChains,
      hidden_ligands: Array.from(hiddenLigands),
      styled_chains: Object.fromEntries(Array.from(this.chainStyles.entries()).map(([k, v]) => [k, { ...v }])),
      shown_residues: Array.from(this.shownResidues.values()).map(({ ref: _ref, auth_seq_ids: _ids, ...rest }) => rest),
      spin: this.spinning,
      can_undo: this.undoStack.length > 0,
    };
  }

  /** Remember the view as it is, so the next change can be undone. Called once
   *  per batch of viewer actions, before they run. */
  pushUndoPoint(): void {
    const state = this.instanceState;
    const visibility: Record<string, boolean> = {};
    for (const key of Object.keys(state.components)) {
      visibility[key] = state.componentStates[key]?.visible !== false;
    }
    const alignedVisible: Record<string, boolean> = {};
    for (const chain of Object.values(state.monomerChainStates ?? {})) {
      for (const a of Object.values(chain?.alignedStructures ?? {})) alignedVisible[a.id] = a.visible;
    }
    this.undoStack.push({
      visibility,
      alignedVisible,
      chainStyles: Array.from(this.chainStyles.entries()).map(([k, v]) => [k, { ...v }] as [string, ChainStyle]),
      shownResidues: Array.from(this.shownResidues.values()).map(({ ref: _ref, ...rest }) => rest),
      spinning: this.spinning,
      camera: this.viewer.ctx?.canvas3d?.camera.getSnapshot() ?? null,
    });
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
  }

  /**
   * Put the view back to the last undo point: visibility, chain styles, shown
   * residues, spin and camera. Binding-site and interface drawings, annotation
   * tracks and alignments are not part of it. Returns false if there is nothing
   * to undo.
   */
  async undoLastChange(): Promise<boolean> {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    const state = this.instanceState;

    for (const [key, component] of Object.entries(state.components)) {
      const want = snap.visibility[key];
      if (want === undefined || want === (state.componentStates[key]?.visible !== false)) continue;
      if (isPolymerComponent(component)) this.setChainVisibility(key, want);
      else this.setLigandVisibility(key, want);
    }
    for (const key of Array.from(this.isolationHid)) {
      if (snap.visibility[key] !== false) this.isolationHid.delete(key);  // shown again by this undo
    }
    // The eyes of the aligned structures (one removed since stays removed).
    for (const [alignedId, want] of Object.entries(snap.alignedVisible)) {
      const a = this.alignedById(alignedId);
      if (a && a.visible !== want) this.setAlignedStructureVisible(a.targetChainId, a.id, want);
    }

    const saved = new Map(snap.chainStyles);
    const targets = new Map<string, ChainStyle>();
    for (const id of Array.from(new Set([...Array.from(this.chainStyles.keys()), ...Array.from(saved.keys())]))) {
      const want = saved.get(id) ?? DEFAULT_CHAIN_STYLE;
      const now = this.chainStyles.get(id) ?? DEFAULT_CHAIN_STYLE;
      if (want.representation !== now.representation || want.color !== now.color) targets.set(id, want);
    }
    await this.applyChainStyles(targets);

    const keep = new Set(snap.shownResidues.map(r => r.id));
    for (const id of Array.from(this.shownResidues.keys())) {
      if (!keep.has(id)) await this.clearShownResidues(id);
    }
    for (const r of snap.shownResidues) {
      if (this.shownResidues.has(r.id)) continue;
      if (r.auth_seq_ids || r.residue_names) {
        // A set of an aligned chain that has been removed since cannot come back.
        if (r.aligned_id && !this.alignedById(r.aligned_id)) continue;
        await this.styleResidues(r.auth_asym_id, { authSeqIds: r.auth_seq_ids, residueNames: r.residue_names }, r.representation, r.color, r.label, r.aligned_id);
      } else {
        await this.showResidues(r.auth_asym_id, r.start, r.end, r.representation);
      }
    }

    if (snap.spinning !== this.spinning) this.setSpin(snap.spinning);
    if (snap.camera) this.viewer.ctx?.managers.camera.setSnapshot(snap.camera, 300);
    return true;
  }

  /** Back to the default view: default chain styles, nothing extra drawn, no
   *  spin, highlights cleared, camera reset. In the whole-structure view every
   *  chain and ligand is shown again; expert view keeps its own visibility. */
  async resetView(): Promise<void> {
    const targets = new Map<string, ChainStyle>();
    for (const id of Array.from(this.chainStyles.keys())) targets.set(id, { ...DEFAULT_CHAIN_STYLE });
    await this.applyChainStyles(targets);
    await this.clearShownResidues();

    if (this.viewMode === 'structure') {
      const state = this.instanceState;
      for (const [key, component] of Object.entries(state.components)) {
        if (state.componentStates[key]?.visible !== false) continue;
        if (isPolymerComponent(component)) this.setChainVisibility(key, true);
        else this.setLigandVisibility(key, true);
      }
    } else {
      // Expert view keeps its own visibility, except what an isolation hid.
      const state = this.instanceState;
      for (const key of Array.from(this.isolationHid)) {
        const component = state.components[key];
        if (!component || state.componentStates[key]?.visible !== false) continue;
        if (isPolymerComponent(component)) this.setChainVisibility(key, true);
        else this.setLigandVisibility(key, true);
      }
    }
    this.isolationHid.clear();
    if (this.spinning) this.setSpin(false);
    this.clearHighlight();
    this.viewer.resetCamera();
  }

dispose(): void {
  this.labelManager?.dispose();
  this.labelManager = null;
  this.viewer.dispose();
}
}