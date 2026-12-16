// src/store/slices/chainFocusSlice.ts
import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { RootState } from '../store';

interface ChainFocusState {
  hoveredChainKey: string | null;
  selectedChainKey: string | null;
  // Set while the user hovers an "expert-mode" action icon in the sidebar so
  // the pill's Expert Mode button can highlight in sympathy.
  expertHintActive: boolean;
  // The structure workspace's side panel (the Structure panel) is shown. The rail's button
  // and a drag of the panel's edge both change it.
  sidePanelOpen: boolean;
}

const initialState: ChainFocusState = {
  hoveredChainKey: null,
  selectedChainKey: null,
  expertHintActive: false,
  sidePanelOpen: true,
};

export const chainFocusSlice = createSlice({
  name: 'chainFocus',
  initialState,
  reducers: {
    setHoveredChain: (state, action: PayloadAction<string | null>) => {
      state.hoveredChainKey = action.payload;
    },
    setSelectedChain: (state, action: PayloadAction<string | null>) => {
      state.selectedChainKey = action.payload;
    },
    toggleSelectedChain: (state, action: PayloadAction<string>) => {
      state.selectedChainKey =
        state.selectedChainKey === action.payload ? null : action.payload;
    },
    setExpertHintActive: (state, action: PayloadAction<boolean>) => {
      state.expertHintActive = action.payload;
    },
    setSidePanelOpen: (state, action: PayloadAction<boolean>) => {
      state.sidePanelOpen = action.payload;
    },
    clearFocus: state => ({ ...initialState, sidePanelOpen: state.sidePanelOpen }),
  },
});

export const {
  setHoveredChain,
  setSelectedChain,
  toggleSelectedChain,
  setExpertHintActive,
  setSidePanelOpen,
  clearFocus,
} = chainFocusSlice.actions;

export const selectHoveredChainKey = (state: RootState) =>
  state.chainFocus.hoveredChainKey;

export const selectSelectedChainKey = (state: RootState) =>
  state.chainFocus.selectedChainKey;

export const selectExpertHintActive = (state: RootState) =>
  state.chainFocus.expertHintActive;

export const selectSidePanelOpen = (state: RootState) =>
  state.chainFocus.sidePanelOpen;

export default chainFocusSlice.reducer;