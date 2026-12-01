// src/store/slices/sequence_registry.ts
import { createSlice, PayloadAction, createSelector } from '@reduxjs/toolkit';
import { RootState } from '../store';

export interface ChainRef {
  pdbId: string;
  chainId: string;
}

export type SequenceOriginType = 'master' | 'custom' | 'pdb' | 'auxiliary' | 'synthetic' | 'spacer';

export interface MsaSequence {
  id: string;
  name: string;
  sequence: string;
  rowIndex: number;
  originType: SequenceOriginType;
  chainRef?: ChainRef;
  family?: string;
  organism?: string;
  isotype?: string;
  /** For auxiliary tracks: the id of the parent sequence this track belongs to */
  parentSequenceId?: string;
  /** Layer identifier, e.g. 'variants', 'ligand:GTP', 'ptm:acetylation' */
  layerType?: string;
  /** Display label for the label panel, e.g. "variants", "GTP contacts" */
  layerLabel?: string;
  /** For auxiliary tracks: how many marks the layer has, shown at the end of its label row */
  layerCount?: number;
}

export type PositionMapping = Record<number, number>;

interface SequenceRegistryState {
  sequences: Record<string, MsaSequence>;
  positionMappings: Record<string, PositionMapping>;
  selectedSequenceId: string | null;
  nextRowIndex: number;
}

const initialState: SequenceRegistryState = {
  sequences: {},
  positionMappings: {},
  selectedSequenceId: null,
  nextRowIndex: 0,
};

export const sequenceRegistrySlice = createSlice({
  name: 'sequenceRegistry',
  initialState,
  reducers: {
    addSequence: (state, action: PayloadAction<{
      id: string;
      name: string;
      sequence: string;
      originType: SequenceOriginType;
      chainRef?: ChainRef;
      family?: string;
      organism?: string;
      isotype?: string;
    }>) => {
      const { id, name, sequence, originType, chainRef, family, organism, isotype } = action.payload;
      const existingRowIndex = state.sequences[id]?.rowIndex;

      state.sequences[id] = {
        id,
        name,
        sequence,
        rowIndex: existingRowIndex ?? state.nextRowIndex,
        originType,
        chainRef,
        family,
        organism,
        isotype,
      };

      if (existingRowIndex === undefined) {
        state.nextRowIndex += 1;
      }
    },

    setPositionMapping: (state, action: PayloadAction<{
      sequenceId: string;
      mapping: PositionMapping;
    }>) => {
      state.positionMappings[action.payload.sequenceId] = action.payload.mapping;
    },

    setSelectedSequence: (state, action: PayloadAction<string | null>) => {
      state.selectedSequenceId = action.payload;
    },

    toggleSelectedSequence: (state, action: PayloadAction<string>) => {
      if (state.selectedSequenceId === action.payload) {
        state.selectedSequenceId = null;
      } else {
        state.selectedSequenceId = action.payload;
      }
    },

    removeSequence: (state, action: PayloadAction<string>) => {
      const id = action.payload;
      
      // Clear selection if we're removing the selected sequence
      if (state.selectedSequenceId === id) {
        state.selectedSequenceId = null;
      }
      
      delete state.sequences[id];
      delete state.positionMappings[id];

      const sorted = Object.values(state.sequences).sort((a, b) => a.rowIndex - b.rowIndex);
      sorted.forEach((seq, idx) => {
        state.sequences[seq.id].rowIndex = idx;
      });
      state.nextRowIndex = sorted.length;
    },

    clearPdbSequences: (state) => {
      Object.keys(state.sequences).forEach(id => {
        if (state.sequences[id].originType === 'pdb') {
          delete state.sequences[id];
          delete state.positionMappings[id];
        }
      });

      // Clear selection if it was a pdb sequence
      if (state.selectedSequenceId && !state.sequences[state.selectedSequenceId]) {
        state.selectedSequenceId = null;
      }

      const sorted = Object.values(state.sequences).sort((a, b) => a.rowIndex - b.rowIndex);
      sorted.forEach((seq, idx) => {
        state.sequences[seq.id].rowIndex = idx;
      });
      state.nextRowIndex = sorted.length;
    },

    clearAllSequences: () => initialState,
  },
});

export const {
  addSequence,
  setPositionMapping,
  setSelectedSequence,
  toggleSelectedSequence,
  removeSequence,
  clearPdbSequences,
  clearAllSequences,
} = sequenceRegistrySlice.actions;

// ============================================================
// STABLE EMPTY REFERENCES
// ============================================================

const EMPTY_SEQUENCES: Record<string, MsaSequence> = {};
const EMPTY_MAPPINGS: Record<string, PositionMapping> = {};
const EMPTY_SEQUENCE_ARRAY: MsaSequence[] = [];
const EMPTY_GROUPS: { title: string; sequences: MsaSequence[] }[] = [];

// ============================================================
// Base Selectors
// ============================================================

const selectSequencesMap = (state: RootState): Record<string, MsaSequence> => 
  state.sequenceRegistry?.sequences ?? EMPTY_SEQUENCES;

const selectPositionMappingsMap = (state: RootState): Record<string, PositionMapping> => 
  state.sequenceRegistry?.positionMappings ?? EMPTY_MAPPINGS;

export const selectSelectedSequenceId = (state: RootState): string | null =>
  state.sequenceRegistry?.selectedSequenceId ?? null;

