'use client';

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Crosshair } from 'lucide-react';
import { useGetVariantsAtPositionQuery, useGetModificationsAtPositionQuery } from '@/store/tubxz_api';
import type { VariantAnnotation, ModificationAnnotation } from '@/store/tubxz_api';
import { MODIFICATION_COLORS } from '@/lib/colors/annotationPalette';
import { useOrganismMap } from '@/services/organism_map';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { ResiduePopupTarget } from './types';
import { useAppSelector, useAppDispatch } from '@/store/store';
import { countShades, selectAllTracks, setHoveredTrack, type TrackEntry } from '@/store/slices/annotationTracksSlice';

// ── Drag hook ────────────────────────────────────────────────

function useDrag(initialPos: { x: number; y: number }) {
  const [pos, setPos] = useState(initialPos);
  const dragging = useRef(false);
  const offset = useRef({ x: 0, y: 0 });
  // Track whether the user has manually dragged
  const userDragged = useRef(false);

  // Sync with new initial position only if user hasn't dragged
  useEffect(() => {
    if (!userDragged.current) setPos(initialPos);
  }, [initialPos.x, initialPos.y]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    offset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };

    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      userDragged.current = true;
      setPos({ x: ev.clientX - offset.current.x, y: ev.clientY - offset.current.y });
    };
    const onUp = () => {
      dragging.current = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [pos.x, pos.y]);

  return { pos, onMouseDown, userDragged };
}

// ── Shared pieces of the card (chrome: the hb-* classes in app/globals.css) ──

const Caret = ({ open }: { open: boolean }) => (
  <span className="hb-g-car" data-open={open ? '' : undefined}>{'\u25B6'}</span>
);

/** A row that unfolds: caret, what it is, and at the far end a share bar and / or a count. */
const FOLD_ROW = 'flex items-center gap-1.5 min-h-[18px] px-1 -mx-1 rounded-[2px] cursor-pointer select-none hover:bg-hb-hover';

/** A share of a total, as the facet lists draw it: a hairline with a short bar on it. */
function ShareBar({ part, total, color }: { part: number; total: number; color?: string }) {
  const fraction = total > 0 ? part / total : 0;
  return (
    <span className="hb-f-bar flex-1 min-w-[24px]" title={`${part} / ${total}`}>
      <i style={{ width: `${Math.max(fraction * 100, 4)}%`, ...(color ? { background: color, opacity: 1 } : null) }} />
    </span>
  );
}

const Dash = () => <span className="dim">{'\u2014'}</span>;

// ── Shared content (the inner card) ──────────────────────────

