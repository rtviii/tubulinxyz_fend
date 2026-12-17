// Per-residue transparency and overpaint of a component's representations, written in ONE
// state commit (ported from hetstar's setStructureLayers).
//
// Mol*'s helpers (setStructureTransparency / setStructureOverpaint) commit once per call and
// only ever add a layer, so a restyle through them is a clear of each kind followed by one
// commit per layer: every one of them a pass over the state tree and a redraw, with the
// half-styled state on screen in between. Here the layers a representation is to END UP with
// are worked out first and written together: a layer node is updated in place, made where
// there was none, and removed where nothing is left. The nodes carry Mol*'s own tags, so its
// helpers still see them as theirs.
//
// A "window" is the third kind: only some residues of a component are drawn at all. A residue
// at transparency 1 is invisible but still writes the depth the outline is traced from, so it
// leaves an outline; a clipped residue is discarded before any depth is written. Mol* clips by
// clip OBJECTS on the representation, and a per-residue clipping layer names the objects that
// residue ignores. So the representation gets one clip object that holds everything, and the
// residues to keep are let out of it. Changing which residues are kept rewrites one texture,
// like a transparency change; no geometry is rebuilt.

import { Loci, isEmptyLoci } from 'molstar/lib/mol-model/loci';
import { Structure, StructureElement } from 'molstar/lib/mol-model/structure';
import { StructureComponentRef } from 'molstar/lib/mol-plugin-state/manager/structure/hierarchy-state';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import { StateBuilder, StateObjectCell, StateSelection } from 'molstar/lib/mol-state';
import { Clipping } from 'molstar/lib/mol-theme/clipping';
import { Overpaint } from 'molstar/lib/mol-theme/overpaint';
import { Transparency } from 'molstar/lib/mol-theme/transparency';
import { Color } from 'molstar/lib/mol-util/color';
import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Clip } from 'molstar/lib/mol-util/clip';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';

const TRANSPARENCY_TAG = 'transparency-controls';
const OVERPAINT_TAG = 'overpaint-controls';
const CLIPPING_TAG = 'clipping-controls';

/** A window: the residues of a component that stay drawn. `keep` null or empty: none do. */
export interface StructureWindow { keep: StructureElement.Loci | null }

/** The one clip object of a window: a sphere far larger than any structure, clipping what is
 *  inside it. It is the first object, so the group a kept residue is let out of is One. */
const windowClip = (): PD.Values<Clip.Params> => ({
  variant: 'pixel',
  objects: [{
    type: 'sphere',
    invert: false,
    position: Vec3.create(0, 0, 0),
    rotation: { axis: Vec3.create(1, 0, 0), angle: 0 },
    scale: Vec3.create(1e6, 1e6, 1e6),
    transform: Mat4.identity(),
  }],
});
const noClip = (): PD.Values<Clip.Params> => ({ variant: 'pixel', objects: [] });

export interface StructureLayers {
  /** Later layers shadow earlier ones on the atoms they share. */
  transparency: { loci: StructureElement.Loci | null; value: number }[];
  overpaint: { loci: StructureElement.Loci | null; color: Color }[];
  /** Left out: the whole component is drawn. */
  window?: StructureWindow | null;
}

export const NO_LAYERS: StructureLayers = { transparency: [], overpaint: [] };

const present = <T extends { loci: StructureElement.Loci | null }>(
  layer: T,
): layer is T & { loci: StructureElement.Loci } => !!layer.loci && !isEmptyLoci(layer.loci) && !Loci.isEmpty(layer.loci);

/** Put one representation's window in line with `window` (null: none). True if `update` changed. */
function writeWindow(
  state: PluginContext['state']['data'],
  update: StateBuilder.Root,
  cell: StateObjectCell,
  structure: Structure,
  window: StructureWindow | null,
): boolean {
  let dirty = false;

  // The clip object: touched only when it has to appear or go, so a moving window does not
  // update the representation itself.
  const clipped = ((cell.transform.params as any)?.type?.params?.clip?.objects?.length ?? 0) > 0;
  if (clipped !== !!window) {
    update.to(cell.transform.ref).update(
      StateTransforms.Representation.StructureRepresentation3D,
      (old: any) => ({ ...old, type: { ...old.type, params: { ...old.type.params, clip: window ? windowClip() : noClip() } } }),
    );
    dirty = true;
  }

  const clippingCell = state.select(
    StateSelection.Generators.ofTransformer(
      StateTransforms.Representation.ClippingStructureRepresentation3DFromBundle,
      cell.transform.ref,
    ).withTag(CLIPPING_TAG),
  )[0];
  const keep = window?.keep && !isEmptyLoci(window.keep) && !Loci.isEmpty(window.keep) ? window.keep : null;
  const clipping = keep
    ? Clipping.filter(Clipping.merge({ kind: 'element-loci', layers: [{ loci: keep, groups: Clipping.Groups.Flag.One }] }), structure)
    : null;
  if (clipping && clipping.layers.length) {
    const params = Clipping.toBundle(clipping as Clipping<StructureElement.Loci>);
    if (clippingCell) update.to(clippingCell.transform.ref).update(params);
    else {
      update.to(cell.transform.ref).apply(
        StateTransforms.Representation.ClippingStructureRepresentation3DFromBundle,
        params,
        { tags: CLIPPING_TAG },
      );
    }
    dirty = true;
  } else if (clippingCell) {
    update.delete(clippingCell.transform.ref);
    dirty = true;
  }
  return dirty;
}

