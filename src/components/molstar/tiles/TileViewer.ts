// One tile of the tiled 3D view: a headless Mol* plugin that shows ONE aligned chain, drawn in
// the main viewer's coordinate frame (the same superposition matrix the main viewer applied to
// it), so that copying a camera from one viewer to another shows every chain from the same side.
//
// It is deliberately small. The main viewer (MolstarInstance) stays the owner of everything the
// page knows how to do; a tile only mirrors what concerns its chain: the ghost look, annotation
// paint, the in-range mask, the highlighted and the selected residue. TileBus does the mirroring.
//
// The look is the reference chain's in the main viewer: flat family ghost colour, 0.75
// transparent, traced by the outline pass. The outline is what makes a ghost readable when it is
// alone on the canvas; and the picking threshold is lowered as in the main viewer, because at
// Mol*'s default (0.5) a 0.75-transparent chain cannot be hovered or clicked at all.

import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { Mat4 } from 'molstar/lib/mol-math/linear-algebra';
import { Structure, StructureElement } from 'molstar/lib/mol-model/structure';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { PluginCommands } from 'molstar/lib/mol-plugin/commands';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { StateObjectRef } from 'molstar/lib/mol-state';
import { Color } from 'molstar/lib/mol-util/color';
import { getMolstarGhostColor } from '../colors/palette';
import { setStructureLayers, StructureLayers } from '../core/layers';
import { MolstarViewer } from '../core/MolstarViewer';
import { buildResidueSetQuery } from '../core/queries';
import { rcsbModelSource } from '../core/rcsbSource';
import { residueNumbers, residuesLoci } from '../core/residueIndex';
import { TILE_POSTPROCESSING } from '../rendering/postprocessing-config';
import { molstarRepr } from '../services/MolstarInstance';
import { tileSpec } from '../spec';

// The transparency of a ghosted chain, as in the main viewer (MolstarInstance.applyGhostToChain).
const GHOST = 0.75;

export interface TileChain {
  /** The aligned structure's id in the main viewer's state. */
  id: string;
  pdbId: string;
  chainId: string;
  family?: string;
  /** Maps the chain onto the main viewer's active chain; null when no superposition was found. */
  transform: Mat4 | null;
}

export interface TilePaint { authSeqId: number; color: Color }
export interface TileMask { visible: number[]; pinned: number[] }
/** A residue set drawn on top of the chain (the assistant's StyleResidues), as the main viewer
 *  holds it: residues by number and/or by name, a representation, and a colour ("#RRGGBB") or
 *  none for the chain's ghost colour. */
export interface TileSet {
  id: string;
  authSeqIds?: number[];
  residueNames?: string[];
  representation: 'cartoon' | 'surface' | 'ball_and_stick' | 'spacefill';
  color?: string;
}

export class TileViewer {
  readonly viewer = new MolstarViewer();
  /** Resolves when the chain is drawn; rejects, with the reason as its message, when it is not. */
  readonly ready: Promise<void>;
  /** False when there is no matrix onto the active chain. Such a tile cannot share the camera
   *  (its chain sits where its own file puts it), so it frames its chain itself and the bus
   *  leaves its camera alone; highlight and selection still follow by alignment column. */
  readonly superposed: boolean;
  private componentRef: string | null = null;
  private structureRef: string | null = null;
  private sets: TileSet[] = [];
  private setRefs: string[] = [];
  private drawingSets: Promise<void> = Promise.resolve();
  private disposed = false;
  private paint: TilePaint[] = [];
  private mask: TileMask | null = null;
  private painting: Promise<void> | null = null;
  private stale = false;
  private outlineOnTransparent = true;

  /** `background` is the canvas ground as 0xRRGGBB, set before anything is drawn. */
  constructor(container: HTMLElement, readonly chain: TileChain, private background: number) {
    this.superposed = chain.transform !== null;
    // A tile taken down while it loads is not a failure anybody needs to hear about.
    this.ready = this.load(container).catch(err => { if (!this.disposed) throw err; });
  }

