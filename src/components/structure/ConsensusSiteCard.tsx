'use client';

import { X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { selectLigandOverrides } from '@/store/slices/colorOverridesSlice';
import {
  RARE_CONTACT_FLOOR,
  selectConsensusRareShown,
  setConsensusRareShown,
  type ConsensusSite,
} from '@/store/slices/consensusSitesSlice';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import { consensusRampHex } from '@/lib/colors/consensusRamp';
import { byContactKind, contactKindLabel, contactKindShort } from '@/lib/contact_kinds';
import type { MSAHandle } from '@/components/msa/types';
import { familyDisplayName } from './PolymerFamilyToolbox';

interface Props {
  chemId: string;
  sites: ConsensusSite[];
  msaRef: React.RefObject<MSAHandle>;
  onClose: () => void;
}

// MSA padding, in columns, around the position a row points the sequence view at.
const JUMP_PAD = 12;
const FLOOR_PCT = Math.round(RARE_CONTACT_FLOOR * 100);

/**
 * A ligand's consensus site, under its row in the Structure panel: per tubulin family, the
 * entries in which the ligand makes a typed contact, and the positions in contact with the
 * share of those entries and the kinds of contact made. Positions under the floor are one
 * click away. The 3D paint comes from useConsensusSitePaint and follows the same list.
 */
export function ConsensusSiteCard({ chemId, sites, msaRef, onClose }: Props) {
  const dispatch = useAppDispatch();
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const color = resolveLigandColor(ligandOverrides, chemId);
  const rareShown = useAppSelector(state => selectConsensusRareShown(state, chemId));

  return (
    <div className="hb-site">
      <div className="hb-row">
        <span className="hb-label" style={{ flexBasis: 'auto' }}>Consensus site</span>
        <span className="flex-1" />
        <button type="button" className="hb-icon-btn" style={{ width: 17, height: 17 }} onClick={onClose} title="Close">
          <X size={11} strokeWidth={1.5} />
        </button>
      </div>

      {sites.length === 0 && <span className="hb-unit">no contacts recorded</span>}

      {sites.map(site => {
        const ranked = [...site.residues].sort((a, b) => b.frequency - a.frequency || a.masterIndex - b.masterIndex);
        const common = ranked.filter(r => r.frequency >= RARE_CONTACT_FLOOR);
        const rare = ranked.length - common.length;
        const shown = rareShown ? ranked : common;
        return (
          <div key={site.family} className="flex flex-col" style={{ gap: 3 }}>
            <div className="hb-row" style={{ alignItems: 'baseline' }}>
              <span className="hb-label" style={{ flexBasis: 'auto' }}>{familyDisplayName(site.family)}</span>
              <span className="hb-val">{site.structureCount}</span>
              <span className="hb-unit">{site.structureCount === 1 ? 'entry' : 'entries'}</span>
              <span className="hb-val">{shown.length}</span>
              <span className="hb-unit">positions</span>
            </div>
            <div className="max-h-[176px] overflow-y-auto overflow-x-hidden">
              {shown.map(r => {
                const kinds = Object.keys(r.interactions).sort((a, b) => r.interactions[b] - r.interactions[a] || byContactKind(a, b));
                return (
                  <div
                    key={r.masterIndex}
                    className="hb-lrow"
                    style={{ gridTemplateColumns: '6px 30px 32px minmax(0, 1fr)', margin: 0 }}
                    onClick={() => msaRef.current?.jumpToRange(Math.max(1, r.masterIndex - JUMP_PAD), r.masterIndex + JUMP_PAD)}
                    title={[
                      `${r.count} of ${site.structureCount}`,
                      ...kinds.map(kind => `${contactKindLabel(kind)} ${r.interactions[kind]}`),
                    ].join(' · ')}
                  >
                    <span className="hb-pip" style={{ background: consensusRampHex(color, r.frequency) }} />
                    <span className="id">{r.masterIndex}</span>
                    <span className="n" style={{ textAlign: 'right' }}>{Math.round(r.frequency * 100)}%</span>
                    <span className="nm">{kinds.map(kind => `${contactKindShort(kind)} ${r.interactions[kind]}`).join(' · ')}</span>
                  </div>
                );
              })}
            </div>
            {rare > 0 && (
              <button
                type="button"
                className="hb-g-row hb-g-ghost"
                style={{ height: 19, paddingLeft: 0 }}
                onClick={() => dispatch(setConsensusRareShown({ chemId, shown: !rareShown }))}
              >
                {rareShown ? `hide ${rare} under ${FLOOR_PCT}%` : `+ ${rare} under ${FLOOR_PCT}%`}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
