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
import { ArrowUpRight, Layers as LayersIcon, Tag as TagIcon, X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import {
  clearChain,
  selectAllLigandsDetailed,
  selectChainData,
  selectChainEntry,
  selectLigandsForChain,
  setVariantsVisible,
  toggleAllLigandsByChemId,
  toggleLigandSite,
  type DetailedLigandInfo,
  type Variant,
} from '@/store/slices/annotationsSlice';
import {
  selectLigandColorOverride,
  setLigandColorOverride,
  clearLigandColorOverride,
} from '@/store/slices/colorOverridesSlice';
import { clearConsensusSites, selectConsensusContactFor, selectConsensusSitesFor, setConsensusSites, type ConsensusContact } from '@/store/slices/consensusSitesSlice';
import { tubxz_api } from '@/store/tubxz_api';
import { ColorSwatchPicker } from '@/components/ui/ColorSwatchPicker';
import { getGhostHexForFamily, getHexForFamily, LIGAND_IGNORE_IDS } from '@/components/molstar/colors/palette';
import { getFamilyForChain, isAlignableFamily, type StructureProfile } from '@/lib/profile_utils';
import { authAsymIdFromChainKey, makeChainKey } from '@/lib/chain_key';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { AlignedStructure, PolymerComponent } from '@/components/molstar/core/types';
import type { MSAHandle } from '@/components/msa/types';
import { Busy, SectionHead } from '@/components/harbor/controls';
import { IconEntry, IconEye, IconEyeOff, IconSequence, IconTarget } from '@/components/harbor/icons';
import { PdbQuickPicker } from './PdbQuickPicker';
import { BindingSiteCard, type ActiveBindingSite } from './BindingSiteCard';
import { ChainInterfaceCard, type ActiveChainInterface } from './ChainInterfaceCard';
import { ConsensusSiteCard } from './ConsensusSiteCard';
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
            <Busy label="loading the entry" />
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
                profile={profile}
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
  profile,
  activeChainId,
  instance,
  msaRef,
  activeBindingSite,
  onActivateBindingSite,
  onDeactivateBindingSite,
}: {
  lig: DetailedLigandInfo;
  profile: StructureProfile | null;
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

  // The consensus site: this compound's binding site over every entry that contains it, per
  // tubulin family it contacts here. Fetched on demand; the paint is useConsensusSitePaint's.
  const consensusSites = useAppSelector(state => selectConsensusSitesFor(state, lig.chemId));
  const consensusContact = useAppSelector(state => selectConsensusContactFor(state, lig.chemId));
  const [consensusBusy, setConsensusBusy] = useState(false);
  const [fetchConsensusSite] = tubxz_api.endpoints.getCanonicalBindingSite.useLazyQuery();
  const contactedFamilies = useMemo(() => {
    const families = new Set<string>();
    for (const s of lig.sites) {
      const family = getFamilyForChain(profile, authAsymIdFromChainKey(s.chainKey));
      if (family?.startsWith('tubulin_')) families.add(family);
    }
    return [...families].sort();
  }, [lig.sites, profile]);

  // `contact`: every position within 5 A of the compound, or only those that make a typed
  // contact with it. The card's switch calls this again with the other mode.
  const loadConsensusSite = useCallback(async (contact: ConsensusContact) => {
    if (consensusBusy) return;
    setConsensusBusy(true);
    try {
      const fetched = await Promise.all(
        contactedFamilies.map(family =>
          fetchConsensusSite({ chemicalId: lig.chemId, family, contact }, true).unwrap().catch(() => null),
        ),
      );
      dispatch(setConsensusSites({
        chemId: lig.chemId,
        contact,
        sites: fetched.flatMap(site => site ? [{
          family: site.family,
          contact,
          structureCount: site.structure_count,
          typedCount: site.typed_structure_count ?? 0,
          residues: site.residues.map(r => ({
            masterIndex: r.master_index,
            count: r.count,
            frequency: r.frequency,
            interactions: r.interactions ?? {},
          })),
        }] : []),
      }));
    } finally {
      setConsensusBusy(false);
    }
  }, [consensusBusy, contactedFamilies, fetchConsensusSite, dispatch, lig.chemId]);

  const toggleConsensusSite = useCallback(() => {
    if (consensusSites) dispatch(clearConsensusSites(lig.chemId));
    else void loadConsensusSite('shell');
  }, [consensusSites, loadConsensusSite, dispatch, lig.chemId]);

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
        <span className="n yield">{busy || consensusBusy ? '…' : `${lig.count} site${lig.count === 1 ? '' : 's'}`}</span>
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
          {contactedFamilies.length > 0 && (
            <button
              type="button"
              className="hb-icon-btn"
              style={consensusSites ? { color: 'var(--hb-head-accent)' } : undefined}
              onClick={toggleConsensusSite}
              title={consensusSites
                ? 'Hide its consensus site'
                : `Show its consensus site: where ${lig.chemId} binds over every entry that contains it`}
            >
              <LayersIcon size={11} strokeWidth={1.5} />
            </button>
          )}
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
      {consensusSites && (
        <ConsensusSiteCard
          chemId={lig.chemId}
          sites={consensusSites}
          contact={consensusContact}
          busy={consensusBusy}
          onContact={loadConsensusSite}
          msaRef={msaRef}
          onClose={() => dispatch(clearConsensusSites(lig.chemId))}
        />
      )}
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
  const dispatch = useAppDispatch();
  const chainKey = makeChainKey(pdbId, chainId);
  const data = useAppSelector(state => selectChainData(state, chainKey));
  const painted = useAppSelector(state => selectChainEntry(state, chainKey)?.visibility.showVariants ?? false);
  const [all, setAll] = useState(false);
  // The variant the readout describes: the tag under the pointer, else the last one clicked.
  const [hovered, setHovered] = useState<Variant | null>(null);
  const [picked, setPicked] = useState<Variant | null>(null);

  const { structural, literature, litByPosition } = useMemo(() => {
    const variants = data?.variants ?? [];
    const lit = variants.filter(v => v.source === 'morisette');
    const byPos = new Map<number, Variant[]>();
    for (const v of lit) {
      if (!byPos.has(v.masterIndex)) byPos.set(v.masterIndex, []);
      byPos.get(v.masterIndex)!.push(v);
    }
    return {
      structural: variants.filter(v => v.source !== 'morisette').sort((a, b) => a.masterIndex - b.masterIndex),
      literature: lit.length,
      litByPosition: byPos,
    };
  }, [data]);
  const shown = all ? structural : structural.slice(0, VARIANTS_SHOWN);

  // A variant tag points both views at its residue: the sequence window moves to its column and
  // pins it, the camera goes to it. A deletion has no residue in this chain, so only its column
  // is marked.
  const pointAt = (v: Variant) => {
    setPicked(v);
    msaRef.current?.jumpToRange(Math.max(1, v.masterIndex - 30), v.masterIndex + 30);
    if (v.authSeqId == null) {
      msaRef.current?.setHighlight(v.masterIndex, v.masterIndex);
      return;
    }
    msaRef.current?.selectResidueByChainKey(chainKey, v.masterIndex, v.authSeqId);
    instance?.focusResidue(chainId, v.authSeqId);
  };

  const described = hovered ?? picked;

  return (
    <div className="hb-sec">
      <SectionHead title="Variants" meta={`chain ${chainId}`} />
      {data && !data.ligandsOnly ? (
        <>
          <div className="hb-row" style={{ alignItems: 'baseline' }} title="Residues of this chain that differ from the consensus of its family alignment: substitutions, insertions and deletions">
            <span className="hb-label">Structural</span>
            <span className="hb-val">{structural.length}</span>
            <span className="hb-unit flex-1">vs. the family consensus</span>
            {structural.length > 0 && (
              <button
                type="button"
                className="hb-icon-btn self-center"
                style={painted ? { color: 'var(--hb-head-accent)' } : undefined}
                onClick={() => dispatch(setVariantsVisible({ chainKey, visible: !painted }))}
                title={painted ? 'Stop colouring the variant positions' : 'Colour the variant positions on the model and in the sequence'}
              >
                <TagIcon size={11} strokeWidth={1.5} />
              </button>
            )}
          </div>
          {structural.length > 0 && (
            <>
              <div className="hb-wrap" onMouseLeave={() => setHovered(null)}>
                {shown.map((v, i) => {
                  const known = litByPosition.get(v.masterIndex)?.length ?? 0;
                  return (
                    <button
                      key={`${v.masterIndex}-${v.type}-${i}`}
                      type="button"
                      className="hb-tag hb-tag-pick"
                      data-on={picked === v ? '' : undefined}
                      onMouseEnter={() => setHovered(v)}
                      onClick={() => pointAt(v)}
                      title={variantTitle(v, known)}
                    >
                      {known > 0 && <span className="hb-pip" style={{ background: 'var(--hb-head-accent)', width: 4, height: 4 }} />}
                      {variantName(v)}
                    </button>
                  );
                })}
                {structural.length > VARIANTS_SHOWN && (
                  <button
                    type="button"
                    className="hb-tag hb-tag-pick"
                    style={{ borderStyle: 'dashed' }}
                    onClick={() => setAll(v => !v)}
                    title={all ? `Show only the first ${VARIANTS_SHOWN}` : `Show all ${structural.length} variants`}
                  >
                    {all ? 'fewer' : `+ ${structural.length - VARIANTS_SHOWN}`}
                  </button>
                )}
              </div>
              <VariantReadout variant={described} literature={described ? litByPosition.get(described.masterIndex) ?? [] : []} />
            </>
          )}
          <div
            className="hb-row"
            style={{ alignItems: 'baseline' }}
            title="Substitutions reported in the literature for this tubulin family (the curated tubulin mutation database). A dot on a tag above marks a position that has such reports; right-click a residue in the sequence view for the full list at that position"
          >
            <span className="hb-label">Literature</span>
            <span className="hb-val">{literature.toLocaleString()}</span>
            <span className="hb-unit">reported for this family</span>
          </div>
        </>
      ) : (
        <Busy label="loading annotations" />
      )}
    </div>
  );
}

