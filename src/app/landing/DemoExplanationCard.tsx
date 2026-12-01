'use client';

import { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import type { BondPairInfo } from './demos';
import type { LigandBondInfo } from '@/components/molstar/core/bindingSite';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { executeQuery, buildMultiResidueQuery } from '@/components/molstar/core/queries';

export interface DemoTab {
  label: string;
  description: string;
  color: string;
  ligandContacts?: LigandBondInfo[];
  // Binding-pocket residues mapped from another structure (the demo viewer has
  // no live ligand to compute interactions against). Rendered as plain residue
  // chips that highlight/focus on the demo. Mutually exclusive with
  // ligandContacts in practice.
  pocketResidues?: { chainId: string; authSeqId: number; compId: string }[];
  ligandChainId?: string;
  ligandSeqId?: number;
  ligandCompId?: string;
}

export interface DemoExplanation {
  title: string;
  body: string;
  target: 'heterodimer' | 'lattice' | 'both';
  bondPairs?: BondPairInfo[];
  tabs?: DemoTab[];
  /** chainId -> hex color for chain indicator dots */
  chainColors?: Record<string, string>;
}

interface Props {
  explanation: DemoExplanation;
  onDismiss: () => void;
  instance?: MolstarInstance | null;
}

const SHORT_TYPE: Record<string, string> = {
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

function residueLabel(r: { compId: string; authSeqId: number }): string {
  return `${r.compId}${r.authSeqId}`;
}

function deduplicatePairs(pairs: BondPairInfo[]): BondPairInfo[] {
  const seen = new Set<string>();
  const result: BondPairInfo[] = [];
  for (const p of pairs) {
    const key = `${p.residueA.chainId}:${p.residueA.authSeqId}-${p.residueB.chainId}:${p.residueB.authSeqId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(p);
  }
  return result;
}

function deduplicateLigandContacts(contacts: LigandBondInfo[]): LigandBondInfo[] {
  const seen = new Set<string>();
  const result: LigandBondInfo[] = [];
  for (const c of contacts) {
    const key = `${c.residue.chainId}:${c.residue.authSeqId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(c);
  }
  return result;
}

const BOND_LABEL_OVERRIDES = {
  textSize: 1.2,
  sizeFactor: 1.6,
  backgroundMargin: 0.3,
  tetherLength: 6.0,
  attachment: 'middle-right',
};

/** A pip in the chain's colour, as Mol* draws it */
function ChainDot({ chainId, color }: { chainId: string; color?: string }) {
  return <span className="hb-pip" style={color ? { backgroundColor: color } : undefined} title={`Chain ${chainId}`} />;
}

// ─── Helpers to build loci for highlight/focus ───

function buildResidueExpr(chainId: string, authSeqId: number) {
  return MS.struct.generator.atomGroups({
    'chain-test': MS.core.rel.eq([MS.ammp('auth_asym_id'), chainId]),
    'residue-test': MS.core.rel.eq([MS.ammp('auth_seq_id'), authSeqId]),
  });
}

function buildPairExpr(pair: BondPairInfo) {
  return MS.struct.combinator.merge([
    buildResidueExpr(pair.residueA.chainId, pair.residueA.authSeqId),
    buildResidueExpr(pair.residueB.chainId, pair.residueB.authSeqId),
  ]);
}

export function DemoExplanationCard({ explanation, onDismiss, instance }: Props) {
  const { bondPairs, tabs, chainColors } = explanation;
  const uniquePairs = bondPairs ? deduplicatePairs(bondPairs) : [];
  const [activeTab, setActiveTab] = useState(0);

  const cc = chainColors ?? {};

  const clearHighlight = useCallback(() => {
    if (!instance) return;
    instance.viewer.highlightLoci(null);
    instance.removeAllExplorerLabels();
  }, [instance]);

  // ── Hover: highlight + label ──

  const highlightPair = useCallback((pair: BondPairInfo) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildPairExpr(pair), structure);
    if (loci) {
      instance.viewer.highlightLoci(loci);
      const shortType = SHORT_TYPE[pair.type] ?? pair.type;
      const labelText = `${pair.residueA.chainId}:${residueLabel(pair.residueA)} \u2013 ${shortType} \u2013 ${pair.residueB.chainId}:${residueLabel(pair.residueB)}`;
      instance.addExplorerLabel('demo-bond-hover', loci, labelText, undefined, BOND_LABEL_OVERRIDES);
    }
  }, [instance]);

  const highlightSingleResidue = useCallback((chainId: string, authSeqId: number, compId: string) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueExpr(chainId, authSeqId), structure);
    if (loci) {
      instance.viewer.highlightLoci(loci);
      instance.addExplorerLabel('demo-bond-hover', loci, `${chainId}:${compId}${authSeqId}`, undefined, BOND_LABEL_OVERRIDES);
    }
  }, [instance]);

  // ── Click: focus camera ──

  const focusPair = useCallback((pair: BondPairInfo) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildPairExpr(pair), structure);
    if (loci) instance.viewer.focusLoci(loci, 250);
  }, [instance]);

  const focusSingleResidue = useCallback((chainId: string, authSeqId: number) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const loci = executeQuery(buildResidueExpr(chainId, authSeqId), structure);
    if (loci) instance.viewer.focusLoci(loci, 250);
  }, [instance]);

  const focusLigandContact = useCallback((contact: LigandBondInfo, tab: DemoTab) => {
    if (!instance) return;
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const parts = [buildResidueExpr(contact.residue.chainId, contact.residue.authSeqId)];
    if (tab.ligandChainId && tab.ligandSeqId) {
      parts.push(buildResidueExpr(tab.ligandChainId, tab.ligandSeqId));
    }
    const loci = executeQuery(MS.struct.combinator.merge(parts), structure);
    if (loci) instance.viewer.focusLoci(loci, 250);
  }, [instance]);

  const handleLigandContactHover = useCallback((
    contact: LigandBondInfo, tab: DemoTab, enter: boolean,
  ) => {
    if (!instance) return;
    if (!enter) { clearHighlight(); return; }
    const structure = instance.viewer.getCurrentStructure();
    if (!structure) return;
    const parts = [buildResidueExpr(contact.residue.chainId, contact.residue.authSeqId)];
    if (tab.ligandChainId && tab.ligandSeqId) {
      parts.push(buildResidueExpr(tab.ligandChainId, tab.ligandSeqId));
    }
    const loci = executeQuery(MS.struct.combinator.merge(parts), structure);
    if (loci) {
      instance.viewer.highlightLoci(loci);
      const shortType = SHORT_TYPE[contact.type] ?? contact.type;
      const labelText = `${tab.ligandCompId ?? tab.label} \u2013 ${shortType} \u2013 ${contact.residue.chainId}:${residueLabel(contact.residue)}`;
      instance.addExplorerLabel('demo-bond-hover', loci, labelText, undefined, BOND_LABEL_OVERRIDES);
    }
  }, [instance, clearHighlight]);

  const currentTab = tabs?.[activeTab];
  const tabContacts = currentTab?.ligandContacts ? deduplicateLigandContacts(currentTab.ligandContacts) : [];

  // ── Render: bond pair row (used for dimer contacts) ──
  // One capsule: residue, the bond between, residue. Each part highlights its own share.

  const part = 'inline-flex items-center gap-[3px] bg-transparent border-0 p-0 cursor-default transition-colors hover:text-hb-head-accent';

  function BondPairRow({ pair }: { pair: BondPairInfo }) {
    const shortType = SHORT_TYPE[pair.type] ?? pair.type;
    const rA = pair.residueA;
    const rB = pair.residueB;

    return (
      <span className="hb-tag hb-tag-pick" style={{ cursor: 'default' }} onPointerLeave={() => clearHighlight()}>
        <button
          className={part}
          style={{ font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit', color: 'var(--hb-ink-1)' }}
          onPointerEnter={() => highlightSingleResidue(rA.chainId, rA.authSeqId, rA.compId)}
          onClick={() => focusSingleResidue(rA.chainId, rA.authSeqId)}
        >
          <ChainDot chainId={rA.chainId} color={cc[rA.chainId]} />
          {residueLabel(rA)}
        </button>
        <span className="n" onPointerEnter={() => highlightPair(pair)} onClick={() => focusPair(pair)}>
          {shortType}
        </span>
        <button
          className={part}
          style={{ font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit', color: 'var(--hb-ink-1)' }}
          onPointerEnter={() => highlightSingleResidue(rB.chainId, rB.authSeqId, rB.compId)}
          onClick={() => focusSingleResidue(rB.chainId, rB.authSeqId)}
        >
          {residueLabel(rB)}
          <ChainDot chainId={rB.chainId} color={cc[rB.chainId]} />
        </button>
      </span>
    );
  }

  // The card floats over the 3D view, so it is a pop-up: the one place a shadow is allowed.
  return (
    <div className="hb-pop w-[320px] max-w-full px-[11px] pt-1.5 pb-2.5 flex flex-col gap-1.5">
      <div className="hb-sec-head">
        <span className="hb-sec-title min-w-0 overflow-hidden text-ellipsis" title={explanation.title}>{explanation.title}</span>
        <span className="hb-sec-rule" />
        <button onClick={onDismiss} className="hb-icon-btn" style={{ width: 16, height: 16 }} title="Close">
          <X size={10} strokeWidth={1.5} />
        </button>
      </div>

      {/* Chain legend (when chain colors are provided) */}
      {chainColors && Object.keys(chainColors).length > 0 && (
        <div className="flex items-center gap-3">
          {Object.entries(chainColors).map(([cId, hex]) => (
            <span key={cId} className="hb-label inline-flex items-center gap-[5px]">
              <ChainDot chainId={cId} color={hex} />
              Chain {cId}
            </span>
          ))}
        </div>
      )}

      <p className="text-[11px] leading-[1.45] text-hb-ink-2">
        {explanation.body}
      </p>

      {/* Tabbed mode (nucleotide demos) */}
      {tabs && tabs.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="hb-seg self-start">
            {tabs.map((tab, i) => (
              <button
                key={i}
                onClick={() => setActiveTab(i)}
                className="hb-seg-btn"
                data-on={activeTab === i ? '' : undefined}
              >
                <span className="hb-pip" style={{ backgroundColor: tab.color }} />
                {tab.label}
              </button>
            ))}
          </div>
          {currentTab && (
            <>
              <p className="text-[10.5px] leading-[1.45] text-hb-ink-3">
                {currentTab.description}
              </p>
              {tabContacts.length > 0 && (
                <div className="hb-wrap max-h-[100px] overflow-y-auto">
                  {tabContacts.map((contact, i) => {
                    const shortType = SHORT_TYPE[contact.type] ?? contact.type;
                    return (
                      <button
                        key={i}
                        className="hb-tag hb-tag-pick"
                        style={{ cursor: 'default' }}
                        onPointerEnter={() => handleLigandContactHover(contact, currentTab, true)}
                        onPointerLeave={() => handleLigandContactHover(contact, currentTab, false)}
                        onClick={() => focusLigandContact(contact, currentTab)}
                      >
                        <ChainDot chainId={contact.residue.chainId} color={cc[contact.residue.chainId]} />
                        <b>{residueLabel(contact.residue)}</b>
                        <span className="n">{shortType}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {/* Mapped pocket residues (no interaction type — no live ligand). */}
              {currentTab.pocketResidues && currentTab.pocketResidues.length > 0 && (
                <div className="hb-wrap max-h-[100px] overflow-y-auto">
                  {currentTab.pocketResidues.map((r, i) => (
                    <button
                      key={i}
                      className="hb-tag hb-tag-pick"
                      style={{ cursor: 'default' }}
                      onPointerEnter={() => highlightSingleResidue(r.chainId, r.authSeqId, r.compId)}
                      onPointerLeave={() => clearHighlight()}
                      onClick={() => focusSingleResidue(r.chainId, r.authSeqId)}
                    >
                      <ChainDot chainId={r.chainId} color={cc[r.chainId]} />
                      <b>{residueLabel(r)}</b>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Bond pairs mode (dimer contact demos) */}
      {uniquePairs.length > 0 && (
        <div className="hb-wrap max-h-[120px] overflow-y-auto">
          {uniquePairs.map((pair, i) => (
            <BondPairRow key={i} pair={pair} />
          ))}
        </div>
      )}
    </div>
  );
}
