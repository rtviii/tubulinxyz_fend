import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../store';

// The consensus binding sites now shown in the structure workspace, keyed by chemical id.
// A consensus site is a ligand's binding site aggregated over every entry that contains it:
// for a tubulin family, the master positions in contact and the fraction of entries in which
// each is contacted. The ligand rows of the Structure panel turn them on and off;
// useConsensusSitePaint projects them onto the chains in view.

/** What counts as contact: within 5 A of the ligand, or making a typed contact with it. */
export type ConsensusContact = 'shell' | 'interacting';

export interface ConsensusSiteResidue {
  masterIndex: number;
  /** Entries in which the position is contacted. */
  count: number;
  /** count / structureCount, in [0, 1]. */
  frequency: number;
  /** Kind of contact (hydrogen_bond, hydrophobic, water_bridge, ...) to the number of entries in which the position makes it. */
  interactions: Record<string, number>;
}

export interface ConsensusSite {
  family: string;
  contact: ConsensusContact;
  /** Entries behind the frequencies: all that contain the ligand on this family (shell), or those among them that carry typed contacts (interacting). */
  structureCount: number;
  /** Entries that carry typed contacts, whatever the mode. */
  typedCount: number;
  residues: ConsensusSiteResidue[];
}

interface ConsensusSitesState {
  byChemId: Record<string, ConsensusSite[]>;
  /** The mode each shown compound was fetched in (its site list can be empty). */
  contactByChemId: Record<string, ConsensusContact>;
}

const initialState: ConsensusSitesState = { byChemId: {}, contactByChemId: {} };

export const consensusSitesSlice = createSlice({
  name: 'consensusSites',
  initialState,
  reducers: {
    setConsensusSites(state, action: PayloadAction<{ chemId: string; sites: ConsensusSite[]; contact?: ConsensusContact }>) {
      state.byChemId[action.payload.chemId] = action.payload.sites;
      state.contactByChemId[action.payload.chemId] = action.payload.contact ?? 'shell';
    },
    clearConsensusSites(state, action: PayloadAction<string>) {
      delete state.byChemId[action.payload];
      delete state.contactByChemId[action.payload];
    },
    clearAllConsensusSites(state) {
      state.byChemId = {};
      state.contactByChemId = {};
    },
  },
});

export const { setConsensusSites, clearConsensusSites, clearAllConsensusSites } = consensusSitesSlice.actions;

export const selectConsensusSites = (state: RootState) => state.consensusSites.byChemId;
export const selectConsensusSitesFor = (state: RootState, chemId: string): ConsensusSite[] | undefined =>
  state.consensusSites.byChemId[chemId];

export const selectConsensusContactFor = (state: RootState, chemId: string): ConsensusContact =>
  state.consensusSites.contactByChemId[chemId] ?? 'shell';

export default consensusSitesSlice.reducer;
