"use client";

// The catalogue as a table: the same structures as the wall, one line each.

import { useRouter } from "next/navigation";
import { type StructureSummary } from "@/store/tubxz_api";
import { buildStructureUrl } from "@/lib/url_state";
import { COMMON_LIGANDS, FamilyPip, methodLabel } from "./labels";
import { LigandTags, Organism, type LigandLookup } from "./StructureCard";

const none = <span className="dim">{"—"}</span>;

export function StructureTable({ structures, ligandLookup }: { structures: StructureSummary[]; ligandLookup: LigandLookup }) {
  const router = useRouter();
  return (
    <table className="hb-tt">
      <colgroup>
        <col style={{ width: 68 }} /><col style={{ width: 160 }} /><col style={{ width: 70 }} /><col style={{ width: 52 }} />
        <col style={{ width: 48 }} /><col style={{ width: 76 }} /><col style={{ width: 160 }} /><col />
      </colgroup>
      <thead>
        <tr>
          <th>PDB</th><th>Organism</th><th>Method</th><th className="n">Res</th>
          <th className="n">Year</th><th>Chains</th><th>Ligands</th><th>Title</th>
        </tr>
      </thead>
      <tbody>
        {structures.map((s) => {
          const hasLigands = (s.ligand_ids ?? []).some((id) => !COMMON_LIGANDS.has(id));
          return (
            <tr key={s.rcsb_id} onClick={() => router.push(buildStructureUrl(s.rcsb_id))}>
              <td className="id">{s.rcsb_id}</td>
              <td className="o hb-org"><Organism structure={s} /></td>
              <td>{methodLabel(s.expMethod) || none}</td>
              <td className="n">{s.resolution != null ? s.resolution.toFixed(1) : none}</td>
              <td className="n">{s.citation_year ?? none}</td>
              <td><span className="hb-pips">{(s.polymer_families ?? []).map((f) => <FamilyPip key={f} family={f} />)}</span></td>
              <td>{hasLigands ? <span className="hb-wrap flex-nowrap"><LigandTags structure={s} lookup={ligandLookup} /></span> : none}</td>
              <td className="w" title={s.citation_title ?? undefined}>{s.citation_title ?? ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
