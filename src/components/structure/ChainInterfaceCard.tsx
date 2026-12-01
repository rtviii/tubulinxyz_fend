'use client';

import { useCallback, useMemo } from 'react';
import { X } from 'lucide-react';
import { executeQuery } from '@/components/molstar/core/queries';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import { SHORT_TYPE, residueLabel, buildResidueExpr } from './BindingSiteCard';

// One contacted residue on a partner chain (the thing the focused chain touches).
export interface InterfaceContact {
  chainId: string;
  authSeqId: number;
  compId: string;
  type: string;
}

export interface ActiveChainInterface {
  // The focused chain whose contacts we're listing (e.g. the EB/MAP chain).
  chainId: string;
  // Optional friendly label for the header (e.g. "EB family", a family name).
  label?: string | null;
  color: string;
  contacts: InterfaceContact[];
}

interface Props {
  site: ActiveChainInterface;
  instance: MolstarInstance | null;
  onClose: () => void;
}

function dedupe(contacts: InterfaceContact[]): InterfaceContact[] {
  const seen = new Set<string>();
  const out: InterfaceContact[] = [];
  for (const c of contacts) {
    const key = `${c.chainId}:${c.authSeqId}:${c.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/**
 * The detail of a chain's interface: the non-covalent contacts it makes with the chains around
 * it, the chain-chain analogue of BindingSiteCard and drawn the same way. It opens under the
 * chain's row in the Structure panel. Fed by the bond pairs of
 * MolstarInstance.focusChainInterface; what is listed is the PARTNER-side residue of each pair,
 * that is, what the chain touches. Hover a contact to highlight it in 3D; click to focus it.
 */
export function ChainInterfaceCard({ site, instance, onClose }: Props) {
  const contacts = useMemo(() => dedupe(site.contacts), [site.contacts]);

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
        <span className="hb-label" style={{ flexBasis: 'auto' }}>Interface</span>
        <span className="hb-val">{contacts.length}</span>
        <span className="hb-unit">
          contact{contacts.length === 1 ? '' : 's'} of {site.label ? `${site.label}, ` : ''}chain {site.chainId}
        </span>
        <span className="flex-1" />
        <button type="button" className="hb-icon-btn" style={{ width: 16, height: 16 }} onClick={onClose} title="Hide the interface">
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
              onPointerEnter={() => highlightResidue(c.chainId, c.authSeqId)}
              onPointerLeave={clearHighlight}
              onClick={() => focusResidue(c.chainId, c.authSeqId)}
              title={c.type}
            >
              <span className="n">{c.chainId}</span>
              {residueLabel(c)}
              <span className="n">{SHORT_TYPE[c.type] ?? c.type}</span>
            </button>
          ))}
        </div>
      ) : (
        <span className="hb-unit">no non-covalent contacts resolved for this chain</span>
      )}
    </div>
  );
}
