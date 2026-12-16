import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../store';

// The consensus binding sites now shown in the structure workspace, keyed by chemical id.
// A consensus site is a ligand's binding site aggregated over every entry in which the ligand
// makes a typed contact with a tubulin family: the master positions in contact and the share of
// those entries in which each is. The ligand rows of the Structure panel turn them on and off;
// useConsensusSitePaint projects them onto the chains in view.

/** Positions in contact in a smaller share of the entries are listed one click away. */
export const RARE_CONTACT_FLOOR = 0.1;

export interface ConsensusSiteResidue {
  masterIndex: number;
  /** Entries in which the position is in contact. */
  count: number;
  /** count / structureCount, in [0, 1]. */
  frequency: number;
  /** Kind of contact (hydrogen_bond, hydrophobic, water_bridge, ...) to the number of entries in which the position makes it. */
  interactions: Record<string, number>;
}

export interface ConsensusSite {
  family: string;
  /** Entries in which the ligand makes a typed contact with this family. */
  structureCount: number;
  residues: ConsensusSiteResidue[];
}

interface ConsensusSitesState {
  byChemId: Record<string, ConsensusSite[]>;
  /** Compounds whose positions under the floor are listed and painted too. */
  rareShown: Record<string, boolean>;
}

const initialState: ConsensusSitesState = { byChemId: {}, rareShown: {} };

export const consensusSitesSlice = createSlice({
  name: 'consensusSites',
  initialState,
  reducers: {
    setConsensusSites(state, action: PayloadAction<{ chemId: string; sites: ConsensusSite[] }>) {
      state.byChemId[action.payload.chemId] = action.payload.sites;
    },
    setConsensusRareShown(state, action: PayloadAction<{ chemId: string; shown: boolean }>) {
      if (action.payload.shown) state.rareShown[action.payload.chemId] = true;
      else delete state.rareShown[action.payload.chemId];
    },
    clearConsensusSites(state, action: PayloadAction<string>) {
      delete state.byChemId[action.payload];
      delete state.rareShown[action.payload];
    },
    clearAllConsensusSites(state) {
      state.byChemId = {};
      state.rareShown = {};
    },
  },
});

export const { setConsensusSites, setConsensusRareShown, clearConsensusSites, clearAllConsensusSites } = consensusSitesSlice.actions;

export const selectConsensusSites = (state: RootState) => state.consensusSites.byChemId;
export const selectConsensusSitesFor = (state: RootState, chemId: string): ConsensusSite[] | undefined =>
  state.consensusSites.byChemId[chemId];

export const selectConsensusRareShownAll = (state: RootState) => state.consensusSites.rareShown;
export const selectConsensusRareShown = (state: RootState, chemId: string): boolean =>
  state.consensusSites.rareShown[chemId] ?? false;

export default consensusSitesSlice.reducer;