  private async load(container: HTMLElement): Promise<void> {
    const mounted = await this.viewer.initHeadless(container, tileSpec);
    if (this.disposed) { this.viewer.dispose(); return; }
    if (!mounted) throw new Error('no WebGL canvas for another view');
    const plugin = this.viewer.ctx!;

    plugin.canvas3d?.setProps({
      postprocessing: TILE_POSTPROCESSING,
      renderer: { backgroundColor: Color(this.background), pickingAlphaThreshold: 0.1 },
      // A superposed tile's camera is the shared one (TileBus sets it); Mol* must not re-centre it.
      camera: { manualReset: this.superposed, helper: { axes: { name: 'off', params: {} } } },
    });
    plugin.managers.structure.component.setOptions({
      ...plugin.managers.structure.component.state.options,
      ignoreLight: true,
    });

    const { pdbId, chainId, family, transform } = this.chain;
    const source = await rcsbModelSource(pdbId);
    const structure = await this.viewer.loadFromUrl(source.url, source.isBinary, pdbId);
    const cell = StateObjectRef.resolveAndCheck(plugin.state.data, structure);
    if (!cell) throw new Error(`could not read ${pdbId}`);
    this.structureRef = cell.transform.ref;

    const component = await plugin.builders.structure.tryCreateComponentFromExpression(
      cell,
      MS.struct.generator.atomGroups({
        'chain-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), chainId]),
      }),
      `tile_${pdbId}_${chainId}`,
      { label: `${pdbId} chain ${chainId}` },
    );
    if (!component) throw new Error(`chain ${chainId} is not in ${pdbId}`);

    if (transform) {
      await plugin.build().to(component)
        .apply(StateTransforms.Model.TransformStructureConformation, {
          transform: { name: 'matrix' as const, params: { data: transform, transpose: false } },
        })
        .commit();
    }
    // Built hidden and shown once it has its ghost layers, so the chain never appears solid first.
    const repr = await plugin.builders.structure.representation.addRepresentation(component, {
      type: 'cartoon',
      typeParams: { ignoreLight: true },
      color: 'uniform',
      colorParams: { value: getMolstarGhostColor(family) },
    }, { initialState: { isHidden: true } });
    this.componentRef = component.ref;
    await this.repaint();
    if (this.disposed) return;
    if (repr) this.viewer.setSubtreeVisibility(repr.ref, true);
    if (!this.superposed) PluginCommands.Camera.Reset(plugin, { durationMs: 0 });
  }

  private components() {
    const plugin = this.viewer.ctx;
    if (!plugin || !this.componentRef) return [];
    for (const s of plugin.managers.structure.hierarchy.current.structures) {
      for (const c of s.components) if (c.cell.transform.ref === this.componentRef) return [c];
    }
    return [];
  }

  /** The chain's structure, for building the loci of a highlight or a selection. */
  private structure(): Structure | undefined {
    return this.componentRef ? this.viewer.getStructureFromRef(this.componentRef) : undefined;
  }

  // ── Look: annotation paint and the in-range mask ─────────────────────────

  setPaint(paint: TilePaint[]): Promise<void> {
    this.paint = paint;
    return this.repaint();
  }

  setMask(mask: TileMask | null): Promise<void> {
    this.mask = mask;
    return this.repaint();
  }

  /** One repaint at a time; a request that arrives during one is served by a single further pass
   *  with the latest paint and mask (the window slider asks many times a second). */
  private repaint(): Promise<void> {
    this.stale = true;
    this.painting ??= (async () => {
      while (this.stale && !this.disposed) {
        this.stale = false;
        await this.paintOnce();
      }
      this.painting = null;
    })();
    return this.painting;
  }

  /** The layers the chain is to end up with, in the order the main viewer applies them (ghost
   *  everywhere, painted residues solid in their colour, then the mask over both), written in
   *  one commit. */
  private async paintOnce(): Promise<void> {
    const plugin = this.viewer.ctx;
    const components = this.components();
    if (!plugin || components.length === 0) return;
    const { chainId } = this.chain;
    const paint = this.paint;
    const mask = this.mask;

    const byColor = new Map<number, number[]>();
    for (const p of paint) {
      const key = p.color as number;
      if (!byColor.has(key)) byColor.set(key, []);
      byColor.get(key)!.push(p.authSeqId);
    }

    try {
      await setStructureLayers(plugin, components, (_component, root) => {
        const layers: StructureLayers = {
          transparency: [{ loci: Structure.toStructureElementLoci(root), value: GHOST }],
          overpaint: [],
        };
        for (const [color, ids] of Array.from(byColor.entries())) {
          const loci = residuesLoci(root, chainId, ids);
          layers.overpaint.push({ loci, color: Color(color) });
          layers.transparency.push({ loci, value: 0 });
        }
        if (mask) {
          const visible = new Set(mask.visible);
          const out = residueNumbers(root, chainId).filter(id => !visible.has(id));
          layers.transparency.push({ loci: residuesLoci(root, chainId, out), value: 1 });
          layers.transparency.push({ loci: residuesLoci(root, chainId, mask.visible), value: GHOST });
          layers.transparency.push({ loci: residuesLoci(root, chainId, mask.pinned), value: 0 });
        }
        return layers;
      });
      // Under a mask the residues out of range are fully transparent, and an outline that
      // includes transparent geometry would still trace them (the main viewer does the same
      // in applyWindowMask / clearWindowMask).
      this.setOutlineOnTransparent(!mask);
    } catch (err) {
      console.warn(`[tile ${this.chain.id}] repaint failed:`, err);
    }
  }

