// Projects the consensus binding sites that are switched on (consensusSitesSlice) onto the
// chains in view, as an underlay for useViewerSync: it merges this with the annotation paint
// into one applyColorscheme call, since that call resets every colour before painting.
//
// Scope. Overview: every chain of the contacted family in the loaded entry. Chain view: the
// active chain and whatever is aligned to it, which is the case of interest, because aligned
// chains from entries without the ligand get the site through their own index maps.

import { useEffect, useMemo } from 'react';
import { Color } from 'molstar/lib/mol-util/color';
import { useAppDispatch, useAppSelector } from '@/store/store';
import {
  RARE_CONTACT_FLOOR,
  clearAllConsensusSites,
  selectConsensusRareShownAll,
  selectConsensusSites,
} from '@/store/slices/consensusSitesSlice';
import { selectLigandOverrides } from '@/store/slices/colorOverridesSlice';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import { consensusRampHex } from '@/lib/colors/consensusRamp';
import { getFamilyForChain, type StructureProfile } from '@/lib/profile_utils';
import { makeChainKey } from '@/lib/chain_key';
import type { AlignedStructure, ResidueColoring } from '@/components/molstar/core/types';
import type { PaintOverlay } from './useViewerSync';

const NO_OVERLAY: PaintOverlay = { primary: [], aligned: {}, key: '' };

interface Options {
  loadedStructure: string | null;
  profile: StructureProfile | null;
  isMonomerView: boolean;
  activeChainId: string | null;
  alignedStructures: AlignedStructure[];
}

export function useConsensusSitePaint({ loadedStructure, profile, isMonomerView, activeChainId, alignedStructures }: Options): PaintOverlay {
  const dispatch = useAppDispatch();
  const sitesByChem = useAppSelector(selectConsensusSites);
  const rareShown = useAppSelector(selectConsensusRareShownAll);
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const positionMappings = useAppSelector(state => state.sequenceRegistry.positionMappings);

  // A consensus site belongs to the ligand rows of one entry: drop them when the entry changes.
  useEffect(() => {
    dispatch(clearAllConsensusSites());
  }, [loadedStructure, dispatch]);

  return useMemo(() => {
    const chemIds = Object.keys(sitesByChem).sort();
    if (chemIds.length === 0 || !profile) return NO_OVERLAY;

    const primary: ResidueColoring[] = [];
    const aligned: Record<string, ResidueColoring[]> = {};
    const activeFamily = isMonomerView && activeChainId ? getFamilyForChain(profile, activeChainId) : undefined;
    const keyParts: string[] = [isMonomerView ? `chain:${activeChainId}` : 'overview'];

    for (const chemId of chemIds) {
      const base = resolveLigandColor(ligandOverrides, chemId);
      // The paint follows the card's list: positions under the floor only when they are shown.
      const withRare = !!rareShown[chemId];
      keyParts.push(`${chemId}:${base}:${withRare ? 'all' : 'common'}`);

      for (const site of sitesByChem[chemId]) {
        const colorAt = site.residues.filter(r => withRare || r.frequency >= RARE_CONTACT_FLOOR).map(r => ({
          masterIndex: r.masterIndex,
          color: Color(parseInt(consensusRampHex(base, r.frequency).slice(1), 16)),
        }));

        // Chains of the loaded entry, through the index maps in its profile.
        for (const poly of profile.polypeptides) {
          if (isMonomerView && poly.auth_asym_id !== activeChainId) continue;
          const entity = profile.entities[poly.entity_id];
          if (!entity || !('family' in entity) || entity.family !== site.family) continue;
          if (!('chain_index_mappings' in entity) || !entity.chain_index_mappings) continue;
          const masterToAuth = entity.chain_index_mappings[poly.auth_asym_id]?.master_to_auth_seq_id;
          if (!masterToAuth) continue;
          let painted = 0;
          for (const { masterIndex, color } of colorAt) {
            const authSeqId = masterToAuth[String(masterIndex)];
            if (authSeqId == null) continue;
            primary.push({ chainId: poly.auth_asym_id, authSeqId, color });
            painted++;
          }
          keyParts.push(`${poly.auth_asym_id}:${site.family}:${painted}`);
        }

        // Chains aligned to the active one, through the maps the alignment registered.
        if (isMonomerView && activeFamily === site.family) {
          for (const a of alignedStructures) {
            const chainKey = makeChainKey(a.sourcePdbId, a.sourceChainId);
            const mapping = positionMappings[chainKey];
            if (!mapping) continue;
            const colorings = (aligned[chainKey] ??= []);
            let painted = 0;
            for (const { masterIndex, color } of colorAt) {
              const authSeqId = mapping[masterIndex];
              if (authSeqId == null) continue;
              colorings.push({ chainId: a.sourceChainId, authSeqId, color });
              painted++;
            }
            keyParts.push(`${chainKey}:${painted}`);
          }
        }
      }
    }

    return { primary, aligned, key: keyParts.join('|') };
  }, [sitesByChem, rareShown, ligandOverrides, positionMappings, profile, isMonomerView, activeChainId, alignedStructures]);
}
