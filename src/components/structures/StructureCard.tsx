"use client";

// A structure on the catalogue's wall: its plate (the thumbnail) and its caption. A tile draws no
// box of its own; the plate's hairline is the only frame.

import { useState } from "react";
import { type StructureSummary } from "@/store/tubxz_api";
import { API_BASE_URL } from "@/config";
import { buildStructureUrl } from "@/lib/url_state";
import { Glyph, keepGreek } from "@/components/harbor/controls";
import { COMMON_LIGANDS, FamilyPip, formatChemName, formatFamilyLabel, methodLabel } from "./labels";

export type LigandLookup = Record<string, string>; // chemical_id -> chemical_name

const SHOWN_LIGANDS = 3;
const SHOWN_MAPS = 2;

/** The ligands of a structure worth a tag, as tags; past `max` a "+n" tag carries the rest. */
export function LigandTags({ structure, lookup, max = SHOWN_LIGANDS }: { structure: StructureSummary; lookup: LigandLookup; max?: number }) {
  const ligands = (structure.ligand_ids ?? []).filter((id) => !COMMON_LIGANDS.has(id));
  const name = (id: string) => (lookup[id] ? `${id}: ${formatChemName(lookup[id])}` : id);
  return (
    <>
      {ligands.slice(0, max).map((id) => (
        <span key={id} className="hb-tag" title={name(id)}>{id}</span>
      ))}
      {ligands.length > max && (
        <span className="hb-tag" title={ligands.slice(max).map(name).join("\n")}>
          <span className="n">+{ligands.length - max}</span>
        </span>
      )}
    </>
  );
}

export function Organism({ structure }: { structure: StructureSummary }) {
  const [genus, ...species] = (structure.src_organism_names?.[0] || "Unknown").split(" ");
  return <>{genus} <span>{species.join(" ")}</span></>;
}

export const StructureCard = ({
  structure,
  ligandLookup,
  index,
}: {
  structure: StructureSummary;
  ligandLookup: LigandLookup;
  /** The tile's place on the wall, 0-based; shown as a figure number. */
  index?: number;
}) => {
  const [noThumbnail, setNoThumbnail] = useState(false);
  const families = structure.polymer_families ?? [];
  const maps = families.filter((f) => f.startsWith("map_"));
  const authors = structure.citation_rcsb_authors ?? [];
  const authorLine = authors.length === 0 ? "" : authors.length <= 2 ? authors.join(", ") : `${authors[0]} et al.`;

  return (
    <a href={buildStructureUrl(structure.rcsb_id)} className="hb-tile">
      <div className="hb-plate">
        {noThumbnail ? (
          <Glyph name="dimer" size={40} ink="var(--hb-ink-4)" className="absolute inset-0 m-auto opacity-60" />
        ) : (
          <img
            src={`${API_BASE_URL}/structures/${structure.rcsb_id}/thumbnail`}
            alt=""
            loading="lazy"
            onError={() => setNoThumbnail(true)}
          />
        )}
      </div>
      <div className="hb-cap">
        {index != null && <span className="hb-fig-n">{String(index + 1).padStart(2, "0")}</span>}
        <span className="hb-pdb">{structure.rcsb_id}</span>
        <span className="res">
          {structure.resolution != null ? <>{structure.resolution.toFixed(1)}<i>{"Å"}</i></> : <i>n/a</i>}
        </span>
      </div>
      <div className="hb-org"><Organism structure={structure} /></div>
      <div className="hb-ttl" title={[structure.citation_title, authorLine].filter(Boolean).join("\n") || undefined}>
        {structure.citation_title || "No title"}
      </div>
      <div className="hb-stat">
        {families.length > 0 && (
          <span className="hb-pips">{families.map((f) => <FamilyPip key={f} family={f} />)}</span>
        )}
        <span>{methodLabel(structure.expMethod)}</span>
        <span>{structure.citation_year ?? ""}</span>
      </div>
      <div className="hb-wrap" style={{ minHeight: 16 }}>
        <LigandTags structure={structure} lookup={ligandLookup} />
        {maps.slice(0, SHOWN_MAPS).map((f) => (
          <span key={f} className="hb-tag" style={{ background: "transparent" }}>
            <FamilyPip family={f} />
            {keepGreek(formatFamilyLabel(f))}
          </span>
        ))}
        {maps.length > SHOWN_MAPS && (
          <span className="hb-tag" style={{ background: "transparent" }} title={maps.slice(SHOWN_MAPS).map(formatFamilyLabel).join("\n")}>
            <span className="n">+{maps.length - SHOWN_MAPS}</span>
          </span>
        )}
      </div>
    </a>
  );
};