const VARIANT_KIND: Record<string, string> = { substitution: 'substitution', insertion: 'insertion', deletion: 'deletion' };

/** R278K, or –278A for an insertion, R278Δ for a deletion; numbered as the chain is. */
function variantName(v: Variant): string {
  return `${v.fromResidue || '–'}${v.authSeqId ?? v.masterIndex}${v.toResidue || 'Δ'}`;
}

function variantTitle(v: Variant, known: number): string {
  return [
    `${VARIANT_KIND[v.type] ?? v.type}: consensus ${v.fromResidue || 'gap'}, this chain ${v.toResidue || 'gap'}`,
    v.authSeqId != null ? `residue ${v.authSeqId}, alignment column ${v.masterIndex}` : `alignment column ${v.masterIndex} (no residue in this chain)`,
    known > 0 ? `${known} literature report${known === 1 ? '' : 's'} at this position` : 'no literature reports at this position',
    'click: go to it',
  ].join('\n');
}

/** What is known about one variant, in a fixed place under the tags (it does not follow the
 *  pointer): what changed and where, then what the literature reports at the same position. */
function VariantReadout({ variant: v, literature }: { variant: Variant | null; literature: Variant[] }) {
  if (!v) {
    return (
      <div className="hb-site" style={{ minHeight: 34 }}>
        <span className="hb-unit" style={{ whiteSpace: 'normal' }}>
          Point at a variant for what is known about it; click to go to it. A dot marks a position with literature reports.
        </span>
      </div>
    );
  }
  const same = literature.filter(l => l.toResidue === v.toResidue);
  const reports = [...same, ...literature.filter(l => l.toResidue !== v.toResidue)].slice(0, 3);
  return (
    <div className="hb-site" style={{ minHeight: 34, gap: 3 }}>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="hb-val" style={{ color: 'var(--hb-ink-1)', fontWeight: 600 }}>{variantName(v)}</span>
        <span className="hb-unit">
          {VARIANT_KIND[v.type] ?? v.type}, consensus {v.fromResidue || 'gap'} to {v.toResidue || 'gap'} · column {v.masterIndex}
        </span>
        {v.uniprotId && (
          <a className="hb-link" href={`https://www.uniprot.org/uniprotkb/${v.uniprotId}`} target="_blank" rel="noreferrer" title="The UniProt entry of this chain">
            {v.uniprotId}
          </a>
        )}
      </div>
      {v.phenotype && <span className="hb-unit" style={{ whiteSpace: 'normal' }}>{v.phenotype}</span>}
      {literature.length === 0 ? (
        <span className="hb-unit">No literature reports at this position.</span>
      ) : (
        <>
          <span className="hb-unit" style={{ whiteSpace: 'normal' }}>
            Literature at this position: {literature.length} report{literature.length === 1 ? '' : 's'}
            {same.length > 0 ? `, ${same.length} of this same change` : ', none of this same change'}
          </span>
          {reports.map((l, i) => (
            <div key={i} className="flex items-baseline gap-1.5 min-w-0">
              <span className="hb-val flex-shrink-0">{l.fromResidue}{l.utnPosition ?? l.masterIndex}{l.toResidue}</span>
              <span className="hb-unit min-w-0" style={{ whiteSpace: 'normal' }}>
                {[l.phenotype, l.species, l.keywords].filter(Boolean).join(' · ') || 'no phenotype recorded'}
              </span>
              {l.referenceLink && (
                <a className="hb-link flex-shrink-0" href={l.referenceLink} target="_blank" rel="noreferrer" title={l.referenceLink}>ref</a>
              )}
            </div>
          ))}
          {literature.length > reports.length && (
            <span className="hb-unit">+ {literature.length - reports.length} more: right-click the residue in the sequence view</span>
          )}
        </>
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
        <button type="button" className="hb-btn hb-btn-sm" onClick={onOpenAlignDialog}>Align structure / sequence</button>
        <span className="hb-unit">superpose another chain on {activeChainId}</span>
      </div>
    </div>
  );
}