// ============================================================
// Derived Selectors
// ============================================================

export const selectOrderedSequences = createSelector(
  [selectSequencesMap],
  (sequences): MsaSequence[] => {
    const values = Object.values(sequences);
    if (values.length === 0) return EMPTY_SEQUENCE_ARRAY;
    return values.sort((a, b) => a.rowIndex - b.rowIndex);
  }
);

export const selectSelectedSequence = createSelector(
  [selectSequencesMap, selectSelectedSequenceId],
  (sequences, selectedId): MsaSequence | null => {
    if (!selectedId) return null;
    return sequences[selectedId] ?? null;
  }
);

export const selectMasterSequences = createSelector(
  [selectOrderedSequences],
  (sequences): MsaSequence[] => {
    const filtered = sequences.filter(s => s.originType === 'master');
    if (filtered.length === 0) return EMPTY_SEQUENCE_ARRAY;
    return filtered;
  }
);

export const selectPdbSequences = createSelector(
  [selectOrderedSequences],
  (sequences): MsaSequence[] => {
    const filtered = sequences.filter(s => s.originType === 'pdb');
    if (filtered.length === 0) return EMPTY_SEQUENCE_ARRAY;
    return filtered;
  }
);

export const selectAddedSequenceGroups = createSelector(
  [selectOrderedSequences],
  (sequences) => {
    const added = sequences.filter(s => s.originType !== 'master');
    if (added.length === 0) return EMPTY_GROUPS;

    const pdbGroups: Record<string, MsaSequence[]> = {};
    const customSeqs: MsaSequence[] = [];

    added.forEach(seq => {
      if (seq.originType === 'pdb' && seq.chainRef) {
        const pdbId = seq.chainRef.pdbId;
        if (!pdbGroups[pdbId]) pdbGroups[pdbId] = [];
        pdbGroups[pdbId].push(seq);
      } else if (seq.originType === 'custom') {
        customSeqs.push(seq);
      }
    });

    const groups: { title: string; sequences: MsaSequence[] }[] = [];

    Object.keys(pdbGroups).sort().forEach(pdbId => {
      groups.push({ title: `Structure: ${pdbId}`, sequences: pdbGroups[pdbId] });
    });

    if (customSeqs.length > 0) {
      groups.push({ title: 'Custom Sequences', sequences: customSeqs });
    }

    return groups;
  }
);

// ============================================================
// Parameterized Selectors
// ============================================================

export const selectSequenceById = createSelector(
  [selectSequencesMap, (_state: RootState, id: string) => id],
  (sequences, id): MsaSequence | null => sequences[id] ?? null
);

export const selectSequenceByChain = createSelector(
  [
    selectSequencesMap, 
    (_state: RootState, pdbId: string, _chainId: string) => pdbId, 
    (_state: RootState, _pdbId: string, chainId: string) => chainId
  ],
  (sequences, pdbId, chainId): MsaSequence | null => {
    return Object.values(sequences).find(
      s => s.originType === 'pdb' &&
        s.chainRef?.pdbId === pdbId &&
        s.chainRef?.chainId === chainId
    ) ?? null;
  }
);

export const selectPositionMapping = createSelector(
  [selectPositionMappingsMap, (_state: RootState, sequenceId: string) => sequenceId],
  (mappings, sequenceId): PositionMapping | null => mappings[sequenceId] ?? null
);

export const selectIsChainAligned = createSelector(
  [
    selectSequencesMap, 
    (_state: RootState, pdbId: string, _chainId: string) => pdbId, 
    (_state: RootState, _pdbId: string, chainId: string) => chainId
  ],
  (sequences, pdbId, chainId): boolean => {
    return Object.values(sequences).some(
      s => s.originType === 'pdb' &&
        s.chainRef?.pdbId === pdbId &&
        s.chainRef?.chainId === chainId
    );
  }
);
export const selectSequencesForFamily = createSelector(
  [
    selectOrderedSequences,
    (_state: RootState, family?: string) => family,
  ],
  (sequences, family): MsaSequence[] => {
    if (!family) return EMPTY_SEQUENCE_ARRAY;
    return sequences.filter(seq => seq.family === family);
  }
);

// ============================================================
// Chain Focus Bridge Selectors
// ============================================================

export const selectSequenceIdForChainKey = createSelector(
  [
    selectSequencesMap,
    (_state: RootState, chainKey: string) => chainKey,
  ],
  (sequences, chainKey): string | null => {
    const underscore = chainKey.indexOf('_');
    if (underscore < 0) return null;
    const pdbId = chainKey.slice(0, underscore);
    const chainId = chainKey.slice(underscore + 1);

    for (const seq of Object.values(sequences)) {
      if (
        seq.chainRef &&
        seq.chainRef.pdbId === pdbId &&
        seq.chainRef.chainId === chainId
      ) {
        return seq.id;
      }
    }
    return null;
  }
);

export const selectChainKeyForSequenceId = createSelector(
  [
    selectSequencesMap,
    (_state: RootState, sequenceId: string) => sequenceId,
  ],
  (sequences, sequenceId): string | null => {
    const seq = sequences[sequenceId];
    if (!seq?.chainRef) return null;
    return `${seq.chainRef.pdbId}_${seq.chainRef.chainId}`;
  }
);
export default sequenceRegistrySlice.reducer;