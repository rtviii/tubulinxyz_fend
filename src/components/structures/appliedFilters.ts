// The catalogue's filters as a flat list: what is on, how to say it, and how to take it off.
// Drives the applied-filters strip and the "N on" count of the filters card.

import type { UiFilters } from "@/app/structures/StructureFiltersPanel";
import type { TreeNode } from "@/components/harbor/Picker";
import { formatFamilyLabel, methodLabel } from "./labels";

export interface AppliedFilter {
  key: string;
  label: string;
  value: string;
  /** The change to the filters that removes this one. */
  clear: (filters: UiFilters) => Partial<UiFilters>;
}

function range(min?: number, max?: number, unit = "") {
  if (min == null && max == null) return null;
  if (min != null && max != null) return `${min}–${max}${unit}`;
  return min != null ? `from ${min}${unit}` : `to ${max}${unit}`;
}

function titles(tree: TreeNode[] | null | undefined, into = new Map<number, string>()) {
  for (const node of tree ?? []) {
    into.set(node.value, node.title);
    titles(node.children, into);
  }
  return into;
}

export function appliedFilters(
  f: UiFilters,
  trees: { source?: TreeNode[] | null; host?: TreeNode[] | null } = {},
): AppliedFilter[] {
  const out: AppliedFilter[] = [];
  const each = <K extends "ids" | "expMethod" | "polyState" | "family" | "isotype" | "ligands" | "uniprot">(
    key: K, label: string, say: (v: string) => string = (v) => v,
  ) => {
    for (const v of f[key]) {
      out.push({ key: `${key}:${v}`, label, value: say(v), clear: (cur) => ({ [key]: cur[key].filter((x) => x !== v) }) });
    }
  };
  const taxa = (key: "sourceTaxa" | "hostTaxa", label: string, names: Map<number, string>) => {
    for (const v of f[key]) {
      out.push({ key: `${key}:${v}`, label, value: names.get(v) ?? `tax ${v}`, clear: (cur) => ({ [key]: cur[key].filter((x) => x !== v) }) });
    }
  };

  if (f.search?.trim()) out.push({ key: "search", label: "search", value: f.search.trim(), clear: () => ({ search: "" }) });
  if (f.ids.length > 6) out.push({ key: "ids", label: "PDB IDs", value: String(f.ids.length), clear: () => ({ ids: [] }) });
  else each("ids", "PDB");

  const year = range(f.yearMin, f.yearMax);
  if (year) out.push({ key: "year", label: "year", value: year, clear: () => ({ yearMin: undefined, yearMax: undefined }) });
  const res = range(f.resMin, f.resMax, " Å");
  if (res) out.push({ key: "res", label: "resolution", value: res, clear: () => ({ resMin: undefined, resMax: undefined }) });

  each("expMethod", "method", methodLabel);
  each("polyState", "state");
  taxa("sourceTaxa", "source", titles(trees.source));
  taxa("hostTaxa", "host", titles(trees.host));
  each("family", "family", formatFamilyLabel);
  if (f.hasAnyMap) out.push({ key: "hasAnyMap", label: "with", value: "any MAP", clear: () => ({ hasAnyMap: undefined }) });
  each("isotype", "isotype");
  each("ligands", "ligand");
  each("uniprot", "UniProt");

  if (f.hasVariants !== undefined) {
    out.push({ key: "hasVariants", label: "variants", value: f.hasVariants ? "with" : "without", clear: () => ({ hasVariants: undefined }) });
  }
  if (f.variantFamily) {
    out.push({ key: "variantFamily", label: "variant in", value: formatFamilyLabel(f.variantFamily), clear: () => ({ variantFamily: undefined }) });
  }
  if (f.variantType) out.push({ key: "variantType", label: "variant", value: f.variantType, clear: () => ({ variantType: undefined }) });
  const pos = range(f.variantPosMin, f.variantPosMax);
  if (pos) out.push({ key: "variantPos", label: "position", value: pos, clear: () => ({ variantPosMin: undefined, variantPosMax: undefined }) });
  if (f.variantWildType || f.variantObserved) {
    out.push({
      key: "variantResidue",
      label: "residue",
      value: `${f.variantWildType ?? "any"} → ${f.variantObserved ?? "any"}`,
      clear: () => ({ variantWildType: undefined, variantObserved: undefined }),
    });
  }
  if (f.variantSource) out.push({ key: "variantSource", label: "variant source", value: f.variantSource, clear: () => ({ variantSource: undefined }) });

  return out;
}
