'use client';

import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { executeQuery } from '@/components/molstar/core/queries';
import { useAppSelector } from '@/store/store';
import { selectLigandOverrides } from '@/store/slices/colorOverridesSlice';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import { contactKindLabel, contactKindShort, type StoredContact } from '@/lib/contact_kinds';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';

export interface ActiveBindingSite {
  uniqueKey: string;
  chemId: string;
  color: string;
  ligandName: string;
  drugbankId: string | null;
  chainKey: string;
  siteId: string;
  /** The residues in typed contact with the ligand, as stored for the entry. */
  contacts: StoredContact[];
}

interface Props {
  site: ActiveBindingSite;
  instance: MolstarInstance | null;
  onClose: () => void;
  /** Actions on the open ligand, set on the card's last line. */
  children?: React.ReactNode;
}

// Shared by ChainInterfaceCard (chain-chain contacts, computed by Mol*).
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

export function buildResidueExpr(chainId: string, authSeqId: number) {
  return MS.struct.generator.atomGroups({
    'chain-test': MS.core.rel.eq([MS.ammp('auth_asym_id'), chainId]),
    'residue-test': MS.core.rel.eq([MS.ammp('auth_seq_id'), authSeqId]),
  });
}

const SHELL_DEFAULT = 5;

/**
 * The open ligand: the residues in typed contact with it, each with the kinds of contact it
 * makes (the stored records, the same the sequence rows and the API use). It opens under the
 * ligand's row in the Structure panel. Hovering a residue highlights it in 3D; a click points
 * the camera at it. "Within" draws the residues inside a distance in 3D and nothing more.
 */
export function BindingSiteCard({ site, instance, onClose, children }: Props) {
  const contacts = site.contacts;
  const multiChain = new Set(contacts.map(c => c.chainId)).size > 1;

  // The pip follows the ligand's current colour, whichever picker changed it.
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const effectiveColor = resolveLigandColor(ligandOverrides, site.chemId);

  const [shellOn, setShellOn] = useState(false);
  const [radius, setRadius] = useState(SHELL_DEFAULT);
  useEffect(() => {
    if (!instance) return;
    void instance.setLigandShell(site.uniqueKey, shellOn ? radius : null);
  }, [instance, site.uniqueKey, shellOn, radius]);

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

  return (
    <div className="hb-site">
      <div className="hb-row">
        <span className="hb-label" style={{ flexBasis: 'auto' }}>Binding site</span>
        <span className="hb-val">{contacts.length}</span>
        <span className="hb-unit">residue{contacts.length === 1 ? '' : 's'}</span>
        <span className="flex-1" />
        <button type="button" className="hb-icon-btn" style={{ width: 17, height: 17 }} onClick={onClose} title="Close">
          <X size={11} strokeWidth={1.5} />
        </button>
      </div>
      {contacts.length > 0 && (
        <div className="hb-wrap max-h-[168px] overflow-y-auto">
          {contacts.map(c => (
            <button
              key={`${c.chainId}:${c.authSeqId}`}
              type="button"
              className="hb-tag hb-tag-pick"
              onPointerEnter={() => highlightResidue(c.chainId, c.authSeqId)}
              onPointerLeave={clearHighlight}
              onClick={() => instance?.focusResidue(c.chainId, c.authSeqId)}
              title={[`chain ${c.chainId}`, ...c.kinds.map(contactKindLabel)].join(' · ')}
            >
              <span className="hb-pip" style={{ background: effectiveColor, width: 4, height: 4 }} />
              {multiChain ? `${c.chainId} ` : ''}{residueLabel(c)}
              <span className="n">{c.kinds.map(contactKindShort).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
      <div className="hb-wrap" style={{ alignItems: 'center' }}>
        {children}
        <span className="inline-flex items-center" style={{ gap: 3 }}>
          <button
            type="button"
            className="hb-tag hb-tag-pick"
            data-on={shellOn ? '' : undefined}
            onClick={() => setShellOn(v => !v)}
            title="Residues within this distance, in 3D"
          >
            Within
          </button>
          <input
            type="number"
            className="hb-field hb-field-num"
            style={{ width: 40, height: 17 }}
            min={1}
            max={20}
            step={0.5}
            value={radius}
            onChange={e => {
              const next = Number(e.target.value);
              if (Number.isFinite(next) && next > 0) setRadius(Math.min(20, next));
            }}
            aria-label="Distance in angstrom"
          />
          <span className="hb-unit">{'Å'}</span>
        </span>
        {site.drugbankId && (
          <a className="hb-link" href={`https://go.drugbank.com/drugs/${site.drugbankId}`} target="_blank" rel="noopener noreferrer" title="DrugBank">
            {site.drugbankId}
          </a>
        )}
      </div>
    </div>
  );
}
