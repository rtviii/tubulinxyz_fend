'use client';

import { X } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { selectLigandOverrides } from '@/store/slices/colorOverridesSlice';
import type { ConsensusContact, ConsensusSite } from '@/store/slices/consensusSitesSlice';
import { Segmented } from '@/components/harbor/controls';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import { consensusRampCss, consensusRampHex } from '@/lib/colors/consensusRamp';
import type { MSAHandle } from '@/components/msa/types';
import { familyDisplayName } from './PolymerFamilyToolbox';

interface Props {
  chemId: string;
  sites: ConsensusSite[];
  /** The mode the sites were fetched in. */
  contact: ConsensusContact;
  busy: boolean;
  onContact: (contact: ConsensusContact) => void;
  msaRef: React.RefObject<MSAHandle>;
  onClose: () => void;
}

// The kinds of typed contact the database stores for a shell residue, in reading order.
const KIND_LABEL: Record<string, string> = {
  covalent: 'covalent',
  hydrogen_bond: 'hydrogen bond',
  ionic: 'ionic',
  metal_coordination: 'metal',
  cation_pi: 'cation-pi',
  pi_stacking: 'pi stacking',
  halogen_bond: 'halogen bond',
  hydrophobic: 'hydrophobic',
  water_bridge: 'water bridge',
  weak_hydrogen_bond: 'weak hydrogen bond',
};
const KIND_ORDER = Object.keys(KIND_LABEL);
const kindLabel = (kind: string) => KIND_LABEL[kind] ?? kind.replace(/_/g, ' ');
const byKindOrder = (a: string, b: string) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b);

const CONTACT_OPTIONS = [
  { value: 'shell' as const, label: 'Within 5 Å', title: 'Every position within 5 Å of the compound' },
  {
    value: 'interacting' as const,
    label: 'In contact',
    title: 'Only positions that make a contact with the compound: hydrogen bond, hydrophobic, ionic, pi, halogen, metal, water bridge or covalent',
  },
];

// MSA padding, in columns, around the position a tag points the sequence view at.
const JUMP_PAD = 12;

/**
 * The legend of a ligand's consensus site, under its row in the Structure panel: per tubulin
 * family, how many entries back the site, the colour ramp, and the positions with the share of
 * entries in which each is contacted. The switch chooses what "contacted" means: within 5 A of
 * the compound, or making a typed contact with it; the kinds are listed per site and per position.
 * The 3D paint itself comes from useConsensusSitePaint.
 */
export function ConsensusSiteCard({ chemId, sites, contact, busy, onContact, msaRef, onClose }: Props) {
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const color = resolveLigandColor(ligandOverrides, chemId);

  return (
    <div className="hb-site">
      <div className="hb-row" style={{ alignItems: 'baseline' }}>
        <span className="hb-label" style={{ flexBasis: 'auto' }}>Consensus site</span>
        <span className="hb-unit">{chemId} over all entries</span>
        <span className="flex-1" />
        <button type="button" className="hb-icon-btn" style={{ width: 16, height: 16 }} onClick={onClose} title="Hide the consensus site">
          <X size={10} strokeWidth={1.5} />
        </button>
      </div>

      <Segmented
        options={CONTACT_OPTIONS}
        value={contact}
        onChange={next => { if (next !== contact && !busy) onContact(next); }}
      />

      {sites.length === 0 && (
        <span className="hb-unit" style={{ whiteSpace: 'normal' }}>
          {contact === 'interacting'
            ? `no contacts of ${chemId} with a tubulin chain are recorded yet`
            : `no site recorded for ${chemId} on a tubulin chain`}
        </span>
      )}

      {sites.map(site => {
        const ranked = [...site.residues].sort((a, b) => b.frequency - a.frequency || a.masterIndex - b.masterIndex);
        const core = ranked.filter(r => r.frequency >= 0.5).length;
        const single = site.structureCount === 1;
        const interacting = site.contact === 'interacting';
        // Kind of contact -> number of positions that make it in at least one entry.
        const kindPositions = new Map<string, number>();
        for (const r of site.residues) {
          for (const kind of Object.keys(r.interactions)) kindPositions.set(kind, (kindPositions.get(kind) ?? 0) + 1);
        }
        const kinds = [...kindPositions.keys()].sort(byKindOrder);
        return (
          <div key={site.family} className="flex flex-col" style={{ gap: 4 }}>
            <div className="hb-row" style={{ alignItems: 'baseline' }}>
              <span className="hb-label" style={{ flexBasis: 'auto' }}>{familyDisplayName(site.family)}</span>
              <span className="hb-val">{site.structureCount}</span>
              <span className="hb-unit" style={{ whiteSpace: 'normal' }}>
                {single
                  ? `entry: one observation, not a consensus · ${ranked.length} positions`
                  : `entries · ${ranked.length} positions, ${core} in at least half`}
              </span>
            </div>
            {!interacting && site.typedCount < site.structureCount && site.typedCount > 0 && (
              <span className="hb-unit" style={{ whiteSpace: 'normal' }}>
                kinds of contact are known for {site.typedCount} of these entries
              </span>
            )}
            {kinds.length > 0 && (
              <div className="hb-wrap" title="Kinds of contact made at this site, with the number of positions that make each in at least one entry">
                {kinds.map(kind => (
                  <span key={kind} className="hb-tag">
                    {kindLabel(kind)}
                    <span className="n">{kindPositions.get(kind)}</span>
                  </span>
                ))}
              </div>
            )}
            {!single && (
              <div className="hb-row" style={{ minHeight: 0, gap: 6 }}>
                <span className="hb-unit">rare</span>
                <span style={{ flex: 1, height: 5, borderRadius: 1, background: consensusRampCss(color) }} />
                <span className="hb-unit">every entry</span>
              </div>
            )}
            <div className="hb-wrap max-h-[112px] overflow-y-auto">
              {ranked.map(r => (
                <button
                  key={r.masterIndex}
                  type="button"
                  className="hb-tag hb-tag-pick"
                  onClick={() => msaRef.current?.jumpToRange(Math.max(1, r.masterIndex - JUMP_PAD), r.masterIndex + JUMP_PAD)}
                  title={[
                    `Alignment position ${r.masterIndex}`,
                    `${interacting ? 'in contact' : 'within 5 Å'} in ${r.count} of ${site.structureCount} entries`,
                    ...Object.keys(r.interactions).sort(byKindOrder).map(kind => `${kindLabel(kind)}: ${r.interactions[kind]}`),
                    'click: show it in the sequence view',
                  ].join(' · ')}
                >
                  <span className="hb-pip" style={{ background: consensusRampHex(color, r.frequency), width: 4, height: 4 }} />
                  {r.masterIndex}
                  <span className="n">{Math.round(r.frequency * 100)}%</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