/**
 * Draw only the residues `keepOf` returns (loci on the ROOT structure it is handed) of every
 * representation of `components`; `keepOf` null takes the window away. One state commit, and
 * none when nothing changes.
 */
export async function setStructureWindow(
  plugin: PluginContext,
  components: readonly StructureComponentRef[],
  keepOf: ((component: StructureComponentRef, root: Structure) => StructureElement.Loci | null) | null,
): Promise<void> {
  const state = plugin.state.data;
  const update = state.build();
  let dirty = false;
  for (const component of components) {
    for (const representation of component.representations) {
      const cell = representation.cell;
      const structure = cell.obj?.data.sourceData as Structure | undefined;
      if (!structure) continue;
      const window = keepOf ? { keep: keepOf(component, structure.root) } : null;
      dirty = writeWindow(state, update, cell, structure, window) || dirty;
    }
  }
  if (dirty) await update.commit({ doNotUpdateCurrent: true });
}

/**
 * Bring the layers of every representation of `components` in line with what `layersOf` asks
 * for. Its loci are on the ROOT structure it is handed; NO_LAYERS clears a component.
 */
export async function setStructureLayers(
  plugin: PluginContext,
  components: readonly StructureComponentRef[],
  layersOf: (component: StructureComponentRef, root: Structure) => StructureLayers,
): Promise<void> {
  const state = plugin.state.data;
  const update = state.build();
  let dirty = false;
  for (const component of components) {
    for (const representation of component.representations) {
      const cell = representation.cell;
      const structure = cell.obj?.data.sourceData as Structure | undefined;
      if (!structure) continue;
      const wanted = layersOf(component, structure.root);

      const transparencyCell = state.select(
        StateSelection.Generators.ofTransformer(
          StateTransforms.Representation.TransparencyStructureRepresentation3DFromBundle,
          cell.transform.ref,
        ).withTag(TRANSPARENCY_TAG),
      )[0];
      const transparencyLayers = wanted.transparency.filter(present);
      const transparency = transparencyLayers.length
        ? Transparency.filter(Transparency.merge({ kind: 'element-loci', layers: transparencyLayers }), structure)
        : null;
      if (transparency && transparency.layers.length) {
        const params = Transparency.toBundle(transparency as Transparency<StructureElement.Loci>);
        if (transparencyCell) update.to(transparencyCell.transform.ref).update(params);
        else {
          update.to(cell.transform.ref).apply(
            StateTransforms.Representation.TransparencyStructureRepresentation3DFromBundle,
            params,
            { tags: TRANSPARENCY_TAG },
          );
        }
        dirty = true;
      } else if (transparencyCell) {
        update.delete(transparencyCell.transform.ref);
        dirty = true;
      }

      const overpaintCell = state.select(
        StateSelection.Generators.ofTransformer(
          StateTransforms.Representation.OverpaintStructureRepresentation3DFromBundle,
          cell.transform.ref,
        ).withTag(OVERPAINT_TAG),
      )[0];
      const overpaintLayers = wanted.overpaint.filter(present).map(layer => ({ ...layer, clear: false }));
      const overpaint = overpaintLayers.length
        ? Overpaint.filter(Overpaint.merge({ kind: 'element-loci', layers: overpaintLayers }), structure)
        : null;
      if (overpaint && overpaint.layers.length) {
        const params = Overpaint.toBundle(overpaint as Overpaint<StructureElement.Loci>);
        if (overpaintCell) update.to(overpaintCell.transform.ref).update(params);
        else {
          update.to(cell.transform.ref).apply(
            StateTransforms.Representation.OverpaintStructureRepresentation3DFromBundle,
            params,
            { tags: OVERPAINT_TAG },
          );
        }
        dirty = true;
      } else if (overpaintCell) {
        update.delete(overpaintCell.transform.ref);
        dirty = true;
      }

      dirty = writeWindow(state, update, cell, structure, wanted.window ?? null) || dirty;
    }
  }
  if (dirty) await update.commit({ doNotUpdateCurrent: true });
}
