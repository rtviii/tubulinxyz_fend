// Residue loci by author numbering, without MolScript (ported from hetstar's residue-index).
//
// A compiled atomGroups query walks every residue of the structure each time it runs, and
// executeQuery compiles the expression anew on each call. Hover asks for a residue at pointer
// rate and a repaint asks for hundreds at once. Here a structure is walked once, into a map from
// `chain|auth_seq_id` to where that residue's atoms sit in their unit; every lookup after that
// touches only the atoms it names. Insertion codes are not told apart, as in the queries this
// stands in for.

import { OrderedSet } from 'molstar/lib/mol-data/int';
import { Structure, StructureElement, Unit } from 'molstar/lib/mol-model/structure';

interface Span {
  /** index into structure.units */
  unit: number;
  /** [start, end) in the unit's element list */
  start: number;
  end: number;
}

const indexes = new WeakMap<Structure, Map<string, Span[]>>();

function residueSpans(structure: Structure): Map<string, Span[]> {
  const cached = indexes.get(structure);
  if (cached) return cached;
  const index = new Map<string, Span[]>();
  for (let u = 0; u < structure.units.length; u += 1) {
    const unit = structure.units[u];
    if (!Unit.isAtomic(unit)) continue;
    const { chains, residues } = unit.model.atomicHierarchy;
    const { elements, residueIndex, chainIndex } = unit;
    let start = 0;
    for (let i = 1; i <= elements.length; i += 1) {
      if (i < elements.length && residueIndex[elements[i]] === residueIndex[elements[start]]) continue;
      const first = elements[start];
      const key = `${chains.auth_asym_id.value(chainIndex[first])}|${residues.auth_seq_id.value(residueIndex[first])}`;
      const spans = index.get(key);
      if (spans) spans.push({ unit: u, start, end: i });
      else index.set(key, [{ unit: u, start, end: i }]);
      start = i;
    }
  }
  indexes.set(structure, index);
  return index;
}

/** Every atom of the named residues of one chain; null when none of them is in the structure. */
export function residuesLoci(
  structure: Structure,
  chainId: string,
  authSeqIds: Iterable<number>,
): StructureElement.Loci | null {
  const index = residueSpans(structure);
  const byUnit = new Map<number, Set<number>>();
  for (const seq of Array.from(authSeqIds)) {
    for (const span of index.get(`${chainId}|${seq}`) ?? []) {
      let set = byUnit.get(span.unit);
      if (!set) byUnit.set(span.unit, (set = new Set()));
      for (let i = span.start; i < span.end; i += 1) set.add(i);
    }
  }
  // In unit order whatever order the residues were named in: the same atoms always make the
  // same loci, which Mol* compares element by element to tell a change from none.
  const elements: StructureElement.Loci['elements'][0][] = [];
  for (const u of Array.from(byUnit.keys()).sort((a, b) => a - b)) {
    const sorted = Int32Array.from(byUnit.get(u)!).sort();
    elements.push({
      unit: structure.units[u],
      indices: OrderedSet.ofSortedArray(sorted as unknown as StructureElement.UnitIndex[]),
    });
  }
  return elements.length ? StructureElement.Loci(structure, elements) : null;
}

/** The author residue numbers the structure has for a chain, in no particular order. */
export function residueNumbers(structure: Structure, chainId: string): number[] {
  const prefix = `${chainId}|`;
  const out: number[] = [];
  for (const key of Array.from(residueSpans(structure).keys())) {
    if (key.startsWith(prefix)) out.push(Number(key.slice(prefix.length)));
  }
  return out;
}
