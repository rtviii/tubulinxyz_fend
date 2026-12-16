// src/components/msa/types.ts

/** Group heads in the display list: 'spacer' rows that carry a name (the group's title) and, in
 *  `layerLabel`, its meta. The grid leaves them blank but for a rule; the gutter draws the head. */
export const REFERENCE_HEAD_ID = '__head__reference__';
export const STRUCTURES_HEAD_ID = '__head__structures__';

export interface MSAHandle {
  redraw: () => void;
  jumpToRange: (start: number, end: number) => void;
  setColorScheme: (scheme: string) => void;
  setHighlight: (start: number, end: number) => void;
  setCellHighlight: (row: number, column: number) => void;
  setCrosshairHighlight: (row: number, column: number) => void;
  clearHighlight: () => void;
  setSelectionHighlight: (row: number, column: number) => void;
  clearSelectionHighlight: () => void;
  applyPositionColors: (colors: Record<number, string>) => void;
  applyCellColors: (colors: Record<string, string>) => void;
  clearPositionColors: () => void;
  /** Select a structural residue by chainKey and MSA master index. `additive` (a Shift-click)
   *  adds it to what is selected, or takes it out; otherwise it replaces the selection. */
  selectResidueByChainKey: (chainKey: string, masterIdx: number, authSeqId: number, additive?: boolean) => void;
}