export function ResiduePopupContent({ target, onClose, onFocus, onToggleBallStick, ballStickActive, onAlignChain, onMouseDownHeader }: {
  target: ResiduePopupTarget;
  onClose: () => void;
  onFocus?: () => void;
  onToggleBallStick?: () => void;
  ballStickActive?: boolean;
  onAlignChain?: (pdbId: string, chainId: string) => void;
  onMouseDownHeader?: (e: React.MouseEvent) => void;
}) {
  const hasFamily = !!target.family;
  const organismMap = useOrganismMap();

  const { data: variantsData, isLoading: variantsLoading } = useGetVariantsAtPositionQuery(
    { family: target.family!, position: target.masterIndex },
    { skip: !hasFamily }
  );
  const { data: modsData, isLoading: modsLoading } = useGetModificationsAtPositionQuery(
    { family: target.family!, position: target.masterIndex },
    { skip: !hasFamily }
  );

  const isLoading = variantsLoading || modsLoading;
  const allVariants = variantsData?.variants ?? [];
  const modifications = modsData?.modifications ?? [];

  // Unified substitution groups (literature + structural merged by path)
  const allSubs = allVariants.filter(v => v.type === 'substitution');
  const subPathGroups = groupSubstitutionsByPath(allSubs);

  // Group modifications by type
  const modsByType: Record<string, ModificationAnnotation[]> = {};
  for (const m of modifications) {
    if (!modsByType[m.modification_type]) modsByType[m.modification_type] = [];
    modsByType[m.modification_type].push(m);
  }

  // Aux annotation tracks: surface any track whose family matches and whose
  // resolved positions include this masterIndex. The popup shows ALL such
  // tracks regardless of the row's eye-toggle state -- this is an inspection
  // panel, not a paint panel.
  const allTracks = useAppSelector(selectAllTracks);
  const trackHits = useMemo(() => {
    type Hit = { entry: TrackEntry; position: NonNullable<TrackEntry['resolved']>[number]; color: string };
    const hits: Hit[] = [];
    for (const entry of allTracks) {
      if (entry.spec.family !== target.family) continue;
      if (!entry.resolved) continue;
      const position = entry.resolved.find(p => p.master_index === target.masterIndex);
      if (!position) continue;
      // Inline color resolve (bypasses the visibility gate in computeTrackCells:
      // popup is for inspection, not paint).
      let color = '#9ca3af';
      const paint = entry.spec.paint;
      if (paint.kind === 'flat') {
        color = paint.color;
      } else if (paint.kind === 'byCount') {
        color = countShades(entry.resolved).get(position.match_count) ?? color;
      } else if (paint.kind === 'byField') {
        const rec = position.matched_records[0];
        const val = rec ? rec[paint.field] : null;
        if (val != null && paint.palette[String(val)]) color = paint.palette[String(val)];
      }
      hits.push({ entry, position, color });
    }
    return hits;
  }, [allTracks, target.family, target.masterIndex]);

  // Section-level collapsible state. Tracks start collapsed.
  const [subsOpen, setSubsOpen] = useState(true);
  const [modsOpen, setModsOpen] = useState(true);
  const [tracksOpen, setTracksOpen] = useState(false);

  // Stop drag from being initiated when interacting with header buttons
  const stopDrag = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <>
      {/* Title line: the whole of it is the drag handle (OS-window style) */}
      <div
        className="hb-sec-head px-[9px] pt-1.5 pb-1 cursor-grab active:cursor-grabbing select-none"
        onMouseDown={onMouseDownHeader}
        title={`${target.label} · col ${target.masterIndex}`}
      >
        <span className="hb-val" style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--hb-ink-1)' }}>
          {target.residueLetter}
          {target.authSeqId !== undefined ? target.authSeqId : target.masterIndex}
        </span>
        <span className="hb-label overflow-hidden text-ellipsis min-w-0">{target.label}</span>
        <span className="hb-sec-rule" />
        <div className="flex items-center gap-px" onMouseDown={stopDrag}>
          {onFocus && (
            <button type="button" onClick={onFocus} onMouseDown={stopDrag} className="hb-icon-btn" style={{ width: 17, height: 17 }} title="Focus residue">
              <Crosshair size={11} strokeWidth={1.5} />
            </button>
          )}
          {onToggleBallStick && target.authSeqId !== undefined && (
            <button
              type="button"
              onClick={onToggleBallStick}
              onMouseDown={stopDrag}
              className="hb-icon-btn"
              style={{ width: 17, height: 17, ...(ballStickActive ? { background: 'var(--hb-chip-on)', boxShadow: 'inset 0 0 0 1px var(--hb-accent)' } : null) }}
              title={ballStickActive ? 'Hide ball-and-stick' : 'Show ball-and-stick'}
            >
              <img src="/landing/ligand_icon.svg" alt="ball-and-stick" className="w-[11px] h-[11px]" style={{ opacity: ballStickActive ? 0.9 : 0.5 }} />
            </button>
          )}
          <button type="button" onClick={onClose} onMouseDown={stopDrag} className="hb-icon-btn" style={{ width: 17, height: 17 }} title="Close">
            <X size={11} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="px-[9px] pb-2 max-h-[340px] overflow-y-auto flex flex-col gap-1.5" style={{ minWidth: 240 }}>
        {!hasFamily && <div className="hb-note">no family data for this residue</div>}

        {isLoading && <div className="hb-note">loading</div>}

        {!isLoading && hasFamily && (
          <>
            {/* Unified substitutions -- all sources merged by path */}
            {subPathGroups.length > 0 && (
              <div>
                <SectionHeader
                  label="Substitutions"
                  count={allSubs.length}
                  open={subsOpen}
                  onToggle={() => setSubsOpen(o => !o)}
                />
                {subsOpen && (
                  <div>
                    {subPathGroups.map(({ path, variants: pvs }) => (
                      <SubstitutionPathRow key={path} path={path} variants={pvs} total={allSubs.length} organismMap={organismMap} onAlignChain={onAlignChain} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Modifications grouped by type */}
            {Object.keys(modsByType).length > 0 && (
              <div>
                <SectionHeader
                  label="Modifications"
                  count={modifications.length}
                  open={modsOpen}
                  onToggle={() => setModsOpen(o => !o)}
                />
                {modsOpen && (
                  <div>
                    {Object.entries(modsByType)
                      .sort((a, b) => b[1].length - a[1].length)
                      .map(([type, mods]) => (
                        <ModificationTypeRow key={type} type={type} mods={mods} total={modifications.length} />
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* User-added annotation tracks matching this position */}
            {trackHits.length > 0 && (
              <div>
                <SectionHeader
                  label="Currently in tracks"
                  count={trackHits.length}
                  open={tracksOpen}
                  onToggle={() => setTracksOpen(o => !o)}
                />
                {tracksOpen && (
                  <div>
                    {trackHits.map(hit => (
                      <TrackHitRow key={hit.entry.spec.id} hit={hit} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Empty state */}
            {subPathGroups.length === 0 && modifications.length === 0 && trackHits.length === 0 && (
              <div className="hb-note">no annotations at this position</div>
            )}
          </>
        )}
      </div>
    </>
  );
}

// ── Collapsible section header (used for Substitutions / Del-Ins / Modifications) ──

function SectionHeader({
  label, count, open, onToggle,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="hb-sec-head cursor-pointer select-none" onClick={onToggle}>
      <Caret open={open} />
      <span className="hb-sec-title">{label}</span>
      <span className="hb-sec-rule" />
      <span className="hb-sec-meta">{count}</span>
    </div>
  );
}

// ── Popup helpers ──

interface SubPathGroup {
  path: string;
  variants: VariantAnnotation[];
}

function groupSubstitutionsByPath(variants: VariantAnnotation[]): SubPathGroup[] {
  const groups: Record<string, VariantAnnotation[]> = {};
  for (const v of variants) {
    if (v.type !== 'substitution' || !v.wild_type || !v.observed) continue;
    const path = `${v.wild_type}\u2192${v.observed}`;
    if (!groups[path]) groups[path] = [];
    groups[path].push(v);
  }
  return Object.entries(groups)
    .map(([path, vs]) => ({ path, variants: vs }))
    .sort((a, b) => b.variants.length - a.variants.length);
}

/** Unified substitution path row: frequency bar + expandable list with literature entries on top */
function SubstitutionPathRow({
  path, variants, total, organismMap, onAlignChain,
}: {
  path: string;
  variants: VariantAnnotation[];
  total: number;
  organismMap: Record<string, string[]> | null;
  onAlignChain?: (pdbId: string, chainId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const litEntries = variants.filter(v => v.source !== 'structural');
  const structEntries = variants.filter(v => v.source === 'structural');

  return (
    <div>
      <div className={FOLD_ROW} onClick={() => setExpanded(e => !e)}>
        <Caret open={expanded} />
        <span className="hb-val w-8 flex-shrink-0" style={{ fontWeight: 600, color: 'var(--hb-ink-1)' }}>{path}</span>
        {/* The bar stays in the neutral ink: the substitution colour belongs to the 3D view and the grid. */}
        <ShareBar part={variants.length} total={total} />
        <span className="hb-f-n w-5">{variants.length}</span>
      </div>
      {expanded && (
        <div className="hb-site max-h-44 overflow-y-auto" style={{ gap: 4 }}>
          {/* Literature entries first: what was reported, where, and the reference */}
          {litEntries.map((v, i) => {
            const detail = [v.species, v.tubulin_type].filter(Boolean).join(' / ');
            return (
              <div key={`lit-${i}`} className="flex flex-col gap-px">
                <div className="flex items-baseline gap-1.5">
                  <span className="hb-tag">lit</span>
                  <span className="text-[10.5px] text-hb-ink-2">{detail || 'Literature'}</span>
                </div>
                {v.phenotype && <div className="text-[10px] leading-[1.35] text-hb-ink-3">{v.phenotype}</div>}
                {v.reference && <div className="text-[9.5px] leading-[1.35] italic text-hb-ink-4">{v.reference}</div>}
                {v.reference_link && (
                  <a href={v.reference_link} target="_blank" rel="noopener noreferrer" className="hb-link break-all" onClick={e => e.stopPropagation()}>
                    {v.reference_link}
                  </a>
                )}
              </div>
            );
          })}
          {/* Structural entries: one line each, with the species and a way to align the chain */}
          {structEntries.map((v, i) => {
            const org = v.rcsb_id && organismMap ? organismMap[v.rcsb_id]?.[0] ?? null : null;
            return (
              <div key={`str-${i}`} className="flex items-center gap-1.5 min-h-[16px]">
                <span className="hb-val">{v.rcsb_id ?? '?'}:{v.entity_id ?? '?'}</span>
                {org && <span className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[10px] italic text-hb-ink-3">{org}</span>}
                {onAlignChain && v.rcsb_id && v.entity_id && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onAlignChain(v.rcsb_id!, v.entity_id!); }}
                    className="hb-tag hb-tag-pick ml-auto"
                    title={`Align ${v.rcsb_id}:${v.entity_id} as a new polymer`}
                  >
                    + Align
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Modification type row: collapsed → per-species rollup → per-record table ──

function ModificationTypeRow({
  type, mods, total,
}: {
  type: string;
  mods: ModificationAnnotation[];
  total: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [openSpecies, setOpenSpecies] = useState<Record<string, boolean>>({});

  const color = MODIFICATION_COLORS[type] ?? '#9ca3af';

  // Group records by species (unknown species collapsed under "—")
  const speciesGroups: Record<string, ModificationAnnotation[]> = {};
  for (const m of mods) {
    const key = m.species ?? '—';
    if (!speciesGroups[key]) speciesGroups[key] = [];
    speciesGroups[key].push(m);
  }
  const orderedSpecies = Object.entries(speciesGroups).sort((a, b) => b[1].length - a[1].length);

  return (
    <div>
      <div className={FOLD_ROW} onClick={() => setExpanded(e => !e)}>
        <Caret open={expanded} />
        <span className="hb-sw" style={{ backgroundColor: color }} />
        <span className="text-[10.5px] text-hb-ink-2 whitespace-nowrap">
          {type.charAt(0).toUpperCase() + type.slice(1)}
        </span>
        <ShareBar part={mods.length} total={total} color={color} />
        <span className="hb-f-n w-5">{mods.length}</span>
      </div>

      {expanded && (
        <div className="hb-site" style={{ gap: 2 }}>
          {orderedSpecies.map(([species, records]) => {
            const isOpen = !!openSpecies[species];
            return (
              <div key={species}>
                <div
                  className={FOLD_ROW}
                  onClick={() => setOpenSpecies(prev => ({ ...prev, [species]: !prev[species] }))}
                >
                  <Caret open={isOpen} />
                  <span className="text-[10.5px] italic text-hb-ink-2">{species}</span>
                  <span className="hb-f-n ml-auto">{'\u00D7'}{records.length}</span>
                </div>

                {isOpen && (
                  <div className="mt-0.5 mb-1 overflow-x-auto">
                    <table className="hb-tt" style={{ tableLayout: 'auto', width: 'max-content', minWidth: '100%' }}>
                      <thead>
                        <tr>
                          <th>Isotype</th>
                          <th>Phenotype</th>
                          <th>UniProt</th>
                          <th>Source</th>
                          <th>Keywords</th>
                          <th>Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {records.map((r, i) => {
                          const sourceLabel = r.database_source || r.database_link;
                          return (
                            <tr key={i} style={{ cursor: 'default' }}>
                              <td>{r.tubulin_type || <Dash />}</td>
                              <td className="w" style={{ color: 'var(--hb-ink-2)' }}>{r.phenotype || <Dash />}</td>
                              <td>{r.uniprot_id || <Dash />}</td>
                              <td>
                                {r.database_link ? (
                                  <a
                                    href={r.database_link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="hb-link"
                                  >
                                    {sourceLabel}
                                  </a>
                                ) : (
                                  sourceLabel || <Dash />
                                )}
                              </td>
                              <td className="w">{r.keywords || <Dash />}</td>
                              <td className="w">{r.notes || <Dash />}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Track hit row: surfaces user-added annotation tracks matching this position ──

function TrackHitRow({
  hit,
}: {
  hit: { entry: TrackEntry; position: NonNullable<TrackEntry['resolved']>[number]; color: string };
}) {
  const [expanded, setExpanded] = useState(false);
  const dispatch = useAppDispatch();
  const { entry, position, color } = hit;
  const recordCount = position.matched_records.length;

  // Clear the MSA header emphasis if the popup closes while hovered.
  useEffect(() => () => { dispatch(setHoveredTrack(null)); }, [dispatch]);

  // Pull a few common keys for terse one-line display. matched_records may be
  // variants, modifications, or binding contacts depending on track kind, so
  // we read whichever fields are present rather than assuming a schema.
  const summarize = (rec: Record<string, any>): string => {
    const path = rec.wild_type && rec.observed ? `${rec.wild_type}→${rec.observed}` : null;
    const mod = rec.modification_type;
    const phen = rec.phenotype;
    const src = rec.source;
    const sp = rec.species;
    return [path, mod, sp, phen, src].filter(Boolean).join(' / ') || JSON.stringify(rec).slice(0, 80);
  };

  return (
    <div>
      <div
        className={FOLD_ROW}
        onClick={() => setExpanded(e => !e)}
        onMouseEnter={() => dispatch(setHoveredTrack(entry.spec.id))}
        onMouseLeave={() => dispatch(setHoveredTrack(null))}
      >
        <Caret open={expanded} />
        <span className="hb-sw" style={{ backgroundColor: color }} />
        <span className="text-[10.5px] text-hb-ink-2 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={entry.spec.label}>
          {entry.spec.label}
        </span>
        <span className="hb-f-n ml-auto">{'\u00D7'}{recordCount}</span>
      </div>
      {expanded && (
        <div className="hb-site max-h-32 overflow-y-auto" style={{ gap: 2 }}>
          {position.matched_records.map((rec, i) => (
            <div key={i} className="text-[10px] leading-[1.35] text-hb-ink-3 break-all">
              {summarize(rec)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Anchored popup (3D-tracked with connector line) ──────────

const ANCHOR_OFFSET = { x: 120, y: -80 };
const POPUP_HEIGHT_ESTIMATE = 200; // rough height for collision stacking

function AnchoredPopup({
  target,
  instance,
  onClose,
  onFocusResidue,
  onToggleBallStick,
  ballStickActive,
  onAlignChain,
  onHoverResidue,
  stackIndex = 0,
}: {
  target: ResiduePopupTarget & { anchor: { mode: 'anchored'; position3d: [number, number, number] } };
  instance: MolstarInstance | null;
  onClose: () => void;
  onFocusResidue?: (target: ResiduePopupTarget) => void;
  onToggleBallStick?: () => void;
  ballStickActive?: boolean;
  onAlignChain?: (pdbId: string, chainId: string) => void;
  onHoverResidue?: (target: ResiduePopupTarget, enter: boolean) => void;
  stackIndex?: number;
}) {
  const [screenPos, setScreenPos] = useState<{ x: number; y: number } | null>(null);
  const pos3dRef = useRef(target.anchor.position3d);
  pos3dRef.current = target.anchor.position3d;

  const project = useCallback(() => {
    const pos3d = pos3dRef.current;
    if (!pos3d || !instance?.viewer) return;
    const projected = instance.viewer.projectToScreen(pos3d);
    if (projected) setScreenPos(projected);
  }, [instance]);

  useEffect(() => {
    if (!instance?.viewer) { setScreenPos(null); return; }
    project();
    const unsubscribe = instance.viewer.subscribeToDidDraw(project);
    return unsubscribe;
  }, [instance, project]);

  // Compute initial popup position from projected 3D anchor
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1920;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const anchorX = screenPos?.x ?? 0;
  const anchorY = screenPos?.y ?? 0;
  const flipX = anchorX + ANCHOR_OFFSET.x + 220 > vw;
  const autoX = flipX ? anchorX - ANCHOR_OFFSET.x - 220 : anchorX + ANCHOR_OFFSET.x;
  const autoY = Math.max(8, Math.min(anchorY + ANCHOR_OFFSET.y + stackIndex * POPUP_HEIGHT_ESTIMATE, vh - 200));

  const { pos: popupPos, onMouseDown, userDragged } = useDrag({ x: autoX, y: autoY });

  if (!screenPos) return null;

  // Connector line: from 3D anchor to popup edge
  const connectorEnd = {
    x: popupPos.x < anchorX ? popupPos.x + 220 : popupPos.x,
    y: popupPos.y + 20,
  };

  return (
    <>
      <svg className="fixed inset-0 z-[9998] pointer-events-none" style={{ width: '100vw', height: '100vh' }}>
        <line
          x1={anchorX} y1={anchorY}
          x2={connectorEnd.x} y2={connectorEnd.y}
          strokeWidth={1} strokeDasharray="4 3" opacity={0.8} style={{ stroke: 'var(--hb-accent)' }}
        />
        <circle cx={anchorX} cy={anchorY} r={3} opacity={0.9} style={{ fill: 'var(--hb-accent)' }} />
      </svg>
      <div
        className="hb-pop fixed z-[9999] min-w-[220px]"
        style={{ top: popupPos.y, left: popupPos.x }}
        onMouseEnter={() => onHoverResidue?.(target, true)}
        onMouseLeave={() => onHoverResidue?.(target, false)}
      >
        <ResiduePopupContent
          target={target}
          onClose={onClose}
          onFocus={onFocusResidue ? () => onFocusResidue(target) : undefined}
          onToggleBallStick={onToggleBallStick}
          ballStickActive={ballStickActive}
          onAlignChain={onAlignChain}
          onMouseDownHeader={onMouseDown}
        />
      </div>
    </>
  );
}

// ── Static popup (screen-positioned, no 3D tracking) ─────────

export function StaticPopup({
  target,
  onClose,
  onFocusResidue,
  onToggleBallStick,
  ballStickActive,
  onAlignChain,
  onHoverResidue,
  stackIndex = 0,
}: {
  target: ResiduePopupTarget & { anchor: { mode: 'static'; screenX: number; screenY: number } };
  onClose: () => void;
  onFocusResidue?: (target: ResiduePopupTarget) => void;
  onToggleBallStick?: () => void;
  ballStickActive?: boolean;
  onAlignChain?: (pdbId: string, chainId: string) => void;
  onHoverResidue?: (target: ResiduePopupTarget, enter: boolean) => void;
  stackIndex?: number;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  const initX = Math.min(target.anchor.screenX, (typeof window !== 'undefined' ? window.innerWidth : 1920) - 230);
  const initY = Math.min(target.anchor.screenY + stackIndex * POPUP_HEIGHT_ESTIMATE, (typeof window !== 'undefined' ? window.innerHeight : 900) - 200);
  const { pos, onMouseDown } = useDrag({ x: initX, y: initY });

  return (
    <div
      ref={menuRef}
      className="hb-pop fixed z-[9999] min-w-[220px]"
      style={{ top: pos.y, left: pos.x }}
      onMouseEnter={() => onHoverResidue?.(target, true)}
      onMouseLeave={() => onHoverResidue?.(target, false)}
    >
      <ResiduePopupContent
        target={target}
        onClose={onClose}
        onFocus={onFocusResidue ? () => onFocusResidue(target) : undefined}
        onToggleBallStick={onToggleBallStick}
        ballStickActive={ballStickActive}
        onAlignChain={onAlignChain}
        onMouseDownHeader={onMouseDown}
      />
    </div>
  );
}

// ── Public component: renders one popup (dispatches by mode) ─

interface ResiduePopupProps {
  target: ResiduePopupTarget;
  instance: MolstarInstance | null;
  onClose: () => void;
  onFocusResidue?: (target: ResiduePopupTarget) => void;
  onAlignChain?: (pdbId: string, chainId: string) => void;
  onHoverResidue?: (target: ResiduePopupTarget, enter: boolean) => void;
  stackIndex?: number;
}

function ResiduePopupSingle({ target, instance, onClose, onFocusResidue, onAlignChain, onHoverResidue, stackIndex = 0 }: ResiduePopupProps) {
  const [ballStickActive, setBallStickActive] = useState(false);
  const cleanupRef = useRef<(() => Promise<void>) | null>(null);

  // Cleanup ball-and-stick on unmount (popup close)
  useEffect(() => {
    return () => { cleanupRef.current?.(); };
  }, []);

  const handleToggleBallStick = useCallback(async () => {
    if (ballStickActive) {
      await cleanupRef.current?.();
      cleanupRef.current = null;
      setBallStickActive(false);
    } else if (instance && target.chainId && target.authSeqId !== undefined) {
      const cleanup = await instance.addTemporaryResidueRepr(target.chainId, target.authSeqId, target.pdbId);
      if (cleanup) {
        cleanupRef.current = cleanup;
        setBallStickActive(true);
      }
    }
  }, [ballStickActive, instance, target.chainId, target.authSeqId]);

  const popupProps = {
    onClose,
    onFocusResidue,
    onToggleBallStick: (instance && target.chainId && target.authSeqId !== undefined) ? handleToggleBallStick : undefined,
    ballStickActive,
    onAlignChain,
    onHoverResidue,
    stackIndex,
  };

  if (target.anchor.mode === 'anchored') {
    return <AnchoredPopup target={target as any} instance={instance} {...popupProps} />;
  }
  return <StaticPopup target={target as any} {...popupProps} />;
}

// ── Multi-popup layer: renders all active popups via portal ──

interface ResiduePopupLayerProps {
  popups: ResiduePopupTarget[];
  instance: MolstarInstance | null;
  onClose: (id: string) => void;
  onCloseAll: () => void;
  onFocusResidue?: (target: ResiduePopupTarget) => void;
  onAlignChain?: (pdbId: string, chainId: string) => void;
  onHoverResidue?: (target: ResiduePopupTarget, enter: boolean) => void;
}

export function ResiduePopupLayer({ popups, instance, onClose, onCloseAll, onFocusResidue, onAlignChain, onHoverResidue }: ResiduePopupLayerProps) {
  useEffect(() => {
    if (popups.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseAll();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [popups.length, onCloseAll]);

  if (popups.length === 0) return null;

  return createPortal(
    <>
      {popups.map((target, i) => (
        <ResiduePopupSingle
          key={target.id}
          target={target}
          instance={instance}
          onClose={() => onClose(target.id)}
          onFocusResidue={onFocusResidue}
          onAlignChain={onAlignChain}
          onHoverResidue={onHoverResidue}
          stackIndex={i}
        />
      ))}
    </>,
    document.body
  );
}
