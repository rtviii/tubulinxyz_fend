'use client';

import { useCallback, useMemo } from 'react';
import { X } from 'lucide-react';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { executeQuery } from '@/components/molstar/core/queries';
import { useAppSelector } from '@/store/store';
import { selectLigandOverrides } from '@/store/slices/colorOverridesSlice';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { LigandBondInfo } from '@/components/molstar/core/bindingSite';

export interface ActiveBindingSite {
  uniqueKey: string;
  chemId: string;
  color: string;
  ligandName: string;
  drugbankId: string | null;
  chainKey: string;
  siteId: string;
  contacts: LigandBondInfo[];
}

interface Props {
  site: ActiveBindingSite;
  instance: MolstarInstance | null;
  onClose: () => void;
}

// Shared by BindingSiteCard (ligand contacts) and ChainInterfaceCard
// (chain-chain contacts) so both bond-pill cards read identically.
export const SHORT_TYPE: Record<string, string> = {
  'Hydrogen Bond': 'H-bond',
  'Weak Hydrogen Bond': 'Wk H-bond',
  'Ionic Interaction': 'Ionic',
  'Hydrophobic Contact': 'Hydrophobic',
  'Cation-Pi Interaction': 'Cat-Pi',
  'Pi Stacking': 'Pi stack',
  'Halogen Bond': 'Halogen',
  'Metal Coordination': 'Metal',
  'Unknown Interaction': 'Contact',
};

export function residueLabel(r: { compId: string; authSeqId: number }): string {
  return `${r.compId}${r.authSeqId}`;
}

function deduplicateContacts(contacts: LigandBondInfo[]): LigandBondInfo[] {
  const seen = new Set<string>();
  const result: LigandBondInfo[] = [];
  for (const c of contacts) {
    const key = `${c.residue.chainId}:${c.residue.authSeqId}:${c.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(c);
  }
  return result;
}

export function buildResidueExpr(chainId: string, authSeqId: number) {
  return MS.struct.generator.atomGroups({
    'chain-test': MS.core.rel.eq([MS.ammp('auth_asym_id'), chainId]),
    'residue-test': MS.core.rel.eq([MS.ammp('auth_seq_id'), authSeqId]),
  });
}

/**
 * The detail of the active ligand's binding site: the non-covalent bonds between the ligand and
 * the residues around it. It opens under the ligand's row in the Structure panel, indented on a
 * hairline (hb-site). Hovering a contact highlights the residue in 3D; a click points the camera
 * at it.
 */
export function BindingSiteCard({ site, instance, onClose }: Props) {
  const contacts = useMemo(() => deduplicateContacts(site.contacts), [site.contacts]);

  // Always render the chip dot with the current effective color, so changing
  // the color via any color picker (ligand chip, MSA aux row) is reflected
  // in this card immediately — not frozen at activation time.
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const effectiveColor = resolveLigandColor(ligandOverrides, site.chemId);

  const highlightResidue = useCallback((chainId: string, authSeqId: number) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueExpr(chainId, authSeqId), structure);
    if (loci) instance.viewer.highlightLoci(loci);
  }, [instance]);

  const clearHighlight = useCallback(() => {
    if (!instance) return;
    instance.viewer.highlightLoci(null);
  }, [instance]);

  const focusResidue = useCallback((chainId: string, authSeqId: number) => {
    if (!instance) return;
    instance.focusResidue(chainId, authSeqId);
  }, [instance]);

  return (
    <div className="hb-site">
      <div className="hb-row" style={{ alignItems: 'baseline' }}>
        <span className="hb-label" style={{ flexBasis: 'auto' }}>Binding site</span>
        <span className="hb-val">{contacts.length}</span>
        <span className="hb-unit">contact{contacts.length === 1 ? '' : 's'} with {site.chemId}</span>
        <span className="flex-1" />
        {site.drugbankId && (
          <a className="hb-link" href={`https://go.drugbank.com/drugs/${site.drugbankId}`} target="_blank" rel="noopener noreferrer" title="Open at DrugBank">
            {site.drugbankId}
          </a>
        )}
        <button type="button" className="hb-icon-btn" style={{ width: 16, height: 16 }} onClick={onClose} title="Hide the binding site">
          <X size={10} strokeWidth={1.5} />
        </button>
      </div>
      {contacts.length > 0 ? (
        <div className="hb-wrap max-h-[168px] overflow-y-auto">
          {contacts.map((c, i) => (
            <button
              key={i}
              type="button"
              className="hb-tag hb-tag-pick"
              onPointerEnter={() => highlightResidue(c.residue.chainId, c.residue.authSeqId)}
              onPointerLeave={clearHighlight}
              onClick={() => focusResidue(c.residue.chainId, c.residue.authSeqId)}
              title={`${c.type} \u00B7 chain ${c.residue.chainId}`}
            >
              <span className="hb-pip" style={{ background: effectiveColor, width: 4, height: 4 }} />
              {residueLabel(c.residue)}
              <span className="n">{SHORT_TYPE[c.type] ?? c.type}</span>
            </button>
          ))}
        </div>
      ) : (
        <span className="hb-unit">no non-covalent contacts resolved for this ligand</span>
      )}
    </div>
  );
}