  private setOutlineOnTransparent(include: boolean): void {
    const canvas = this.viewer.ctx?.canvas3d;
    if (!canvas || this.outlineOnTransparent === include) return;
    this.outlineOnTransparent = include;
    canvas.setProps({
      postprocessing: {
        outline: { name: 'on' as const, params: { ...TILE_POSTPROCESSING.outline.params, includeTransparent: include } },
      },
    });
  }

  // ── Residue sets drawn on top of the chain ───────────────────────────────

  /** Replace the sets drawn on this chain. They change rarely (an assistant action), so all of
   *  them are rebuilt; calls are served one after another, each with the newest list. */
  setSets(sets: TileSet[]): Promise<void> {
    this.sets = sets;
    this.drawingSets = this.drawingSets
      .then(() => this.drawSets())
      .catch(err => console.warn(`[tile ${this.chain.id}] residue sets failed:`, err));
    return this.drawingSets;
  }

  private async drawSets(): Promise<void> {
    const plugin = this.viewer.ctx;
    if (!plugin || !this.structureRef || this.disposed) return;
    const sets = this.sets;
    const { chainId, family, transform } = this.chain;

    if (this.setRefs.length > 0) {
      const builder = plugin.build();
      for (const ref of this.setRefs) builder.delete(ref);
      this.setRefs = [];
      await builder.commit();
    }
    for (const set of sets) {
      const component = await plugin.builders.structure.tryCreateComponentFromExpression(
        this.structureRef,
        buildResidueSetQuery(chainId, set.authSeqIds, set.residueNames),
        `tile-set-${set.id}`,
        { label: `Residues ${set.id}` },
      );
      if (!component) continue;
      this.setRefs.push(component.ref);
      if (transform) {
        await plugin.build().to(component)
          .apply(StateTransforms.Model.TransformStructureConformation, {
            transform: { name: 'matrix' as const, params: { data: transform, transpose: false } },
          })
          .commit();
      }
      const { type, typeParams } = molstarRepr(set.representation, false);
      await plugin.builders.structure.representation.addRepresentation(component, {
        type,
        typeParams,
        color: 'uniform',
        colorParams: { value: set.color ? Color.fromHexStyle(set.color) : getMolstarGhostColor(family) },
      } as any);
    }
  }

  // ── Highlight and selection ──────────────────────────────────────────────

  private residue(authSeqId: number): StructureElement.Loci | null {
    const structure = this.structure();
    return structure ? residuesLoci(structure, this.chain.chainId, [authSeqId]) : null;
  }

  highlight(authSeqId: number | null): void {
    this.viewer.highlightLoci(authSeqId == null ? null : this.residue(authSeqId));
  }

  addToSelection(authSeqIds: number[]): void {
    const structure = this.structure();
    if (!structure || authSeqIds.length === 0) return;
    const loci = residuesLoci(structure, this.chain.chainId, authSeqIds);
    if (loci) this.viewer.addToSelection(loci);
  }

  clearSelection(): void {
    this.viewer.clearSelection();
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  camera(): Camera.Snapshot | undefined {
    return this.viewer.ctx?.canvas3d?.camera.getSnapshot();
  }

  setCamera(view: Partial<Camera.Snapshot>): void {
    const canvas = this.viewer.ctx?.canvas3d;
    if (!canvas) return;
    canvas.camera.setState(view, 0);
    canvas.requestDraw();
  }

  setBackground(rgb: number): void {
    this.background = rgb;
    this.viewer.setBackground(rgb);
  }

  dispose(): void {
    this.disposed = true;
    this.viewer.dispose();
  }
}
