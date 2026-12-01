'use client';

// The viewer's docked Structure panel: what is loaded, read top to bottom as Entry, Chains,
// Ligands and, in expert mode, the active chain's Variants and the structures Aligned to it.
// It replaces the floating ChainAnchorPill and its hover toolboxes (PolymerFamilyToolbox,
// LigandPillToolbox): every action those offered is a row here. Chrome is hb-lrow / hb-site in
// globals.css.
//
// A row reads: a pip or swatch keyed to what Mol* draws, an id, a name, a count; on hover the
// count yields to the row's actions. A row's detail (a ligand's binding site, a chain's
// interface) opens under it, indented on a hairline, instead of floating over the viewport.

import { useCallback, useMemo, useState } from 'react';
import { ArrowUpRight, Tag as TagIcon, X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import {
  clearChain,
  selectAllLigandsDetailed,
  selectChainData,
  selectLigandsForChain,
  toggleAllLigandsByChemId,
  toggleLigandSite,
  type DetailedLigandInfo,
} from '@/store/slices/annotationsSlice';
import {
  selectLigandColorOverride,
  setLigandColorOverride,
  clearLigandColorOverride,
} from '@/store/slices/colorOverridesSlice';
import { ColorSwatchPicker } from '@/components/ui/ColorSwatchPicker';
import { getGhostHexForFamily, getHexForFamily, LIGAND_IGNORE_IDS } from '@/components/molstar/colors/palette';
import { isAlignableFamily, type StructureProfile } from '@/lib/profile_utils';
import { makeChainKey } from '@/lib/chain_key';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { AlignedStructure, PolymerComponent } from '@/components/molstar/core/types';
import type { MSAHandle } from '@/components/msa/types';
import { SectionHead } from '@/components/harbor/controls';
import { IconEntry, IconEye, IconEyeOff, IconSequence, IconTarget } from '@/components/harbor/icons';
import { PdbQuickPicker } from './PdbQuickPicker';
import { BindingSiteCard, type ActiveBindingSite } from './BindingSiteCard';
import { ChainInterfaceCard, type ActiveChainInterface } from './ChainInterfaceCard';
import { familyDisplayName, groupChainsByEntity, type EntityGroup } from './PolymerFamilyToolbox';

interface StructurePanelProps {
  loadedStructure: string | null;
  profile: StructureProfile | null;
  polymerComponents: PolymerComponent[];
  instance: MolstarInstance | null;
  /** The active chain of expert mode. */
  activeChainId: string | null;
  /** The chain whose sequence is open, in either mode. */
  sequenceChainId: string | null;
  isMonomerView: boolean;
  msaRef: React.RefObject<MSAHandle>;
  alignedStructures: AlignedStructure[];
  activeBindingSite: ActiveBindingSite | null;
  onActivateBindingSite: (target: Omit<ActiveBindingSite, 'contacts'>) => Promise<void> | void;
  onDeactivateBindingSite: () => Promise<void> | void;
  activeChainInterface: ActiveChainInterface | null;
  onCloseChainInterface: () => Promise<void> | void;
  /** Open the easy-mode sequence view for a chain (alpha / beta only). */
  onOpenChainSequence?: (chainId: string) => void;
  onOpenAlignDialog: () => void;
}

const NO_ALIGN_TIP = 'No alignment for this family yet: its sequence and expert view are unavailable';
const CHAINS_SHOWN = 14;
const VARIANTS_SHOWN = 48;
// MSA padding, in columns, around what a row points the sequence view at.
const SPAN_PAD = 5;
// One reference for 'no ligands', so the selector below returns the same value between renders.
const NO_LIGANDS: DetailedLigandInfo[] = [];

function methodShort(method: string): string {
  const upper = method.toUpperCase();
  if (upper.includes('ELECTRON MICROSCOPY') || upper.includes('CRYO')) return 'cryo-EM';
  if (upper.includes('X-RAY')) return 'X-ray';
  if (upper.includes('NMR')) return 'NMR';
  return method.toLowerCase();
}

function formatAuthors(authors: string[] | null | undefined): string | null {
  if (!authors || authors.length === 0) return null;
  if (authors.length <= 3) return authors.join(', ');
  return `${authors[0]}, ${authors[1]}, ... ${authors[authors.length - 1]}`;
}

export function StructurePanel({
  loadedStructure,
  profile,
  polymerComponents,
  instance,
  activeChainId,
  sequenceChainId,
  isMonomerView,
  msaRef,
  alignedStructures,
  activeBindingSite,
  onActivateBindingSite,
  onDeactivateBindingSite,
  activeChainInterface,
  onCloseChainInterface,
  onOpenChainSequence,
  onOpenAlignDialog,
}: StructurePanelProps) {
  const [allChains, setAllChains] = useState(false);

  // Ligands in scope: the active chain's in expert mode, the whole structure's in easy mode.
  const activeChainKey = isMonomerView && loadedStructure && activeChainId ? makeChainKey(loadedStructure, activeChainId) : null;
  const chainScopedLigands = useAppSelector(state => (activeChainKey ? selectLigandsForChain(state, activeChainKey) : NO_LIGANDS));
  const allLigands = useAppSelector(selectAllLigandsDetailed);
  const ligands = useMemo(
    () => (isMonomerView ? chainScopedLigands : allLigands).filter(l => !LIGAND_IGNORE_IDS.has(l.chemId)),
    [isMonomerView, chainScopedLigands, allLigands],
  );

  const entityGroups = useMemo(() => groupChainsByEntity(polymerComponents, profile), [polymerComponents, profile]);
  const chainRows = useMemo(
    () => entityGroups.flatMap(group => group.chains.map(chain => ({ group, chainId: chain.chainId }))),
    [entityGroups],
  );
  const shownChains = allChains ? chainRows : chainRows.slice(0, CHAINS_SHOWN);

  const organism = profile?.src_organism_names?.[0] ?? null;
  const keywords = (profile?.pdbx_keywords ?? '').split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
  const authors = formatAuthors(profile?.citation_rcsb_authors);

  return (
    <aside className="hb-card h-full" style={{ flex: '0 0 278px' }}>
      <div className="hb-view-head">
        <IconEntry size={14} />
        <span className="hb-view-title">{loadedStructure ?? '—'}</span>
        {organism && <span className="hb-view-meta" style={{ font: 'italic 400 11px var(--hb-sans)' }}>{organism}</span>}
        <span className="flex-1" />
        <PdbQuickPicker currentPdbId={loadedStructure} />
        {loadedStructure && (
          <a className="hb-tag hb-tag-pick" href={`https://www.rcsb.org/structure/${loadedStructure}`} target="_blank" rel="noopener noreferrer" title="Open at RCSB">
            RCSB
          </a>
        )}
      </div>

      <div className="hb-scroll" style={{ padding: '10px 12px 14px' }}>
        {/* ── Entry ── */}
        <div className="hb-sec">
          <SectionHead title="Entry" meta={profile?.deposition_date?.slice(0, 10) ?? profile?.citation_year ?? undefined} />
          {profile ? (
            <>
              <div className="hb-row"><span className="hb-label">Method</span><span className="hb-val">{methodShort(profile.expMethod)}</span></div>
              {profile.resolution != null && (
                <div className="hb-row"><span className="hb-label">Resolution</span><span className="hb-val">{profile.resolution.toFixed(2)}</span><span className="hb-unit">{'Å'}</span></div>
              )}
              {profile.polymerization_state && profile.polymerization_state !== 'unknown' && (
                <div className="hb-row"><span className="hb-label">State</span><span className="hb-val">{profile.polymerization_state}</span></div>
              )}
              {keywords.length > 0 && (
                <div className="hb-row hb-row-top">
                  <span className="hb-label">Keywords</span>
                  <span className="hb-wrap pt-[2px]">{keywords.map(k => <span key={k} className="hb-tag">{k}</span>)}</span>
                </div>
              )}
              {profile.citation_title && (
                <div className="hb-cite">
                  {profile.citation_title}
                  {(authors || profile.citation_year) && <small>{[authors, profile.citation_year].filter(Boolean).join(' · ')}</small>}
                  {profile.citation_pdbx_doi && (
                    <a className="hb-link" href={`https://doi.org/${profile.citation_pdbx_doi}`} target="_blank" rel="noopener noreferrer">
                      doi:{profile.citation_pdbx_doi}
                    </a>
                  )}
                </div>
              )}
            </>
          ) : (
            <span className="hb-note">loading the entry</span>
          )}
        </div>

        {/* ── Chains ── */}
        <div className="hb-sec">
          <SectionHead title="Chains" meta={chainRows.length || undefined} />
          <div>
            {shownChains.map(({ group, chainId }) => (
              <ChainRow
                key={chainId}
                group={group}
                chainId={chainId}
                instance={instance}
                isMonomerView={isMonomerView}
                isOn={chainId === (isMonomerView ? activeChainId : sequenceChainId)}
                onOpenSequence={onOpenChainSequence}
                chainInterface={activeChainInterface?.chainId === chainId ? activeChainInterface : null}
                onCloseChainInterface={onCloseChainInterface}
              />
            ))}
            {chainRows.length > CHAINS_SHOWN && (
              <button type="button" className="hb-g-row hb-g-ghost" style={{ height: 21, paddingLeft: 0 }} onClick={() => setAllChains(v => !v)}>
                {allChains ? 'show fewer' : `+ ${chainRows.length - CHAINS_SHOWN} more chains`}
              </button>
            )}
          </div>
        </div>

        {/* ── Ligands ── */}
        <div className="hb-sec">
          <SectionHead title="Ligands" meta={isMonomerView && activeChainId ? `chain ${activeChainId} · ${ligands.length}` : ligands.length} />
          <div>
            {ligands.map(lig => (
              <LigandRow
                key={lig.chemId}
                lig={lig}
                activeChainId={isMonomerView ? activeChainId : null}
                instance={instance}
                msaRef={msaRef}
                activeBindingSite={activeBindingSite}
                onActivateBindingSite={onActivateBindingSite}
                onDeactivateBindingSite={onDeactivateBindingSite}
              />
            ))}
            {ligands.length === 0 && <span className="hb-unit">{isMonomerView ? 'none bound to this chain' : 'none besides nucleotides and ions'}</span>}
          </div>
        </div>

        {/* ── Expert mode: the active chain's variants, and what is aligned to it ── */}
        {isMonomerView && loadedStructure && activeChainId && (
          <>
            <VariantsSection pdbId={loadedStructure} chainId={activeChainId} instance={instance} msaRef={msaRef} />
            <AlignedSection
              activeChainId={activeChainId}
              alignedStructures={alignedStructures}
              instance={instance}
              onOpenAlignDialog={onOpenAlignDialog}
            />
          </>
        )}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// A chain
// ---------------------------------------------------------------------------

function ChainRow({
  group,
  chainId,
  instance,
  isMonomerView,
  isOn,
  onOpenSequence,
  chainInterface,
  onCloseChainInterface,
}: {
  group: EntityGroup;
  chainId: string;
  instance: MolstarInstance | null;
  isMonomerView: boolean;
  isOn: boolean;
  onOpenSequence?: (chainId: string) => void;
  chainInterface: ActiveChainInterface | null;
  onCloseChainInterface: () => Promise<void> | void;
}) {
  const visible = useAppSelector(state => state.molstarInstances.instances.structure?.componentStates?.[chainId]?.visible ?? true);

  const entity = group.entity;
  const alignable = isAlignableFamily(group.family);
  const name = familyDisplayName(group.family, entity?.pdbx_description ?? null);
  const isotype = entity && 'isotype' in entity ? entity.isotype : null;
  const uniprot = entity?.uniprot_accessions?.[0];
  const title = [
    entity?.pdbx_description,
    entity?.src_organism_names?.[0],
    isMonomerView ? (isOn ? 'the active chain' : alignable ? 'click: switch to this chain' : NO_ALIGN_TIP) : 'click: focus in 3D',
  ].filter(Boolean).join(' · ');

  // Expert mode: a row is the chain switch. Easy mode: a click points the camera at the chain.
  const handleClick = () => {
    if (!instance) return;
    if (isMonomerView && alignable && !isOn) instance.switchMonomerChain(chainId);
    else instance.focusChain(chainId);
  };

  return (
    <>
      <div
        className="hb-lrow"
        style={{ gridTemplateColumns: '6px minmax(14px, auto) minmax(0, 1fr) auto auto' }}
        data-on={isOn ? '' : undefined}
        data-dim={!visible ? '' : undefined}
        onClick={handleClick}
        onMouseEnter={() => instance?.highlightChain(chainId, true)}
        onMouseLeave={() => instance?.highlightChain(chainId, false)}
        title={title}
      >
        <span className="hb-pip" style={group.family ? { background: getHexForFamily(group.family) } : undefined} />
        <span className="id">{chainId}</span>
        <span className="nm">
          {name}
          {isotype && <span className="hb-tag ml-1 align-middle">{isotype}</span>}
        </span>
        {entity?.sequence_length ? <span className="n yield">{entity.sequence_length} aa</span> : <span />}
        <span className="acts" data-keep={!visible ? '' : undefined} onClick={e => e.stopPropagation()}>
          {uniprot && (
            <a className="hb-link mr-1" href={`https://www.uniprot.org/uniprot/${uniprot}`} target="_blank" rel="noopener noreferrer" title="Open at UniProt">
              {uniprot}
            </a>
          )}
          {!isMonomerView && (
            <button type="button" className="hb-icon-btn" onClick={() => instance?.setChainVisibility(chainId, !visible)} title={visible ? 'Hide in 3D' : 'Show in 3D'}>
              {visible ? <IconEye size={12} /> : <IconEyeOff size={12} />}
            </button>
          )}
          {isMonomerView && (
            <button type="button" className="hb-icon-btn" onClick={() => instance?.focusChain(chainId)} title="Focus in 3D">
              <IconTarget size={12} />
            </button>
          )}
          {!isMonomerView && onOpenSequence && alignable && (
            <button type="button" className="hb-icon-btn" onClick={() => onOpenSequence(chainId)} title="Open its sequence">
              <IconSequence size={12} />
            </button>
          )}
          {!isMonomerView && (
            <button
              type="button"
              className="hb-icon-btn"
              disabled={!alignable}
              style={alignable ? undefined : { opacity: 0.35, cursor: 'default' }}
              onClick={() => { if (alignable) instance?.enterMonomerView(chainId); }}
              title={alignable ? 'Open in expert mode' : NO_ALIGN_TIP}
            >
              <ArrowUpRight size={12} strokeWidth={1.5} />
            </button>
          )}
        </span>
      </div>
      {chainInterface && <ChainInterfaceCard site={chainInterface} instance={instance} onClose={onCloseChainInterface} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// A ligand: one row per chemical id in scope. A click shows or hides its binding site.
// ---------------------------------------------------------------------------

function LigandRow({
  lig,
  activeChainId,
  instance,
  msaRef,
  activeBindingSite,
  onActivateBindingSite,
  onDeactivateBindingSite,
}: {
  lig: DetailedLigandInfo;
  activeChainId: string | null;
  instance: MolstarInstance | null;
  msaRef: React.RefObject<MSAHandle>;
  activeBindingSite: ActiveBindingSite | null;
  onActivateBindingSite: (target: Omit<ActiveBindingSite, 'contacts'>) => Promise<void> | void;
  onDeactivateBindingSite: () => Promise<void> | void;
}) {
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);

  // The 3D components of this ligand, one per instance: `compId_chainId_seqId`.
  const uniqueKeys = useMemo(
    () => lig.sites.map(s => `${s.site.ligandId}_${s.site.ligandChain}_${s.site.ligandAuthSeqId}`),
    [lig.sites],
  );
  const moleculeVisible = useAppSelector(state => {
    const componentStates = state.molstarInstances.instances['structure']?.componentStates ?? {};
    return uniqueKeys.some(k => componentStates[k]?.visible !== false);
  });
  const isActive = activeBindingSite != null && uniqueKeys.includes(activeBindingSite.uniqueKey);
  const colorOverride = useAppSelector(state => selectLigandColorOverride(state, lig.chemId));

  // The site the row acts on: one on the active chain when there is one, else the first.
  const focusSite = useMemo(() => {
    if (activeChainId) {
      const onActive = lig.sites.find(s => s.site.ligandChain === activeChainId);
      if (onActive) return onActive;
    }
    return lig.sites[0];
  }, [lig.sites, activeChainId]);

  const toggleBindingSite = useCallback(async () => {
    if (!instance || !focusSite || busy) return;
    setBusy(true);
    try {
      if (isActive) {
        await onDeactivateBindingSite();
        return;
      }
      if (!focusSite.annotationVisible) {
        dispatch(toggleLigandSite({ chainKey: focusSite.chainKey, siteId: focusSite.site.id }));
      }
      await onActivateBindingSite({
        uniqueKey: `${focusSite.site.ligandId}_${focusSite.site.ligandChain}_${focusSite.site.ligandAuthSeqId}`,
        chemId: lig.chemId,
        color: lig.color,
        ligandName: lig.ligandName,
        drugbankId: lig.drugbankId,
        chainKey: focusSite.chainKey,
        siteId: focusSite.site.id,
      });
      // The sequence view follows: its window moves to the span of the contact residues.
      const indices = focusSite.site.masterIndices;
      if (indices && indices.length > 0) {
        msaRef.current?.jumpToRange(Math.max(1, Math.min(...indices) - SPAN_PAD), Math.max(...indices) + SPAN_PAD);
      }
    } finally {
      setBusy(false);
    }
  }, [instance, focusSite, busy, isActive, lig, dispatch, msaRef, onActivateBindingSite, onDeactivateBindingSite]);

  return (
    <>
      <div
        className="hb-lrow"
        style={{ gridTemplateColumns: '7px minmax(30px, auto) minmax(0, 1fr) auto auto' }}
        data-on={isActive ? '' : undefined}
        data-dim={!moleculeVisible ? '' : undefined}
        onClick={toggleBindingSite}
        title={`${lig.ligandName || lig.chemId} · click: ${isActive ? 'hide' : 'show'} its binding site${focusSite ? ` on chain ${focusSite.site.ligandChain}` : ''}`}
      >
        <span onClick={e => e.stopPropagation()} className="inline-flex">
          <ColorSwatchPicker
            color={lig.color}
            isOverridden={Boolean(colorOverride)}
            onChange={hex => dispatch(setLigandColorOverride({ key: lig.chemId, color: hex }))}
            onReset={() => dispatch(clearLigandColorOverride(lig.chemId))}
            title={`Colour for ${lig.chemId}`}
          >
            <span className="hb-sw" style={{ backgroundColor: lig.color }} />
          </ColorSwatchPicker>
        </span>
        <span className="id">{lig.chemId}</span>
        <span className="nm">{(lig.ligandName || '').toLowerCase()}</span>
        <span className="n yield">{busy ? '…' : `${lig.count} site${lig.count === 1 ? '' : 's'}`}</span>
        <span className="acts" data-keep={!moleculeVisible ? '' : undefined} onClick={e => e.stopPropagation()}>
          <button
            type="button"
            className="hb-icon-btn"
            style={lig.anyAnnotationVisible ? { color: 'var(--hb-head-accent)' } : undefined}
            onClick={() => dispatch(toggleAllLigandsByChemId(lig.chemId))}
            title={lig.anyAnnotationVisible ? 'Stop colouring its contact residues' : 'Colour its contact residues'}
          >
            <TagIcon size={11} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="hb-icon-btn"
            onClick={() => { if (instance) for (const key of uniqueKeys) instance.setLigandVisibility(key, !moleculeVisible); }}
            title={moleculeVisible ? 'Hide the molecule in 3D' : 'Show the molecule in 3D'}
          >
            {moleculeVisible ? <IconEye size={12} /> : <IconEyeOff size={12} />}
          </button>
        </span>
      </div>
      {isActive && activeBindingSite && <BindingSiteCard site={activeBindingSite} instance={instance} onClose={onDeactivateBindingSite} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Variants of the active chain (expert mode)
// ---------------------------------------------------------------------------

function VariantsSection({
  pdbId,
  chainId,
  instance,
  msaRef,
}: {
  pdbId: string;
  chainId: string;
  instance: MolstarInstance | null;
  msaRef: React.RefObject<MSAHandle>;
}) {
  const chainKey = makeChainKey(pdbId, chainId);
  const data = useAppSelector(state => selectChainData(state, chainKey));
  const [all, setAll] = useState(false);

  const { structural, literature } = useMemo(() => {
    const variants = data?.variants ?? [];
    return {
      structural: variants.filter(v => v.source !== 'morisette').sort((a, b) => a.masterIndex - b.masterIndex),
      literature: variants.filter(v => v.source === 'morisette').length,
    };
  }, [data]);
  const shown = all ? structural : structural.slice(0, VARIANTS_SHOWN);

  // A variant tag points both views at its residue: the sequence window moves to its column and
  // pins it, the camera goes to it.
  const pointAt = (masterIndex: number, authSeqId: number | null) => {
    msaRef.current?.jumpToRange(Math.max(1, masterIndex - 30), masterIndex + 30);
    if (authSeqId == null) return;
    msaRef.current?.selectResidueByChainKey(chainKey, masterIndex, authSeqId);
    instance?.focusResidue(chainId, authSeqId);
  };

  return (
    <div className="hb-sec">
      <SectionHead title="Variants" meta={`chain ${chainId}`} />
      {data ? (
        <>
          <div className="hb-row" style={{ alignItems: 'baseline' }}>
            <span className="hb-label">Structural</span>
            <span className="hb-val">{structural.length}</span>
            <span className="hb-unit">vs. the family consensus</span>
          </div>
          {structural.length > 0 && (
            <div className="hb-wrap">
              {shown.map((v, i) => (
                <button
                  key={`${v.masterIndex}-${v.type}-${i}`}
                  type="button"
                  className="hb-tag hb-tag-pick"
                  onClick={() => pointAt(v.masterIndex, v.authSeqId)}
                  title={`${v.type} at master ${v.masterIndex}${v.authSeqId != null ? `, residue ${v.authSeqId}` : ''}`}
                >
                  {v.fromResidue || '–'}{v.authSeqId ?? v.masterIndex}{v.toResidue || 'Δ'}
                </button>
              ))}
              {structural.length > VARIANTS_SHOWN && (
                <button type="button" className="hb-tag hb-tag-pick" style={{ borderStyle: 'dashed' }} onClick={() => setAll(v => !v)}>
                  {all ? 'fewer' : `+ ${structural.length - VARIANTS_SHOWN}`}
                </button>
              )}
            </div>
          )}
          <div className="hb-row" style={{ alignItems: 'baseline' }}>
            <span className="hb-label">Literature</span>
            <span className="hb-val">{literature.toLocaleString()}</span>
            <span className="hb-unit">reported for this family</span>
          </div>
        </>
      ) : (
        <span className="hb-note">loading annotations</span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Structures aligned to the active chain (expert mode)
// ---------------------------------------------------------------------------

function AlignedSection({
  activeChainId,
  alignedStructures,
  instance,
  onOpenAlignDialog,
}: {
  activeChainId: string;
  alignedStructures: AlignedStructure[];
  instance: MolstarInstance | null;
  onOpenAlignDialog: () => void;
}) {
  const dispatch = useAppDispatch();

  return (
    <div className="hb-sec">
      <SectionHead title="Aligned" meta={alignedStructures.length} />
      {alignedStructures.length > 0 && (
        <div>
          {alignedStructures.map(a => (
            <div
              key={a.id}
              className="hb-lrow"
              style={{ gridTemplateColumns: '6px auto minmax(0, 1fr) auto', cursor: 'default' }}
              data-dim={!a.visible ? '' : undefined}
            >
              <span className="hb-pip" style={{ background: getGhostHexForFamily(a.family) }} />
              <span className="id">{a.sourcePdbId}:{a.sourceChainId}</span>
              <span className="n">{a.rmsd != null ? `rmsd ${a.rmsd.toFixed(2)} Å` : ''}</span>
              <span className="acts" data-keep={!a.visible ? '' : undefined}>
                <button
                  type="button"
                  className="hb-icon-btn"
                  onClick={() => instance?.setAlignedStructureVisible(a.targetChainId, a.id, !a.visible)}
                  title={a.visible ? 'Hide in 3D' : 'Show in 3D'}
                >
                  {a.visible ? <IconEye size={12} /> : <IconEyeOff size={12} />}
                </button>
                <button
                  type="button"
                  className="hb-icon-btn"
                  onClick={() => {
                    instance?.removeAlignedStructureById(a.targetChainId, a.id);
                    dispatch(clearChain(makeChainKey(a.sourcePdbId, a.sourceChainId)));
                  }}
                  title="Remove this aligned chain"
                >
                  <X size={11} strokeWidth={1.5} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="hb-row">
        <button type="button" className="hb-btn hb-btn-sm" onClick={onOpenAlignDialog}>Align a structure</button>
        <span className="hb-unit">superpose another chain on {activeChainId}</span>
      </div>
    </div>
  );
}
