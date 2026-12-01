// How the catalogue names things: methods, families, ligands worth showing. Shared by the tile,
// the table, the filters card and the applied-filters strip.

import { getHexForFamily, LIGAND_IGNORE_IDS } from "@/components/molstar/colors/palette";

export const TUBULIN_FAMILIES = [
  "tubulin_alpha", "tubulin_beta", "tubulin_gamma", "tubulin_delta", "tubulin_epsilon",
] as const;

export const isTubulinFamily = (f: string) => (TUBULIN_FAMILIES as readonly string[]).includes(f);

const METHOD_SHORT: Record<string, string> = {
  "ELECTRON MICROSCOPY": "cryo-EM",
  "X-RAY DIFFRACTION": "X-ray",
  "SOLUTION NMR": "NMR",
  "ELECTRON CRYSTALLOGRAPHY": "e-cryst",
};

export const methodLabel = (method?: string | null) => (method ? METHOD_SHORT[method] ?? method : "");

const FAMILY_LABEL: Record<string, string> = {
  tubulin_alpha: "α-tubulin", tubulin_beta: "β-tubulin",
  tubulin_gamma: "γ-tubulin", tubulin_delta: "δ-tubulin",
  tubulin_epsilon: "ε-tubulin",
  map_eb_family: "EB family", map_ckap5_chtog: "CKAP5 / ch-TOG",
  map_ttll_glutamylase_short: "TTLL glutamylase (short)",
  map_ttll_glutamylase_long: "TTLL glutamylase (long)",
  map_ccp_deglutamylase: "CCP deglutamylase",
};

export function formatFamilyLabel(f: string) {
  if (FAMILY_LABEL[f]) return FAMILY_LABEL[f];
  return f.replace(/^map_/, "").split("_")
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

export const formatChemName = (name: string) => name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Ligands a tile does not list: crystallisation leftovers, and the nucleotides and ions nearly
 *  every tubulin structure carries. */
export const COMMON_LIGANDS = new Set([
  ...LIGAND_IGNORE_IDS,
  "GTP", "GDP", "GCP", "GSP", "G2P", "G2N", "ANP", "ACP", "ATP", "ADP", "GP2", "O3G",
  "MG", "ZN", "CA", "MN", "NA", "K", "CL", "ZPN",
  "BEF", "AF3", "ALF",
]);

/** A family's pip, in the colour Mol* draws the family with. A MAP's is an outline. */
export function FamilyPip({ family }: { family: string }) {
  const hex = getHexForFamily(family);
  return (
    <span
      className="hb-pip"
      title={formatFamilyLabel(family)}
      style={family.startsWith("map_") ? { background: "transparent", boxShadow: `inset 0 0 0 1px ${hex}` } : { background: hex }}
    />
  );
}
