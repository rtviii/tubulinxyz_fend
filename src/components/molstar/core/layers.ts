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

import { Loci, isEmptyLoci } from 'molstar/lib/mol-model/loci';
import { Structure, StructureElement } from 'molstar/lib/mol-model/structure';
import { StructureComponentRef } from 'molstar/lib/mol-plugin-state/manager/structure/hierarchy-state';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import { StateSelection } from 'molstar/lib/mol-state';
import { Overpaint } from 'molstar/lib/mol-theme/overpaint';
import { Transparency } from 'molstar/lib/mol-theme/transparency';
import { Color } from 'molstar/lib/mol-util/color';

const TRANSPARENCY_TAG = 'transparency-controls';
const OVERPAINT_TAG = 'overpaint-controls';

export interface StructureLayers {
  /** Later layers shadow earlier ones on the atoms they share. */
  transparency: { loci: StructureElement.Loci | null; value: number }[];
  overpaint: { loci: StructureElement.Loci | null; color: Color }[];
}

export const NO_LAYERS: StructureLayers = { transparency: [], overpaint: [] };

const present = <T extends { loci: StructureElement.Loci | null }>(
  layer: T,
): layer is T & { loci: StructureElement.Loci } => !!layer.loci && !isEmptyLoci(layer.loci) && !Loci.isEmpty(layer.loci);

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
    }
  }
  if (dirty) await update.commit({ doNotUpdateCurrent: true });
}
