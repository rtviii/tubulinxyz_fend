// Headless Mol* render of a scene described in JSON, for paper and poster figures.
// The scene spec is produced elsewhere (for the paper: notes/tubulinxyz/paper/scripts/fig6);
// this script only loads the files, adds the representations, sets the camera and saves a PNG
// with the same stylized post-processing the site uses.
//
//   npx tsx scripts/render-scene.ts <scene.json> [more.json ...]
//
// Spec:
//   { out, width, height,
//     structures: [{ file, format: 'pdb'|'mmcif', models?: boolean,
//                    reps: [{ sel: { chain?, resi?: number[], resn?: string, sidechain?: boolean },
//                             type: 'cartoon'|'ball-and-stick'|'spacefill'|'molecular-surface'|...,
//                             color: '#rrggbb', elements?: boolean, params?: {...} }] }],
//     camera: { target, position, up, fov (degrees), radius, fog } }

import * as fs from 'fs';
import * as path from 'path';
import { Color } from 'molstar/lib/mol-util/color';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { STYLIZED_POSTPROCESSING } from '@/components/molstar/rendering/postprocessing-config';
import { createHeadlessPlugin } from './_plugin';

type Sel = { chain?: string; resi?: number[]; resn?: string; sidechain?: boolean };

function selection(sel: Sel) {
  const p = MS.struct.atomProperty.macromolecular;
  const tests: Record<string, any> = {};
  if (sel.chain) tests['chain-test'] = MS.core.rel.eq([p.auth_asym_id(), sel.chain]);
  const res: any[] = [];
  if (sel.resi) res.push(MS.core.set.has([MS.set(...sel.resi), p.auth_seq_id()]));
  if (sel.resn) res.push(MS.core.rel.eq([p.label_comp_id(), sel.resn]));
  if (res.length) tests['residue-test'] = res.length === 1 ? res[0] : MS.core.logic.and(res);
  if (sel.sidechain) {
    tests['atom-test'] = MS.core.logic.not([MS.core.set.has([MS.set('N', 'C', 'O', 'OXT'), p.label_atom_id()])]);
  }
  return MS.struct.generator.atomGroups(tests);
}

const hex = (c: string) => Color(parseInt(c.replace('#', ''), 16));

async function render(specPath: string) {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const { width, height } = spec;
  const plugin = await createHeadlessPlugin(width, height, { transparent: true, multiSample: 4 });
  plugin.canvas3d?.setProps({ camera: { ...plugin.canvas3d.props.camera, manualReset: true } } as any);

  let n = 0;
  for (const s of spec.structures) {
    const data = await plugin.builders.data.rawData({ data: fs.readFileSync(s.file, 'utf8'), label: path.basename(s.file) });
    const trajectory = await plugin.builders.structure.parseTrajectory(data, s.format ?? 'pdb');
    // `models: true` loads every model of the file as its own structure (ligand clouds:
    // superposed molecules must not be bonded to each other)
    const count = s.models ? (trajectory.data as any).frameCount : 1;
    for (let mi = 0; mi < count; mi++) {
      const model = await plugin.builders.structure.createModel(trajectory, { modelIndex: mi });
      const structure = await plugin.builders.structure.createStructure(model);
      for (const rep of s.reps) {
        const comp = await plugin.builders.structure.tryCreateComponentFromExpression(structure, selection(rep.sel), `c${n++}`);
        if (!comp) {
          console.warn(`  empty selection in ${path.basename(s.file)}:`, JSON.stringify(rep.sel).slice(0, 120));
          continue;
        }
        const color = rep.elements
          ? { color: 'element-symbol' as const, colorParams: { carbonColor: { name: 'uniform', params: { value: hex(rep.color) } } } }
          : { color: 'uniform' as const, colorParams: { value: hex(rep.color) } };
        await plugin.builders.structure.representation.addRepresentation(comp, {
          type: rep.type,
          typeParams: { ignoreLight: true, ...(rep.params ?? {}) },
          ...color,
        } as any);
      }
    }
  }

  const c = spec.camera;
  const canvas = plugin.canvas3d!;
  canvas.commit(true);
  canvas.camera.setState({
    mode: 'orthographic',
    target: Vec3.create(c.target[0], c.target[1], c.target[2]),
    position: Vec3.create(c.position[0], c.position[1], c.position[2]),
    up: Vec3.create(c.up[0], c.up[1], c.up[2]),
    fov: (c.fov * Math.PI) / 180,
    radius: c.radius,
    radiusMax: c.radius,
    fog: c.fog ?? 0,
    clipFar: false,
    minNear: 0.1,
  }, 0);

  fs.mkdirSync(path.dirname(spec.out), { recursive: true });
  const post = spec.occlusion === false
    ? { ...STYLIZED_POSTPROCESSING, occlusion: { name: 'off' as const, params: {} } }
    : STYLIZED_POSTPROCESSING;
  await plugin.saveImage(spec.out, { width, height }, post as any, 'png', 90);
  plugin.dispose();
  console.log(`wrote ${spec.out}`);
}

(async () => {
  const specs = process.argv.slice(2);
  if (!specs.length) {
    console.error('usage: tsx scripts/render-scene.ts <scene.json> [...]');
    process.exit(1);
  }
  for (const s of specs) await render(s);
  process.exit(0);
})();
