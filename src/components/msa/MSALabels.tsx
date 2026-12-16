// src/components/msa/MSALabels.tsx
'use client';

// The sequence view's gutter: one label row per row of the grid canvas beside it, in the same
// order and at the same height. Chrome is the hb-g-* classes in globals.css.
//
// A row reads left to right as: what it is (a pip or swatch keyed to what Mol* draws, a name, a
// tag), then, at the far end, a count. On hover the count yields to the row's actions. A switch
// that is off (a hidden chain, a muted layer) keeps its icon in view.

import { Fragment, useContext, useRef, useEffect, useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, X, Info } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import {
  selectSelectedSequenceId,
  MsaSequence,
} from '@/store/slices/sequence_registry';
import {
  setHoveredChain,
  toggleSelectedChain as toggleSelectedChainFocus,
  selectHoveredChainKey,
  selectSelectedChainKey,
} from '@/store/slices/chainFocusSlice';
import {
  setVariantsVisible,
  toggleLigandSite,
  toggleModificationType,
  toggleModificationMuted,
  type ChainAnnotationData,
  type ChainVisibility,
} from '@/store/slices/annotationsSlice';
import { makeChainKey } from '@/lib/chain_key';
import { getHexForFamily } from '@/components/molstar/colors/palette';
import { parseLayerType } from './auxiliary/layerKind';
import { isAuxLayerActive } from './auxiliary/colorProviders';
import { ColorSwatchPicker } from '@/components/ui/ColorSwatchPicker';
import {
  resolveLigandColor,
  resolveVariantColor,
  resolveModificationColor,
} from '@/lib/colors/annotationPaletteResolve';
import {
  setLigandColorOverride,
  clearLigandColorOverride,
  setVariantColorOverride,
  clearVariantColorOverride,
  setModificationColorOverride,
  clearModificationColorOverride,
  selectLigandOverrides,
  selectVariantOverrides,
  selectModificationOverrides,
} from '@/store/slices/colorOverridesSlice';
import type { VariantType } from '@/store/slices/annotationsSlice';
import { PerChainPtmDropdown } from './PerChainPtmDropdown';
import {
  removeTrack,
  toggleTrackVisibility,
  selectAllTracks,
  selectHoveredTrackId,
  COUNT_RAMP,
  type Family,
  type TrackEntry,
} from '@/store/slices/annotationTracksSlice';
import { AddTrackDialog } from './AddTrackDialog';
import { REFERENCE_HEAD_ID } from './types';
import { keepGreek } from '@/components/harbor/controls';
import { StageNumber, StageNumbersContext } from '@/lib/stageViews';

interface MSALabelsProps {
  sequences: MsaSequence[];
  rowHeight: number;
  scrollTop: number;
  /** Unused here: the gutter has a set width. Kept for ResizableMSAContainer until that is removed. */
  onWidthCalculated?: (width: number) => void;
  visibleChainKeys?: Set<string>;
  onToggleChainVisibility?: (chainKey: string) => void;
  onSoloChain?: (chainKey: string) => void;
  expandedSequences?: Set<string>;
  onToggleExpand?: (seqId: string) => void;
  onAddAlignment?: () => void;
  primaryPdbId?: string | null;
  primaryChainId?: string | null;
  onRemoveAlignedChain?: (chainKey: string) => void;
  /** The Reference group's head opens and closes the reference sequences. */
  showMasters?: boolean;
  onShowMastersChange?: (show: boolean) => void;
}

const FAMILY_GREEK: Record<string, string> = {
  tubulin_alpha: 'α',
  tubulin_beta: 'β',
  tubulin_gamma: 'γ',
  tubulin_delta: 'δ',
  tubulin_epsilon: 'ε',
};

interface ParsedLabel {
  name: string;
  species: string;
  structure: string;
  isotype: string;
}

function parseLabel(seq: MsaSequence): ParsedLabel {
  if (seq.originType === 'pdb' && seq.chainRef) {
    return {
      name: '',
      species: seq.organism ?? '',
      structure: `${seq.chainRef.pdbId}:${seq.chainRef.chainId}`,
      isotype: seq.isotype ?? '',
    };
  }
  if (seq.originType === 'master') return parseMasterLabel(seq.name);
  return { name: seq.name, species: '', structure: '', isotype: '' };
}

function parseMasterLabel(name: string): ParsedLabel {
  // Parse UniProt-style FASTA IDs: "sp|Q9H4B7|TBB1_HUMAN"
  const parts = name.split('|');
  if (parts.length >= 3) {
    const entry = parts[2]; // e.g. "TBB1_HUMAN"
    const underIdx = entry.lastIndexOf('_');
    if (underIdx > 0) {
      return { name: entry.substring(0, underIdx), species: entry.substring(underIdx + 1), structure: '', isotype: '' };
    }
    return { name: entry, species: '', structure: '', isotype: '' };
  }
  return { name, species: '', structure: '', isotype: '' };
}

function chainKeyForSequence(seq: MsaSequence): string | null {
  if (seq.originType !== 'pdb' || !seq.chainRef) return null;
  return makeChainKey(seq.chainRef.pdbId, seq.chainRef.chainId);
}

const stop = (e: React.MouseEvent) => e.stopPropagation();

export function MSALabels({
  sequences,
  rowHeight,
  scrollTop,
  visibleChainKeys,
  onToggleChainVisibility,
  expandedSequences,
  onToggleExpand,
  onAddAlignment,
  primaryPdbId,
  primaryChainId,
  onRemoveAlignedChain,
  showMasters = true,
  onShowMastersChange,
}: MSALabelsProps) {
  const dispatch = useAppDispatch();
  const selectedId = useAppSelector(selectSelectedSequenceId);
  const hoveredChainKey = useAppSelector(selectHoveredChainKey);
  const selectedChainKey = useAppSelector(selectSelectedChainKey);
  const annotationChains = useAppSelector(state => state.annotations.chains);
  const allTracks = useAppSelector(selectAllTracks);
  const hoveredTrackId = useAppSelector(selectHoveredTrackId);
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const variantOverrides = useAppSelector(selectVariantOverrides);
  const modificationOverrides = useAppSelector(selectModificationOverrides);
  // The numbers of the structures on stage (lib/stageViews), shown in front of their rows.
  const stageNumbers = useContext(StageNumbersContext);

  // Which row's info pop-up is open, and where its button sits on screen. Track rows and
  // chain-scoped rows (variants / ligand / PTM) each have their own.
  const [openTrackInfo, setOpenTrackInfo] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [openChainAuxInfo, setOpenChainAuxInfo] = useState<{ seqId: string; rect: DOMRect } | null>(null);

  const displayedFamilies = useMemo(() => {
    const set = new Set<string>();
    for (const s of sequences) {
      if ((s.originType === 'pdb' || s.originType === 'master') && s.family) set.add(s.family);
    }
    return set;
  }, [sequences]);

  const handleMouseEnter = useCallback((seq: MsaSequence) => {
    const ck = chainKeyForSequence(seq);
    if (ck) dispatch(setHoveredChain(ck));
  }, [dispatch]);

  const handleMouseLeave = useCallback(() => {
    dispatch(setHoveredChain(null));
  }, [dispatch]);

  const handleClick = useCallback((seq: MsaSequence) => {
    const ck = chainKeyForSequence(seq);
    if (ck) dispatch(toggleSelectedChainFocus(ck));
  }, [dispatch]);

  const primaryChainKey = primaryPdbId && primaryChainId ? makeChainKey(primaryPdbId, primaryChainId) : null;

  return (
    <div className="h-full overflow-hidden">
      <div style={{ transform: `translateY(${-scrollTop}px)` }}>
        {sequences.map((seq, idx) => {
          // ── A group head (a named spacer), or a blank gap ──
          if (seq.originType === 'spacer') {
            if (!seq.name) return <div key={seq.id} style={{ height: rowHeight }} aria-hidden="true" />;
            const collapsible = seq.id === REFERENCE_HEAD_ID && onShowMastersChange != null;
            return (
              <div
                key={seq.id}
                className="hb-g-row hb-g-head"
                style={{ height: rowHeight }}
                role={collapsible ? 'button' : undefined}
                onClick={collapsible ? () => onShowMastersChange(!showMasters) : undefined}
                title={collapsible ? (showMasters ? 'Hide the reference sequences' : 'Show the reference sequences') : undefined}
              >
                {collapsible && <span className="hb-g-car" data-open={showMasters ? '' : undefined}>{'▶'}</span>}
                <span className="hb-sec-title">{seq.name}</span>
                <span className="hb-sec-rule" />
                {seq.layerLabel && <span className="hb-sec-meta">{seq.layerLabel}</span>}
              </div>
            );
          }

          // ── A track row: a layer of its chain (variants, a ligand site, a PTM type) or a global track ──
          if (seq.originType === 'auxiliary') {
            const desc = seq.layerType ? parseLayerType(seq.layerType) : null;
            const chainKey = seq.parentSequenceId ?? '';
            const chainVis = annotationChains[chainKey]?.visibility;
            // Tracks are global; resolve the entry from the tracks slice
            // (desc.id for tracks is the bare hash without 'track_' prefix).
            const trackEntry = desc?.kind === 'track' && desc.id
              ? (allTracks.find(t => t.spec.id === `track_${desc.id}` || t.spec.id === desc.id) ?? null)
              : null;

            // Layer "active" state drives the eye icon.
            //   - track: entry.visibility.visible
            //   - PTM:   selected AND not muted
            //   - others: standard chain visibility flag
            const layerActive = desc
              ? (desc.kind === 'track'
                  ? Boolean(trackEntry?.visibility.visible)
                  : (chainVis
                      ? isAuxLayerActive(desc, chainVis)
                      : desc.kind !== 'ptm'))
              : true;

            // Eye click semantics:
            //   - variants: flip showVariants (paint on/off; row stays)
            //   - ligand:   flip site in visibleLigandIds (paint on/off; row stays)
            //   - ptm:      flip muted state ONLY (paint on/off; row stays).
            //   - track:    flip TrackVisibility.visible.
            const handleToggleLayer = (e: React.MouseEvent) => {
              e.stopPropagation();
              if (!desc) return;
              if (desc.kind === 'track') {
                if (trackEntry) dispatch(toggleTrackVisibility(trackEntry.spec.id));
                return;
              }
              if (!chainKey) return;
              switch (desc.kind) {
                case 'variants':
                  dispatch(setVariantsVisible({ chainKey, visible: !layerActive }));
                  break;
                case 'ligand':
                  if (desc.id) dispatch(toggleLigandSite({ chainKey, siteId: desc.id }));
                  break;
                case 'ptm':
                  if (desc.id) dispatch(toggleModificationMuted({ chainKey, modType: desc.id }));
                  break;
              }
            };

            // X click semantics:
            //   - ptm:   removes the type from visibleModificationTypes.
            //   - track: removes the track entirely (it's global, not chain-scoped).
            //   - others: no delete (data is intrinsic to the chain).
            const handleDeleteLayer = (e: React.MouseEvent) => {
              e.stopPropagation();
              if (!desc) return;
              if (desc.kind === 'track') {
                if (trackEntry) dispatch(removeTrack(trackEntry.spec.id));
                return;
              }
              if (!chainKey || desc.kind !== 'ptm' || !desc.id) return;
              dispatch(toggleModificationType({ chainKey, modType: desc.id }));
            };

            // The row's swatch, in the colour its marks are drawn with. Chain layers open the
            // colour picker; a variants row has one swatch per variant type.
            let swatches: React.ReactNode = null;
            if (desc?.kind === 'ligand' && desc.id) {
              const site = annotationChains[chainKey]?.data?.ligandSites.find(s => s.id === desc.id);
              const ligandId = site?.ligandId;
              if (ligandId) {
                const color = resolveLigandColor(ligandOverrides, ligandId);
                swatches = (
                  <ColorSwatchPicker
                    color={color}
                    isOverridden={Boolean(ligandOverrides[ligandId])}
                    onChange={(hex) => dispatch(setLigandColorOverride({ key: ligandId, color: hex }))}
                    onReset={() => dispatch(clearLigandColorOverride(ligandId))}
                    title={`Color for ${ligandId}`}
                  >
                    <span className="hb-sw" style={{ backgroundColor: color }} />
                  </ColorSwatchPicker>
                );
              }
            } else if (desc?.kind === 'ptm' && desc.id) {
              const modType = desc.id;
              const color = resolveModificationColor(modificationOverrides, modType);
              swatches = (
                <ColorSwatchPicker
                  color={color}
                  isOverridden={Boolean(modificationOverrides[modType])}
                  onChange={(hex) => dispatch(setModificationColorOverride({ key: modType, color: hex }))}
                  onReset={() => dispatch(clearModificationColorOverride(modType))}
                  title={`Color for ${modType}`}
                >
                  <span className="hb-sw" style={{ backgroundColor: color }} />
                </ColorSwatchPicker>
              );
            } else if (desc?.kind === 'track' && trackEntry) {
              const paint = trackEntry.spec.paint;
              swatches = paint.kind === 'flat' ? (
                <span className="hb-sw" style={{ backgroundColor: paint.color }} title={`Track paint: ${paint.color}`} />
              ) : paint.kind === 'byCount' ? (
                <span className="inline-flex items-center gap-px flex-shrink-0" title="Shaded by the number of records at each position: pale = few, dark = many">
                  {COUNT_RAMP.map(c => (
                    <span key={c} className="inline-block w-[3px] h-[7px] rounded-[1px]" style={{ backgroundColor: c }} />
                  ))}
                </span>
              ) : (
                // byField: the palette's first few values
                <span className="inline-flex items-center gap-px flex-shrink-0" title="By-field paint">
                  {Object.values(paint.palette).slice(0, 3).map((c, i) => (
                    <span key={i} className="inline-block w-[3px] h-[7px] rounded-[1px]" style={{ backgroundColor: c }} />
                  ))}
                </span>
              );
            } else if (desc?.kind === 'variants') {
              const types: VariantType[] = ['substitution', 'insertion', 'deletion'];
              swatches = (
                <span className="inline-flex items-center gap-px flex-shrink-0">
                  {types.map(t => {
                    const color = resolveVariantColor(variantOverrides, t);
                    return (
                      <ColorSwatchPicker
                        key={t}
                        color={color}
                        isOverridden={Boolean(variantOverrides[t])}
                        onChange={(hex) => dispatch(setVariantColorOverride({ key: t, color: hex }))}
                        onReset={() => dispatch(clearVariantColorOverride(t))}
                        title={`Color for ${t}`}
                      >
                        <span className="inline-block w-[3px] h-[7px] rounded-[1px]" style={{ backgroundColor: color }} />
                      </ColorSwatchPicker>
                    );
                  })}
                </span>
              );
            }

            const isPtmRow = desc?.kind === 'ptm';
            const isTrackRow = desc?.kind === 'track';
            const isDeletable = isPtmRow || isTrackRow;
            // Emphasized when the matching row in the residue popup's
            // "Currently in tracks" list is hovered.
            const isTrackHovered = isTrackRow && !!trackEntry && hoveredTrackId === trackEntry.spec.id;
            const familyLoaded = !trackEntry || displayedFamilies.has(trackEntry.spec.family);

            // What kind of layer, then which one.
            const kindLabel =
              desc?.kind === 'variants' ? 'Variants'
              : desc?.kind === 'ligand' ? 'Site'
              : desc?.kind === 'ptm' ? 'PTM'
              : `${FAMILY_GREEK[seq.family ?? ''] ?? ''} Track`.trim();
            const which = desc?.kind === 'variants' ? 'structural' : seq.name;
            const count =
              trackEntry?.isLoading ? '…'
              : trackEntry?.error ? 'error'
              : seq.layerCount != null ? seq.layerCount.toLocaleString()
              : null;
            const hasInfo = isTrackRow ? Boolean(trackEntry) : Boolean(desc);
            const EyeIcon = layerActive ? Eye : EyeOff;

            return (
              <div
                key={seq.id}
                data-r={idx}
                className="hb-g-row hb-g-trk"
                data-on={isTrackHovered ? '' : undefined}
                data-dim={!layerActive || !familyLoaded ? '' : undefined}
                style={{ height: rowHeight }}
                title={`${seq.layerLabel ?? seq.name}${familyLoaded ? '' : ' (its family is not in this alignment)'}`}
              >
                {swatches}
                <span className="hb-g-sub">{keepGreek(kindLabel)}</span>
                <span className="hb-g-name">{which}</span>
                {isTrackRow && trackEntry?.spec.source === 'ai' && (
                  <span className="hb-tag" title="Added by the assistant">AI</span>
                )}
                <span className="hb-g-end">
                  {count != null && <span className="hb-g-n">{count}</span>}
                  <span className="hb-g-acts">
                    {hasInfo && (
                      <button
                        type="button"
                        className="hb-icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          if (isTrackRow && trackEntry) {
                            setOpenTrackInfo(prev => (prev?.id === trackEntry.spec.id ? null : { id: trackEntry.spec.id, rect }));
                          } else {
                            setOpenChainAuxInfo(prev => (prev?.seqId === seq.id ? null : { seqId: seq.id, rect }));
                          }
                        }}
                        title={isTrackRow ? 'Show how this track was built' : 'Show details'}
                      >
                        <Info size={10} strokeWidth={1.5} />
                      </button>
                    )}
                    {isDeletable && (
                      <button
                        type="button"
                        className="hb-icon-btn"
                        onClick={handleDeleteLayer}
                        title={isTrackRow ? 'Remove this track' : 'Remove this PTM track'}
                      >
                        <X size={10} strokeWidth={1.5} />
                      </button>
                    )}
                  </span>
                  <button
                    type="button"
                    className={`hb-icon-btn hb-g-eye ${layerActive ? '' : 'hb-g-keep'}`}
                    onClick={handleToggleLayer}
                    title={layerActive ? 'Hide its colour' : 'Show its colour'}
                  >
                    <EyeIcon size={10} strokeWidth={1.5} />
                  </button>
                </span>
              </div>
            );
          }

          // ── A sequence row: a reference sequence, or a structure's chain ──
          const ck = chainKeyForSequence(seq);
          const isPdb = seq.originType === 'pdb';
          const isSelected = ck ? ck === selectedChainKey : seq.id === selectedId;
          const isHovered = ck ? ck === hoveredChainKey : false;
          const isExpanded = isPdb && expandedSequences?.has(seq.id);
          const isPrimary = ck != null && ck === primaryChainKey;
          const parsed = parseLabel(seq);
          const isChainVisible = isPdb && ck
            ? (visibleChainKeys ? visibleChainKeys.has(ck) : true)
            : true;
          const VisEyeIcon = isChainVisible ? Eye : EyeOff;

          return (
            <div
              key={seq.id}
              data-r={idx}
              className="hb-g-row"
              data-on={isSelected ? '' : undefined}
              data-hot={isHovered ? '' : undefined}
              data-dim={!isChainVisible ? '' : undefined}
              onClick={() => isPdb && handleClick(seq)}
              onMouseEnter={() => handleMouseEnter(seq)}
              onMouseLeave={handleMouseLeave}
              style={{ height: rowHeight, cursor: isPdb ? 'pointer' : 'default' }}
              title={seq.name}
            >
              {isPdb ? (
                <>
                  {onToggleExpand && (
                    <button
                      type="button"
                      className="hb-g-car"
                      data-open={isExpanded ? '' : undefined}
                      onMouseDown={stop}
                      onClick={(e) => { e.stopPropagation(); onToggleExpand(seq.id); }}
                      title={isExpanded ? 'Fold its tracks' : 'Unfold its tracks (variants, ligand sites, PTMs)'}
                    >
                      {'▶'}
                    </button>
                  )}
                  {ck && stageNumbers[ck] != null && <StageNumber n={stageNumbers[ck]} />}
                  <span className="hb-pip" style={{ background: getHexForFamily(seq.family) }} />
                  <span className="hb-g-name" style={{ fontWeight: isPrimary ? 600 : 500 }}>{parsed.structure}</span>
                  {parsed.isotype && <span className="hb-tag">{parsed.isotype}</span>}
                  {parsed.species && <span className="hb-g-org">{parsed.species}</span>}
                  <span className="hb-g-end">
                    <span className="hb-g-acts">
                      {ck && <PerChainPtmDropdown chainKey={ck} />}
                      {ck && onRemoveAlignedChain && !isPrimary && (
                        <button
                          type="button"
                          className="hb-icon-btn"
                          onMouseDown={stop}
                          onClick={(e) => { e.stopPropagation(); onRemoveAlignedChain(ck); }}
                          title="Remove this aligned chain"
                        >
                          <X size={10} strokeWidth={1.5} />
                        </button>
                      )}
                    </span>
                    {ck && onToggleChainVisibility && (
                      <button
                        type="button"
                        className={`hb-icon-btn hb-g-eye ${isChainVisible ? '' : 'hb-g-keep'}`}
                        onMouseDown={stop}
                        onClick={(e) => { e.stopPropagation(); onToggleChainVisibility(ck); }}
                        title={isChainVisible ? 'Hide in 3D' : 'Show in 3D'}
                      >
                        <VisEyeIcon size={10} strokeWidth={1.5} />
                      </button>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <span className="hb-g-name">{parsed.name}</span>
                  {parsed.species && <span className="hb-g-sub">{parsed.species}</span>}
                </>
              )}
            </div>
          );
        })}

        {onAddAlignment && (
          <button type="button" className="hb-g-row hb-g-ghost" style={{ height: rowHeight }} onClick={onAddAlignment}>
            + add polymer
          </button>
        )}
        <TrackPanelFooter rowHeight={rowHeight} sequences={sequences} />
      </div>

      {openTrackInfo && (() => {
        const entry = allTracks.find(t => t.spec.id === openTrackInfo.id);
        if (!entry) return null;
        return (
          <TrackInfoPopover
            entry={entry}
            anchorRect={openTrackInfo.rect}
            onClose={() => setOpenTrackInfo(null)}
          />
        );
      })()}

      {openChainAuxInfo && (() => {
        const seq = sequences.find(s => s.id === openChainAuxInfo.seqId);
        if (!seq || !seq.layerType) return null;
        const desc = parseLayerType(seq.layerType);
        if (!desc || desc.kind === 'track') return null;
        const chainKey = seq.parentSequenceId ?? '';
        const entry = annotationChains[chainKey];
        if (!entry?.data) return null;
        return (
          <ChainAuxInfoPopover
            desc={desc}
            chainKey={chainKey}
            data={entry.data}
            visibility={entry.visibility}
            anchorRect={openChainAuxInfo.rect}
            onClose={() => setOpenChainAuxInfo(null)}
          />
        );
      })()}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Track panel footer: the "add variants track" row, which opens the FilterSpec builder.
// ---------------------------------------------------------------------------

function TrackPanelFooter({ rowHeight, sequences }: { rowHeight: number; sequences: MsaSequence[] }) {
  const [dialogOpen, setDialogOpen] = useState(false);

  // Family is implicit — derived from the displayed primary chain. The modal
  // doesn't expose a family selector; user opens the modal in the context of
  // whatever family they're viewing.
  const activeFamily = (() => {
    for (const s of sequences) {
      if (s.originType === 'pdb' || s.originType === 'master') {
        if (s.family) return s.family as Family;
      }
    }
    return null;
  })();

  const canOpen = activeFamily !== null;

  return (
    <>
      <button
        type="button"
        className="hb-g-row hb-g-ghost"
        style={{ height: rowHeight }}
        onClick={() => setDialogOpen(true)}
        disabled={!canOpen}
        title={canOpen ? `Add a variants track for ${activeFamily?.replace('tubulin_', '')}` : 'Load a chain first'}
      >
        + add variants track
      </button>
      {dialogOpen && activeFamily && (
        <AddTrackDialog
          family={activeFamily}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// The info pop-up of a track row: a Rule-ladder head, label / value rows, a foot line.
// Portal-rendered beside its button so it can leave the narrow gutter. Closes on a click
// outside, Esc, or its X.
// ---------------------------------------------------------------------------

interface InfoRow {
  label: string;
  value: React.ReactNode;
}

const POPOVER_WIDTH = 320;

const chips = (values: Array<string | number>) => (
  <span className="flex flex-wrap gap-[3px]">
    {values.map((v, i) => <span key={`${v}-${i}`} className="hb-tag">{String(v)}</span>)}
  </span>
);

function InfoPopover({
  title,
  accent,
  rows,
  foot,
  footId,
  anchorRect,
  onClose,
}: {
  title: string;
  accent?: React.ReactNode;
  rows: InfoRow[];
  foot: React.ReactNode;
  footId: string;
  anchorRect: DOMRect;
  onClose: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    // Attached a tick late, so the click that opened the pop-up does not close it.
    const handle = setTimeout(() => document.addEventListener('mousedown', onMouseDown), 0);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(handle);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // To the right of the button; on the left when the right edge is too close.
  const margin = 8;
  const wouldOverflow = anchorRect.right + margin + POPOVER_WIDTH > window.innerWidth;
  const left = wouldOverflow
    ? Math.max(margin, anchorRect.left - POPOVER_WIDTH - margin)
    : anchorRect.right + margin;
  const top = Math.min(Math.max(margin, anchorRect.top), window.innerHeight - 400);

  return createPortal(
    <div
      ref={popoverRef}
      className="hb-pop fixed z-50 flex flex-col"
      style={{ top, left, width: POPOVER_WIDTH, maxHeight: 'min(400px, calc(100vh - 48px))' }}
    >
      <div className="hb-sec-head flex-shrink-0 pl-[11px] pr-1.5 pt-1.5">
        {accent}
        <span className="hb-sec-title min-w-0 overflow-hidden text-ellipsis" title={title}>{title}</span>
        <span className="hb-sec-rule" />
        <button type="button" className="hb-icon-btn" style={{ width: 16, height: 16 }} onClick={onClose} title="Close">
          <X size={10} strokeWidth={1.5} />
        </button>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 px-[11px] py-2 overflow-y-auto min-h-0">
        {rows.map((r, i) => (
          <Fragment key={i}>
            <span className="hb-label">{r.label}</span>
            <span className="min-w-0">{r.value}</span>
          </Fragment>
        ))}
      </div>
      <div className="flex-shrink-0 flex items-center justify-between gap-3 px-[11px] py-1.5 border-t border-hb-line">
        <span className="hb-label">{foot}</span>
        <span className="hb-label min-w-0 overflow-hidden text-ellipsis normal-case" style={{ color: 'var(--hb-ink-4)' }} title={footId}>
          {footId}
        </span>
      </div>
    </div>,
    document.body,
  );
}

const counted = (n: number, unit: string) => (
  <><span className="hb-val">{n.toLocaleString()}</span> {unit}{n === 1 ? '' : 's'}</>
);

// ---------------------------------------------------------------------------
// TrackInfoPopover: the FilterSpec a global track was built from.
// ---------------------------------------------------------------------------

function TrackInfoPopover({
  entry,
  anchorRect,
  onClose,
}: {
  entry: TrackEntry;
  anchorRect: DOMRect;
  onClose: () => void;
}) {
  const spec = entry.spec.filters;
  const paint = entry.spec.paint;

  // One row per filter field that is present and non-empty on the active FilterSpec variant.
  const rows: InfoRow[] = [
    { label: 'Kind', value: <span className="hb-val">{spec.kind}</span> },
    { label: 'Family', value: <span className="hb-val">{spec.family.replace('tubulin_', '')}</span> },
  ];
  const pushChips = (label: string, values: (string | number)[] | undefined) => {
    if (values && values.length > 0) rows.push({ label, value: chips(values) });
  };
  const pushRange = (range: [number, number] | null | undefined) => {
    if (range) rows.push({ label: 'Position range', value: <span className="hb-val">{range[0]}–{range[1]}</span> });
  };

  if (spec.kind === 'variants') {
    pushChips('Sources', spec.sources);
    pushChips('Wild-type', spec.wild_type_aas);
    pushChips('Observed', spec.observed_aas);
    pushChips('UniProt IDs', spec.uniprot_ids);
    pushChips('Co-occurs PTM', spec.co_occurs_with_mod_type);
    pushChips('Species', spec.species_names);
    pushChips('Phenotype contains', spec.phenotype_contains);
    pushRange(spec.position_range);
    if (spec.indel_present != null) {
      rows.push({ label: 'Indel only', value: <span className="hb-val">{spec.indel_present ? 'yes' : 'no'}</span> });
    }
  } else if (spec.kind === 'modifications') {
    pushChips('Mod types', spec.modification_types);
    pushChips('UniProt IDs', spec.uniprot_ids);
    pushChips('Tax IDs', spec.species_tax_ids);
    pushChips('Species names', spec.species_names);
    pushChips('Evidence source', spec.evidence_source);
    pushChips('Phenotype contains', spec.phenotype_contains);
    pushRange(spec.position_range);
    if (spec.co_occurs_with_variant) {
      rows.push({ label: 'Co-occurs with variant', value: <span className="hb-val">yes</span> });
    }
  } else if (spec.kind === 'binding_contacts') {
    pushChips('Chemical IDs', spec.chemical_ids);
    pushChips('Structure IDs', spec.structure_ids);
  }

  const matched = entry.resolved?.length;

  return (
    <InfoPopover
      title={entry.spec.label}
      accent={paint.kind === 'flat' ? <span className="hb-sw" style={{ backgroundColor: paint.color }} /> : undefined}
      rows={rows}
      foot={
        entry.isLoading ? 'resolving…'
        : entry.error ? <span style={{ color: 'var(--hb-bad-ink)' }}>error</span>
        : matched != null ? <>{counted(matched, 'position')} matched</>
        : 'not yet resolved'
      }
      footId={entry.spec.id}
      anchorRect={anchorRect}
      onClose={onClose}
    />
  );
}

// ---------------------------------------------------------------------------
// ChainAuxInfoPopover: a chain-scoped row (variants / ligand / PTM), read from the chain's
// annotation data and visibility.
// ---------------------------------------------------------------------------

function ChainAuxInfoPopover({
  desc,
  chainKey,
  data,
  visibility,
  anchorRect,
  onClose,
}: {
  desc: NonNullable<ReturnType<typeof parseLayerType>>;
  chainKey: string;
  data: ChainAnnotationData;
  visibility: ChainVisibility;
  anchorRect: DOMRect;
  onClose: () => void;
}) {
  const ligandOverrides = useAppSelector(selectLigandOverrides);
  const modificationOverrides = useAppSelector(selectModificationOverrides);

  let title = '';
  let accent: React.ReactNode = undefined;
  let foot: React.ReactNode = '';
  const rows: InfoRow[] = [{ label: 'Chain', value: <span className="hb-val">{chainKey}</span> }];

  if (data.family) {
    rows.push({ label: 'Family', value: <span className="hb-val">{data.family.replace('tubulin_', '')}</span> });
  }
  if (data.speciesFullName) {
    rows.push({
      label: 'Source organism',
      value: (
        <span>
          <i>{data.speciesFullName}</i>
          {data.taxId != null && <span className="hb-val" style={{ color: 'var(--hb-ink-3)' }}> tax {data.taxId}</span>}
        </span>
      ),
    });
  }

  if (desc.kind === 'variants') {
    title = 'Variants';
    const byType: Record<string, number> = {};
    for (const v of data.variants) byType[v.type] = (byType[v.type] ?? 0) + 1;
    const structural = data.variants.filter(v => v.source === 'structural').length;
    const literature = data.variants.filter(v => v.source === 'morisette').length;
    const other = data.variants.length - structural - literature;
    const tally = (entries: Array<[string, number]>) => (
      <span className="flex flex-wrap gap-[3px]">
        {entries.map(([k, n]) => (
          <span key={k} className="hb-tag">{k}<span style={{ color: 'var(--hb-ink-4)', fontWeight: 400 }}>{n}</span></span>
        ))}
      </span>
    );
    rows.push({ label: 'Type breakdown', value: tally(Object.entries(byType).map(([t, n]) => [t.slice(0, 3), n])) });
    rows.push({
      label: 'Sources',
      value: tally([['structural', structural], ['literature', literature], ...(other > 0 ? [['other', other] as [string, number]] : [])]),
    });
    foot = counted(data.variants.length, 'variant');
  } else if (desc.kind === 'ligand') {
    const site = data.ligandSites.find(s => s.id === desc.id);
    const named = site?.ligandName && site.ligandName !== site.ligandId;
    title = site ? `${site.ligandId}${named ? ` — ${site.ligandName}` : ''}` : 'Ligand';
    if (site) {
      accent = <span className="hb-sw" style={{ backgroundColor: resolveLigandColor(ligandOverrides, site.ligandId) }} />;
      rows.push({ label: 'Ligand ID', value: <span className="hb-val">{site.ligandId}</span> });
      if (named) rows.push({ label: 'Name', value: <span>{site.ligandName}</span> });
      rows.push({
        label: 'Ligand chain',
        value: <span className="hb-val">{site.ligandChain}{site.ligandAuthSeqId != null ? `/${site.ligandAuthSeqId}` : ''}</span>,
      });
      if (site.drugbankId) {
        rows.push({
          label: 'DrugBank',
          value: (
            <a
              href={`https://go.drugbank.com/drugs/${site.drugbankId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hb-val hover:underline"
              style={{ color: 'var(--hb-head-accent)' }}
            >
              {site.drugbankId}
            </a>
          ),
        });
      }
      if (site.authSeqIds.length > 0) rows.push({ label: 'Contact residues', value: chips(site.authSeqIds) });
      foot = counted(site.residueCount, 'contact residue');
    }
  } else if (desc.kind === 'ptm') {
    const modType = desc.id ?? '';
    title = modType || 'Modification';
    if (modType) accent = <span className="hb-sw" style={{ backgroundColor: resolveModificationColor(modificationOverrides, modType) }} />;

    const includedSet = new Set(visibility.includedSpeciesTaxIds ?? []);
    const allOfType = data.modifications.filter(m => m.modificationType === modType);
    const inSelection = allOfType.filter(m => m.taxId != null && includedSet.has(m.taxId));

    // Every species with records of this type, not just the selected ones, so what is available
    // reads against what is on.
    const taxBuckets = new Map<number, { name: string | null; total: number; selected: number }>();
    for (const m of allOfType) {
      if (m.taxId == null) continue;
      const bucket = taxBuckets.get(m.taxId) ?? { name: m.speciesFullName ?? m.species ?? null, total: 0, selected: 0 };
      bucket.total += 1;
      if (includedSet.has(m.taxId)) bucket.selected += 1;
      taxBuckets.set(m.taxId, bucket);
    }
    const orderedTaxa = Array.from(taxBuckets.entries()).sort((a, b) => b[1].total - a[1].total);

    rows.push({
      label: 'Species',
      value: (
        <span className="flex flex-col gap-0.5">
          {orderedTaxa.map(([taxId, b]) => {
            const active = b.selected > 0;
            return (
              <span
                key={taxId}
                className="flex items-center gap-1.5"
                style={active ? undefined : { color: 'var(--hb-ink-4)' }}
                title={`tax ${taxId}: ${active ? 'included' : 'not in the current selection'}`}
              >
                <span className="hb-pip" style={active ? { background: 'var(--hb-accent)' } : undefined} />
                <i className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{b.name ?? `tax ${taxId}`}</i>
                <span className="hb-val" style={{ color: 'inherit' }}>{active ? b.selected : b.total}</span>
              </span>
            );
          })}
          {orderedTaxa.length === 0 && <span style={{ color: 'var(--hb-ink-4)' }}>none</span>}
        </span>
      ),
    });

    // What the selected records annotate, most frequent first.
    const phenoCounts: Record<string, number> = {};
    for (const m of inSelection) {
      if (m.phenotype) phenoCounts[m.phenotype] = (phenoCounts[m.phenotype] ?? 0) + 1;
    }
    const topPhenotypes = Object.entries(phenoCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (topPhenotypes.length > 0) {
      rows.push({
        label: 'Top phenotypes',
        value: (
          <span className="flex flex-col gap-0.5">
            {topPhenotypes.map(([p, n]) => (
              <span key={p} className="flex items-baseline gap-1.5">
                <span className="hb-val w-6 text-right flex-shrink-0" style={{ color: 'var(--hb-ink-4)' }}>{'×'}{n}</span>
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={p}>{p}</span>
              </span>
            ))}
          </span>
        ),
      });
    }

    foot = counted(inSelection.length, 'record');
  }

  return (
    <InfoPopover
      title={title}
      accent={accent}
      rows={rows}
      foot={foot}
      footId={`${desc.kind}${desc.id ? `:${desc.id}` : ''}`}
      anchorRect={anchorRect}
      onClose={onClose}
    />
  );
}
