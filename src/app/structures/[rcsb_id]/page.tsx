'use client';

import { Suspense, useRef, useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useAppSelector, useAppDispatch, useAppStore } from '@/store/store';
import { selectIsChainAligned, selectPositionMapping, clearPdbSequences } from '@/store/slices/sequence_registry';
import { useMolstarInstance } from '@/components/molstar/services/MolstarInstanceManager';

import { useStructureHoverSync } from '@/hooks/useStructureHoverSync';
import { selectSequencesForFamily } from '@/store/slices/sequence_registry';
import {
  selectLoadedStructure,
  selectPolymerComponents,
  selectLigandComponents,
  selectViewMode,
  selectActiveMonomerChainId,
  selectAlignedStructuresForActiveChain,
} from '@/components/molstar/state/selectors';
import { setPrimaryChain, hideAllVisibility, toggleLigandSite, selectChainData } from '@/store/slices/annotationsSlice';
import { selectArrivalActions, clearArrivalActions, setArrivalActions } from '@/store/slices/arrivalActionsSlice';
import { resolveLigandColor } from '@/lib/colors/annotationPaletteResolve';
import { useGetMasterProfileQuery, tubxz_api } from '@/store/tubxz_api';
import { useChainAlignment } from '@/hooks/useChainAlignment';
import { useViewerSync } from '@/hooks/useViewerSync';
import { useConsensusSitePaint } from '@/hooks/useConsensusSitePaint';
import { useResolveTracks } from '@/hooks/useResolveTracks';
import { useMultiChainAnnotations, ChainAnnotationFetcher } from '@/hooks/useMultiChainAnnotations';
import { createClassificationFromProfile } from '@/services/profile_service';
import { getFamilyForChain, chainIsAlignable, StructureProfile } from '@/lib/profile_utils';
import { StructurePanel } from '@/components/structure/StructurePanel';
import { AlignmentDialog } from '@/components/monomer/AlignmentDialog';
import type { ActiveBindingSite } from '@/components/structure/BindingSiteCard';
import { boundLigandsByChain, storedLigandContacts } from '@/lib/contact_kinds';
import { clearConsensusSites } from '@/store/slices/consensusSitesSlice';
import type { ActiveChainInterface } from '@/components/structure/ChainInterfaceCard';
import { ResizablePanelGroup, ResizablePanel } from '@/components/ui/resizable';
import { PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels';
import { Busy, Segmented } from '@/components/harbor/controls';
import { IconCube, IconExport } from '@/components/harbor/icons';
import { PromptLine } from '@/components/harbor/PromptLine';
import { useTheme } from '@/components/harbor/theme';
import { getHexForFamily } from '@/components/molstar/colors/palette';
import { selectExpertHintActive, selectSidePanelOpen, setHoveredChain, setSidePanelOpen } from '@/store/slices/chainFocusSlice';
import { TileBus } from '@/components/molstar/tiles/TileBus';
import { TileCell, TileCaption } from '@/components/molstar/tiles/TileCell';
import { getIsotypeForChain } from '@/lib/profile_utils';
import { SequenceAlignmentPanel, type MSAContextMenuEvent } from '@/components/msa/SequenceAlignmentPanel';
import { ResiduePopupLayer } from '@/components/residue_popup/ResiduePopup';
import type { ResiduePopupTarget } from '@/components/residue_popup/types';
import { API_BASE_URL } from '@/config';
import type { MSAHandle } from '@/components/msa/types';
import { makeChainKey } from '@/lib/chain_key';
import { StageNumbersContext, type StageView } from '@/lib/stageViews';
// ResidueInfoOverlay available but not currently used
import { useChainFocusSync } from '@/hooks/useChainFocusSync';
import { clearFocus } from '@/store/slices/chainFocusSlice';
import {
  AssistantTargetProvider,
  type AssistantTargetValue,
} from '@/components/assistant/AssistantTargetContext';
import { dispatchViewerActions } from '@/components/assistant/viewerCommandDispatcher';
import { describeAppliedActions } from '@/components/assistant/actionHumanizer';
import type { AssistantResult, AssistantSuggestedAction, AssistantViewerActionCall, ViewerAction } from '@/components/assistant/types';
import type { ActionCard, EntityRef, QuerySpec } from '@/components/assistant/globalTypes';
import { ViewerAssistantPanel } from '@/components/assistant/ViewerAssistantPanel';
import type { AssistantRunMeta } from '@/components/assistant/types';
import { AssistantHandoffPanel, useHandoffHere } from '@/components/assistant/AssistantHandoffPanel';
import {
  searchParamsToStructureView,
  type AlignedChainRef,
  type StructureViewParams,
} from '@/lib/url_state';

// The most aligned chains the tiled 3D view draws beside the active one.
const MAX_TILES = 8;
// The side panel's width when it has no remembered one, in percent of the workspace.
const SIDE_PANEL_DEFAULT = 20;

// ============================================================
// Loading overlay
// ============================================================

function LoadingOverlay({ text }: { text: string }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-hb-page">
      <Busy size="lg" timer label={text} />
    </div>
  );
}

type LayoutState = 'molstar-only' | 'split' | 'msa-only';

// ============================================================
// Page
// ============================================================

export default function StructureProfilePage() {
  return (
    <Suspense fallback={<div className="h-full w-full" />}>
      <StructureProfilePageInner />
    </Suspense>
  );
}

function StructureProfilePageInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const pdbIdFromUrl = (params.rcsb_id as string)?.toUpperCase();
  const dispatch = useAppDispatch();

  // Snapshot the URL state at mount. Subsequent URL changes don't re-trigger
  // hydration — that prevents loops with router writebacks.
  const [urlInitialState] = useState<StructureViewParams>(() =>
    searchParamsToStructureView(searchParams)
  );
  const urlHydratedRef = useRef(false);
  const [pendingAligns, setPendingAligns] = useState<AlignedChainRef[]>([]);
  const [pendingRange, setPendingRange] = useState<
    { start: number; end: number } | null
  >(null);
  // One-shot guards so the URL-range focus + MSA jump each fire once per mount.
  const rangeFocusedRef = useRef(false);
  const rangeMsaJumpedRef = useRef(false);
  // Arrival actions (precomputed on landing, replayed here): last-applied nonce
  // so we one-shot per arrival even across StrictMode double-invokes / remounts.
  const arrivalAppliedNonceRef = useRef<number>(0);
  // Whether a binding-site focus has already been applied for the current load,
  // set by EITHER the arrival-action replay or the URL focusLigand fallback, so
  // the two channels never double-toggle the same pocket. Reset on structure change.
  const bindingFocusDoneRef = useRef(false);
  const urlFocusLigandAppliedRef = useRef(false);

  // In-page assistant: surfaced entities + last summary from /nl_query/viewer.
  const [viewerEntities, setViewerEntities] = useState<EntityRef[]>([]);
  const [viewerSummary, setViewerSummary] = useState<string>('');
  const [viewerNavCard, setViewerNavCard] = useState<ActionCard | null>(null);
  const [viewerAnswer, setViewerAnswer] = useState<{ markdown: string; data?: Record<string, unknown> | null; meta?: AssistantRunMeta } | null>(null);
  const [viewerCards, setViewerCards] = useState<ActionCard[]>([]);
  const [viewerSuggestedActions, setViewerSuggestedActions] = useState<AssistantSuggestedAction[]>([]);
  const [viewerQueries, setViewerQueries] = useState<QuerySpec[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const msaRef = useRef<MSAHandle>(null);

  const { instance, isInitialized } = useMolstarInstance(containerRef, 'structure');

  // Redux state
  const loadedStructure = useAppSelector(state => selectLoadedStructure(state, 'structure'));
  const polymerComponents = useAppSelector(state => selectPolymerComponents(state, 'structure'));
  const ligandComponents = useAppSelector(state => selectLigandComponents(state, 'structure'));
  const viewMode = useAppSelector(state => selectViewMode(state, 'structure'));
  const activeChainId = useAppSelector(state => selectActiveMonomerChainId(state, 'structure'));
  const alignedStructures = useAppSelector(state =>
    selectAlignedStructuresForActiveChain(state, 'structure')
  );
  const activeChainKey = activeChainId ? makeChainKey(pdbIdFromUrl, activeChainId) : null;
  const activePositionMapping = useAppSelector(state =>
    activeChainKey ? selectPositionMapping(state, activeChainKey) : null
  );

  // Arrival-action replay: the handoff payload + whether the active chain's
  // per-chain ligand data has loaded (FocusBindingSite reads it and throws if
  // absent — see handleFocusBindingSiteForLLM).
  const arrival = useAppSelector(selectArrivalActions);
  const activeChainData = useAppSelector(state =>
    loadedStructure && activeChainId
      ? selectChainData(state, makeChainKey(loadedStructure, activeChainId))
      : null
  );

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<StructureProfile | null>(null);
  const [structureSequenceChainId, setStructureSequenceChainId] = useState<string | null>(null);
  const loadedFromUrlRef = useRef<string | null>(null);

  const isMonomerView = viewMode === 'monomer';

  // The "effective" chain for the sequence panel: monomer mode uses Redux,
  // structure mode uses local state.
  const sequencePanelChainId = isMonomerView ? activeChainId : structureSequenceChainId;

  // Derive active family from profile + effective chain
  const activeFamily = useMemo(
    () => (sequencePanelChainId ? getFamilyForChain(profile, sequencePanelChainId) : undefined),
    [sequencePanelChainId, profile]
  );

  // Default chain for "enter expert mode": only α/β tubulin chains have an MSA
  // alignment, so prefer the user's currently-selected chain if it qualifies,
  // else the first alignable chain. null => expert mode disabled for this structure.
  const expertDefaultChainId = useMemo(() => {
    if (structureSequenceChainId && chainIsAlignable(profile, structureSequenceChainId)) {
      return structureSequenceChainId;
    }
    return polymerComponents.find(p => chainIsAlignable(profile, p.chainId))?.chainId ?? null;
  }, [structureSequenceChainId, polymerComponents, profile]);

  // Only fetch master data at page level in monomer mode (for MonomerSidebar's masterLength).
  // In structure mode, the panel handles its own master data to avoid RTK Query cache interference.
  const fam = (activeFamily ?? 'tubulin_alpha') as import('@/store/tubxz_api').TubulinFamily;
  const { data: masterData } = useGetMasterProfileQuery(
    { family: fam },
    { skip: !activeFamily || !isMonomerView }
  );

  const chainKey = loadedStructure && sequencePanelChainId
    ? makeChainKey(loadedStructure, sequencePanelChainId)
    : '';


  // PDB sequences scoped to the active family (for useViewerSync color rules).
  // Master sequences are now local to the panel and never enter Redux.
  const familySequences = useAppSelector(state => selectSequencesForFamily(state, activeFamily));
  const pdbSequences = useMemo(
    () => familySequences.filter(s => s.originType === 'pdb'),
    [familySequences]
  );

  // Display sequence IDs (including auxiliaries) emitted by SequenceAlignmentPanel.
  // This must match the actual MSA display order for correct color rule row indexing.
  // Fallback to basic masters+pdb order until the panel emits.
  const masterSequenceIds = useMemo(() => {
    if (!masterData?.sequences || !activeFamily) return [];
    return masterData.sequences.map((seq: any, i: number) => `master__${activeFamily}__${seq.id}`);
  }, [masterData, activeFamily]);

  const fallbackVisibleIds = useMemo(
    () => [...masterSequenceIds, ...pdbSequences.map(s => s.id)],
    [masterSequenceIds, pdbSequences]
  );

  const [displaySequenceIds, setDisplaySequenceIds] = useState<string[]>(fallbackVisibleIds);
  const [displaySequencesForSync, setDisplaySequencesForSync] = useState<import('@/store/slices/sequence_registry').MsaSequence[]>([]);
  const [expandedChainKeys, setExpandedChainKeys] = useState<Set<string>>(() => new Set());
  // Once the MSA panel emits its richer (spacer + aux rows) sequence list, it
  // becomes the authoritative source. Otherwise the fallback effect below kept
  // overwriting it whenever PDB/annotation state churned, dropping the spacer
  // row and shifting downstream color-rule row indices by 1 -- i.e., paints
  // landed on the spacer (invisible) row instead of the PDB chain row.
  const hasPanelEmittedRef = useRef(false);

  // Seed displaySequenceIds from fallback until the panel takes over.
  useEffect(() => {
    if (hasPanelEmittedRef.current) return;
    setDisplaySequenceIds(fallbackVisibleIds);
  }, [fallbackVisibleIds]);

  const handleDisplaySequencesChange = useCallback((seqs: import('@/store/slices/sequence_registry').MsaSequence[]) => {
    hasPanelEmittedRef.current = true;
    setDisplaySequencesForSync(seqs);
    setDisplaySequenceIds(seqs.map(s => s.id));
  }, []);

  // Annotation fetchers.
  // In easy mode the page has no "primary" monomer chain — without seeding
  // the fetcher with the structure's polymer chain ids the ligand pills
  // stay empty until the user opens the MSA panel. Preload every polymer
  // chain when in easy mode so ligands surface as soon as the structure
  // is loaded.
  const preloadChainIds = useMemo(
    () => (isMonomerView ? [] : polymerComponents.map(p => p.chainId)),
    [isMonomerView, polymerComponents]
  );
  const { chainsToFetch, primaryChainKey } = useMultiChainAnnotations(
    loadedStructure,
    activeChainId,
    preloadChainIds,
  );
  useChainFocusSync({
    instance,
    primaryPdbId: loadedStructure,
    primaryChainId: activeChainId,
    alignedStructures,
  });

  useEffect(() => {
    if (primaryChainKey && viewMode === 'monomer') {
      dispatch(setPrimaryChain(primaryChainKey));
    } else {
      dispatch(setPrimaryChain(null));
      dispatch(clearFocus());  // <-- add this
    }
  }, [primaryChainKey, viewMode, dispatch]);


  const chainRowMapRef = useRef<Record<string, { chainKey: string; displayRow: number }>>({});

  const handleMolstarResidueSelect = useCallback((ck: string, masterIdx: number, authSeqId: number, additive: boolean) => {
    msaRef.current?.selectResidueByChainKey(ck, masterIdx, authSeqId, additive);
  }, [msaRef]);

  // Auto-resolve any annotation tracks that haven't been fetched yet.
  useResolveTracks();

  // Consensus binding sites switched on from the ligand rows, as paint under the annotations.
  const consensusOverlay = useConsensusSitePaint({ loadedStructure, profile, isMonomerView, activeChainId, alignedStructures });

  const { handleMSAHover, handleMSAHoverEnd, handleDisplayRangeChange, clearWindowMask, lastHoveredMolstarResidueRef } = useViewerSync({
    overlay: consensusOverlay,
    chainKey,
    molstarInstance: instance,
    msaRef,
    visibleSequenceIds: displaySequenceIds,
    displaySequences: displaySequencesForSync,
    chainRowMap: chainRowMapRef.current,
    expandedChainKeys,
    onMolstarResidueSelect: handleMolstarResidueSelect,
  });

  // ── Alignment dialog state (lifted so MSA labels and popups can trigger it) ──
  const [alignDialogOpen, setAlignDialogOpen] = useState(false);
  const handleOpenAlignDialog = useCallback(() => setAlignDialogOpen(true), []);

  // ── Active binding-site state (lifted so toolbox + card can stay in sync) ──
  const [activeBindingSite, setActiveBindingSite] = useState<ActiveBindingSite | null>(null);

  // Store handle, so callbacks can read fresh state without re-rendering when annotations change.
  const store = useAppStore();

  // The residues listed and drawn are the stored typed contacts of that ligand (the entry's
  // profile), the same records the sequence rows and the API use.
  const handleActivateBindingSite = useCallback(async (
    target: Omit<ActiveBindingSite, 'contacts'>
  ) => {
    if (!instance) return;
    const ligand = store.getState().annotations.chains[target.chainKey]?.data?.ligandSites.find(x => x.id === target.siteId);
    const contacts = ligand ? storedLigandContacts(profile, ligand.ligandId, ligand.ligandChain, ligand.ligandAuthSeqId) : [];
    const shown = await instance.focusLigandBindingSite(target.uniqueKey, contacts);
    if (shown === null) return;
    // Mutually exclusive with the chain-interface card.
    await instance.clearChainInterface();
    setActiveChainInterface(null);
    setActiveBindingSite({ ...target, contacts });
  }, [instance, store, profile]);

  const handleDeactivateBindingSite = useCallback(async () => {
    await instance?.clearBindingSite();
    setActiveBindingSite(null);
  }, [instance]);

  // ── Active chain-interface state (the chain-chain analogue of the binding
  // site; fed by the assistant's ShowChainInterface action). ──
  const [activeChainInterface, setActiveChainInterface] = useState<ActiveChainInterface | null>(null);

  const handleShowChainInterface = useCallback(async (
    authAsymId: string,
    partnerAuthAsymIds?: string[],
  ) => {
    if (!instance) return;
    const pairs = await instance.focusChainInterface(authAsymId, partnerAuthAsymIds);
    if (!pairs) return;
    // Surface the PARTNER-side residue of each bond (what the focused chain touches).
    const contacts = pairs.map((p) => ({
      chainId: p.residueB.chainId,
      authSeqId: p.residueB.authSeqId,
      compId: p.residueB.compId,
      type: p.type,
    }));
    // Mutually exclusive with the ligand binding-site card.
    await instance.clearBindingSite();
    setActiveBindingSite(null);
    setActiveChainInterface({ chainId: authAsymId, label: null, color: '#0d9488', contacts });
  }, [instance]);

  const handleCloseChainInterface = useCallback(async () => {
    await instance?.clearChainInterface();
    setActiveChainInterface(null);
  }, [instance]);

  // ── What comes along into expert mode: only what is bound to its chain ──
  // "Bound" is a typed contact with the chain, read from the entry's profile. The viewer gets
  // the list (it shows those ligands and drops toggles made on any other); here, on entering
  // expert mode or changing its chain, an open binding site whose ligand is not on the chain is
  // closed, an open chain interface is closed, and consensus paints of other compounds go.
  const boundByChain = useMemo(
    () => (profile && loadedStructure && profile.rcsb_id.toUpperCase() === loadedStructure.toUpperCase() ? boundLigandsByChain(profile) : null),
    [profile, loadedStructure],
  );
  useEffect(() => {
    if (!instance) return;
    instance.setBoundLigands(
      boundByChain ? Object.fromEntries(Object.entries(boundByChain).map(([chainId, ligands]) => [chainId, ligands.map(l => l.key)])) : null,
    );
  }, [instance, boundByChain]);
  const openDetailRef = useRef({ activeBindingSite, activeChainInterface });
  openDetailRef.current = { activeBindingSite, activeChainInterface };
  useEffect(() => {
    if (!isMonomerView || !activeChainId || !boundByChain) return;
    const bound = boundByChain[activeChainId] ?? [];
    const open = openDetailRef.current;
    if (open.activeBindingSite && !bound.some(l => l.key === open.activeBindingSite!.uniqueKey)) void handleDeactivateBindingSite();
    if (open.activeChainInterface) void handleCloseChainInterface();
    const chemIds = new Set(bound.map(l => l.chemId));
    for (const chemId of Object.keys(store.getState().consensusSites.byChemId)) {
      if (!chemIds.has(chemId)) dispatch(clearConsensusSites(chemId));
    }
    // Runs on a change of mode or chain only; what is open is read through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMonomerView, activeChainId, boundByChain]);

  // LLM-facing: resolve (chemical_id, optional auth_asym_id) to the matching
  // LigandSite already in Redux, then run the same activate flow the user gets
  // from the ligand-pill toolbox. No fetch — operates entirely on per-chain
  // ligand-neighborhood data fetched at mount.
  const handleFocusBindingSiteForLLM = useCallback(async (
    chemicalId: string,
    authAsymIdOverride?: string | null,
  ) => {
    console.log('[focusBindingSiteForLLM] called', { chemicalId, authAsymIdOverride, activeChainId, loadedStructure });
    if (!instance || !loadedStructure) {
      throw new Error('Viewer not ready');
    }
    const targetChain = authAsymIdOverride ?? activeChainId;
    if (!targetChain) {
      throw new Error('No active chain to focus on');
    }
    const chainKey = makeChainKey(loadedStructure, targetChain);
    const s = store.getState();
    const entry = s.annotations.chains[chainKey];
    const sites = entry?.data?.ligandSites ?? [];
    console.log('[focusBindingSiteForLLM] lookup', {
      chainKey,
      knownChainKeys: Object.keys(s.annotations.chains),
      sitesCount: sites.length,
      sitesLigandIds: sites.map(x => x.ligandId),
    });
    const needle = chemicalId.toUpperCase();
    const site = sites.find(x => x.ligandId.toUpperCase() === needle);
    if (!site) {
      throw new Error(`No ${chemicalId} binding site on chain ${targetChain}`);
    }
    if (!entry?.visibility?.visibleLigandIds.includes(site.id)) {
      dispatch(toggleLigandSite({ chainKey, siteId: site.id }));
    }
    const uniqueKey = `${site.ligandId}_${site.ligandChain}_${site.ligandAuthSeqId}`;
    const color = resolveLigandColor(s.colorOverrides?.ligand, site.ligandId);
    console.log('[focusBindingSiteForLLM] activating', { uniqueKey, color, site });
    await handleActivateBindingSite({
      uniqueKey,
      chemId: site.ligandId,
      color,
      ligandName: site.ligandName,
      drugbankId: site.drugbankId,
      chainKey,
      siteId: site.id,
    });
    const indices = site.masterIndices;
    if (indices && indices.length > 0) {
      const min = Math.min(...indices);
      const max = Math.max(...indices);
      const PAD = 5;
      msaRef.current?.jumpToRange(Math.max(1, min - PAD), max + PAD);
    }
    console.log('[focusBindingSiteForLLM] done');
  }, [instance, loadedStructure, activeChainId, store, dispatch, handleActivateBindingSite]);

  // Wipe binding-site state if we navigate to a different structure — the
  // Molstar component refs we hold would be stale after reload.
  useEffect(() => {
    setActiveBindingSite(null);
    bindingFocusDoneRef.current = false;
    urlFocusLigandAppliedRef.current = false;
  }, [loadedStructure]);

  // ── Direct alignment from popup "+" buttons ──
  const { alignChainFromProfile } = useChainAlignment();
  const handleDirectAlign = useCallback(async (pdbId: string, entityOrChainId: string) => {
    if (!instance || !activeChainId) return;
    const masterLen = masterData?.alignment_length ?? 0;
    if (!masterLen) return;

    // Fetch profile imperatively via RTK Query
    const result = dispatch(tubxz_api.endpoints.getStructureProfile.initiate({ rcsbId: pdbId }));
    try {
      const sourceProfile = await result.unwrap();
      const family = activeFamily;

      // Resolve entity_id to auth_asym_id: the variant stores entity_id (e.g. "1"),
      // but loadAlignedStructure needs auth_asym_id (e.g. "A").
      // Look up via polypeptide instances (which have both entity_id and auth_asym_id).
      let authAsymId = entityOrChainId;
      const polyInstance = sourceProfile.polypeptides?.find(
        (p: any) => p.entity_id === entityOrChainId
      );
      if (polyInstance?.auth_asym_id) {
        authAsymId = polyInstance.auth_asym_id;
      }

      // Block duplicates: is this chain already aligned into the viewer?
      if (selectIsChainAligned(store.getState(), pdbId, authAsymId)) {
        alert(`${pdbId}:${authAsymId} is already loaded in the view.`);
        return;
      }

      const ok = await instance.loadAlignedStructure(activeChainId, pdbId, authAsymId, family);
      if (!ok) return;

      const alignResult = alignChainFromProfile(sourceProfile, authAsymId, masterLen);
      if (alignResult && family) {
        const alignedId = `${pdbId}_${authAsymId}_on_${activeChainId}`;
        instance.styleAlignedChainAsGhost(activeChainId, alignedId, family);
      }
    } catch { /* profile fetch failed */ }
    finally { result.unsubscribe(); }
  }, [instance, activeChainId, activeFamily, masterData, dispatch, alignChainFromProfile, store]);

  // Add an already-resolved (rcsb_id, auth_asym_id) chain to the current
  // alignment in place — used by the assistant's AlignChain action. Mirrors
  // handleDirectAlign but takes a resolved auth_asym_id and stays silent (no
  // alert); no-op if the chain is already aligned.
  const alignChainById = useCallback(async (pdbId: string, authAsymId: string) => {
    if (!instance || !activeChainId) return;
    const masterLen = masterData?.alignment_length ?? 0;
    if (!masterLen) return;
    const family = activeFamily;
    // No-op if the resolver picked the primary chain itself (e.g. "add bovine"
    // while already viewing the bovine structure) or a chain already aligned.
    if (pdbId.toUpperCase() === (loadedStructure ?? '').toUpperCase() && authAsymId === activeChainId) return;
    if (selectIsChainAligned(store.getState(), pdbId, authAsymId)) return;
    const result = dispatch(tubxz_api.endpoints.getStructureProfile.initiate({ rcsbId: pdbId }));
    try {
      const sourceProfile = await result.unwrap();
      const ok = await instance.loadAlignedStructure(activeChainId, pdbId, authAsymId, family);
      if (!ok) return;
      const alignResult = alignChainFromProfile(sourceProfile, authAsymId, masterLen);
      if (alignResult && family) {
        const alignedId = `${pdbId}_${authAsymId}_on_${activeChainId}`;
        instance.styleAlignedChainAsGhost(activeChainId, alignedId, family);
      }
    } catch { /* profile fetch / align failed */ }
    finally { result.unsubscribe(); }
  }, [instance, activeChainId, activeFamily, masterData, dispatch, alignChainFromProfile, store, loadedStructure]);

  // ── Residue popups (multi-popup, unified for MSA + Molstar) ──
  const [popups, setPopups] = useState<ResiduePopupTarget[]>([]);

  const addPopup = useCallback((target: ResiduePopupTarget) => {
    setPopups(prev => {
      const filtered = prev.filter(p => p.id !== target.id);
      return [...filtered, target];
    });
  }, []);

  const removePopup = useCallback((id: string) => {
    setPopups(prev => prev.filter(p => p.id !== id));
  }, []);

  const clearPopups = useCallback(() => setPopups([]), []);

  const handleFocusResidue = useCallback((target: ResiduePopupTarget) => {
    // Focus in Molstar
    if (instance && target.chainId && target.authSeqId !== undefined) {
      instance.focusResidue(target.chainId, target.authSeqId);
    }
    // Center MSA around this column
    const WINDOW = 15;
    const col = target.masterIndex;
    msaRef.current?.jumpToRange(Math.max(1, col - WINDOW), col + WINDOW);
    // Select the residue in the MSA (sticky) for structural residues.
    const pdb = target.pdbId ?? loadedStructure;
    if (pdb && target.chainId && target.authSeqId !== undefined) {
      msaRef.current?.selectResidueByChainKey(makeChainKey(pdb, target.chainId), target.masterIndex, target.authSeqId);
    }
  }, [instance, loadedStructure]);

  // Hovering a residue popup highlights its column in the MSA (transient).
  const handleHoverResidueMsa = useCallback((target: ResiduePopupTarget, enter: boolean) => {
    if (enter) msaRef.current?.setHighlight(target.masterIndex, target.masterIndex);
    else msaRef.current?.clearHighlight();
  }, []);

  // Right-click popup: track mousedown position, only open popup on mouseup if no drag occurred.
  // We can't use onContextMenu because on macOS it fires on mousedown (before any drag).
  const rightMouseDownPos = useRef<{ x: number; y: number } | null>(null);

  const handleContainerMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 2) {
      rightMouseDownPos.current = { x: e.clientX, y: e.clientY };
    }
  }, []);

  const handleContainerMouseUp = useCallback((e: React.MouseEvent) => {
    if (e.button !== 2) return;
    const down = rightMouseDownPos.current;
    rightMouseDownPos.current = null;
    if (!down) return;

    // If the mouse moved more than 5px, it was a camera drag — don't open popup
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (dx * dx + dy * dy > 25) return;

    const hovered = lastHoveredMolstarResidueRef.current;
    if (!hovered || !hovered.position3d) return;

    const { chainKey: hovChainKey, chainId: hovChainId, authSeqId, masterIdx, position3d } = hovered;
    let residueLetter = '?';
    let chainLabel = `${loadedStructure}:${hovChainId}`;
    const seq = pdbSequences.find(s => s.chainRef && makeChainKey(s.chainRef.pdbId, s.chainRef.chainId) === hovChainKey);
    if (seq) {
      residueLetter = seq.sequence[masterIdx - 1] ?? '?';
      if (seq.chainRef) chainLabel = `${seq.chainRef.pdbId}:${seq.chainRef.chainId}`;
    }

    addPopup({
      id: `${chainLabel}:${authSeqId}`,
      residueLetter,
      label: chainLabel,
      masterIndex: masterIdx,
      authSeqId,
      chainId: hovChainId,
      pdbId: seq?.chainRef?.pdbId ?? loadedStructure ?? undefined,
      family: activeFamily ?? undefined,
      anchor: { mode: 'anchored', position3d },
    });
  }, [lastHoveredMolstarResidueRef, pdbSequences, loadedStructure, addPopup, instance, activeFamily]);

  // Suppress browser context menu on the viewer so it doesn't flash during right-clicks
  const handleSuppressContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
  }, []);

  // MSA right-click → anchored (if structural + 3D position available) or static
  const handleMSAContextMenu = useCallback((event: MSAContextMenuEvent) => {
    if (event.structural && instance) {
      // Structural sequence: try to get 3D center for anchored popup
      const { chainLabel, authSeqId, chainId: cId, pdbId: sPdbId } = event.structural;
      const position3d = instance.getResidueCenterPosition(cId, authSeqId);
      if (position3d) {
        addPopup({
          id: `${chainLabel}:${authSeqId}`,
          residueLetter: event.residueLetter,
          label: chainLabel,
          masterIndex: event.masterIndex,
          authSeqId,
          chainId: cId,
          pdbId: sPdbId,
          family: activeFamily ?? undefined,
          anchor: { mode: 'anchored', position3d },
        });
        return;
      }
    }
    // Non-structural or no 3D position: static popup
    const label = event.structural?.chainLabel ?? event.sequenceName ?? 'Unknown';
    const idKey = event.structural
      ? `${event.structural.chainLabel}:${event.structural.authSeqId}`
      : `${event.sequenceName}:${event.masterIndex}`;

    addPopup({
      id: idKey,
      residueLetter: event.residueLetter,
      label,
      masterIndex: event.masterIndex,
      authSeqId: event.structural?.authSeqId,
      chainId: event.structural?.chainId,
      pdbId: event.structural?.pdbId,
      family: activeFamily ?? undefined,
      anchor: { mode: 'static', screenX: event.screenX, screenY: event.screenY },
    });
  }, [instance, addPopup, activeFamily]);


  // Inside the component, after the existing hook calls:
  useStructureHoverSync({
    instanceId: 'structure',
    instance,
    polymerComponents,
    ligandComponents,
    viewMode,
  });
  // Structure loading
  useEffect(() => {
    if (!isInitialized || !instance || !pdbIdFromUrl) return;
    if (loadedFromUrlRef.current === pdbIdFromUrl) return;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      // Start each structure view from a clean slate. The Redux store is
      // session-long (root layout), so PDB sequences from prior structure views
      // linger here — showing as stale MSA rows and, worse, making
      // selectIsChainAligned report the URL's aligned chains as already loaded
      // so pendingAligns skips re-adding them to the freshly-rebuilt 3D scene.
      dispatch(clearPdbSequences());
      try {
        const res = await fetch(`${API_BASE_URL}/structures/${pdbIdFromUrl}/profile`);
        if (!res.ok) throw new Error('Failed to fetch profile');
        const profileData: StructureProfile = await res.json();
        setProfile(profileData);
        const classification = createClassificationFromProfile(profileData);
        const ok = await instance.loadStructure(pdbIdFromUrl, classification);
        if (ok) {
          loadedFromUrlRef.current = pdbIdFromUrl;

          await instance.setStructureGhostColors(true);  // add this

          // Apply URL-driven state once. Mode + chain happen now; aligns and
          // range get staged for later effects (they depend on masterData /
          // activeChainId becoming available).
          if (!urlHydratedRef.current) {
            urlHydratedRef.current = true;
            if (urlInitialState.mode === 'monomer' && urlInitialState.chain) {
              // Only honor a deep-linked expert view for an alignable (α/β)
              // chain; otherwise stay in easy mode rather than open an empty MSA.
              if (chainIsAlignable(profileData, urlInitialState.chain)) {
                try {
                  await instance.enterMonomerView(urlInitialState.chain);
                } catch (e) {
                  console.warn('[url-hydration] enterMonomerView failed:', e);
                }
              } else {
                console.warn(
                  `[url-hydration] expert mode requested for non-alignable chain ${urlInitialState.chain} — staying in easy mode (no MSA alignment)`
                );
              }
            }
            if (urlInitialState.align?.length) {
              setPendingAligns(urlInitialState.align);
            }
            if (urlInitialState.range) {
              setPendingRange(urlInitialState.range);
            }
          }
        } else {
          throw new Error('Failed to load structure');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [isInitialized, instance, pdbIdFromUrl]);

  // Apply URL-pending residue range. Two independent steps:
  //  - Molstar 3D focus: fires as soon as the active chain is set.
  useEffect(() => {
    if (!pendingRange || !activeChainId || !instance || rangeFocusedRef.current) return;
    instance.focusResidueRange(activeChainId, pendingRange.start, pendingRange.end);
    rangeFocusedRef.current = true;
  }, [pendingRange, activeChainId, instance]);

  //  - MSA scroll: waits for the active chain's position mapping (registered
  //    after the MSA mounts), converts the auth_seq_id range to master-index
  //    columns, and jumps the MSA viewport. Clears pendingRange once it runs.
  useEffect(() => {
    if (!pendingRange || rangeMsaJumpedRef.current) return;
    const msa = msaRef.current;
    // Wait (without consuming the one-shot flag) until a non-empty mapping and
    // the MSA handle are both available, so a late-arriving mapping still jumps.
    if (!msa || !activePositionMapping || Object.keys(activePositionMapping).length === 0) return;
    const masters: number[] = [];
    for (const [masterStr, authSeqId] of Object.entries(activePositionMapping)) {
      if (authSeqId >= pendingRange.start && authSeqId <= pendingRange.end) {
        masters.push(parseInt(masterStr, 10));
      }
    }
    if (masters.length > 0) {
      masters.sort((a, b) => a - b);
      const PAD = 5;
      msa.jumpToRange(Math.max(1, masters[0] - PAD), masters[masters.length - 1] + PAD);
    }
    rangeMsaJumpedRef.current = true;
    setPendingRange(null);
  }, [pendingRange, activePositionMapping]);

  // Apply URL-pending alignments once masterData is loaded for the active
  // family. This mirrors the handleDirectAlign flow used by residue popups:
  // fetch source profile, resolve entity_id → auth_asym_id, load aligned
  // structure into Molstar, register the chain with the MSA.
  useEffect(() => {
    if (pendingAligns.length === 0) return;
    if (!instance || !activeChainId || !activeFamily) return;
    const masterLen = masterData?.alignment_length ?? 0;
    if (!masterLen) return;

    let cancelled = false;
    (async () => {
      for (const ref of pendingAligns) {
        if (cancelled) return;
        const sub = dispatch(
          tubxz_api.endpoints.getStructureProfile.initiate({ rcsbId: ref.pdbId })
        );
        try {
          const sourceProfile = await sub.unwrap();
          let authAsymId = ref.authAsymId;
          const polyInstance = sourceProfile.polypeptides?.find(
            (p: any) => p.entity_id === ref.authAsymId
          );
          if (polyInstance?.auth_asym_id) authAsymId = polyInstance.auth_asym_id;

          if (selectIsChainAligned(store.getState(), ref.pdbId, authAsymId)) continue;

          const ok = await instance.loadAlignedStructure(
            activeChainId,
            ref.pdbId,
            authAsymId,
            activeFamily
          );
          if (!ok) continue;

          const alignResult = alignChainFromProfile(sourceProfile, authAsymId, masterLen);
          if (alignResult) {
            const alignedId = `${ref.pdbId}_${authAsymId}_on_${activeChainId}`;
            instance.styleAlignedChainAsGhost(activeChainId, alignedId, activeFamily);
          }
        } catch (e) {
          console.warn('[url-hydration] align failed for', ref, e);
        } finally {
          sub.unsubscribe();
        }
      }
      if (!cancelled) setPendingAligns([]);
    })();

    return () => { cancelled = true; };
  }, [pendingAligns, instance, activeChainId, activeFamily, masterData, dispatch, store, alignChainFromProfile]);

  // Master sequence registration is now handled by SequenceAlignmentPanel.
  // The page still fetches masterData for MonomerSidebar's masterLength prop.

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !instance) return;
    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => instance.viewer.handleResize());
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [instance]);

  // Clear structure sequence panel when entering monomer view
  useEffect(() => {
    if (isMonomerView) setStructureSequenceChainId(null);
  }, [isMonomerView]);
  const handleClearAllAnnotations = useCallback(() => {
    dispatch(hideAllVisibility());
  }, [dispatch]);

  // ── Auto-switch chain in sequence panel on 3D click ──
  const structureSeqChainRef = useRef(structureSequenceChainId);
  structureSeqChainRef.current = structureSequenceChainId;
  const polymerChainIds = useMemo(
    () => new Set(polymerComponents.map(p => p.chainId)),
    [polymerComponents]
  );
  const polymerChainIdsRef = useRef(polymerChainIds);
  polymerChainIdsRef.current = polymerChainIds;
  // α/β chains only — the easy-mode sequence/MSA panel needs an alignment.
  const alignableChainIds = useMemo(
    () => new Set(polymerComponents.filter(p => chainIsAlignable(profile, p.chainId)).map(p => p.chainId)),
    [polymerComponents, profile]
  );
  const alignableChainIdsRef = useRef(alignableChainIds);
  alignableChainIdsRef.current = alignableChainIds;

  // Open the easy-mode sequence/MSA panel for a specific chain (used by the
  // chain dropdown). Gated to alignable families so it never opens empty.
  const handleOpenChainSequence = useCallback((chainId: string) => {
    if (!alignableChainIdsRef.current.has(chainId)) return;
    setStructureSequenceChainId(chainId);
  }, []);

  useEffect(() => {
    if (!instance?.viewer || isMonomerView) return;
    const unsub = instance.viewer.subscribeToClick(info => {
      if (!info) return;
      const currentChain = structureSeqChainRef.current;
      // Only auto-switch if the panel is already open and the click lands on a
      // different polymer chain that actually has an alignment (α/β).
      if (
        currentChain &&
        info.chainId !== currentChain &&
        polymerChainIdsRef.current.has(info.chainId) &&
        alignableChainIdsRef.current.has(info.chainId)
      ) {
        setStructureSequenceChainId(info.chainId);
      }
    });
    return unsub;
  }, [instance, isMonomerView]);

  const showStructureSeqPanel = !isMonomerView && !!structureSequenceChainId;
  const showMonomerPanel = isMonomerView && !!activeChainId;
  const showBottomPanel = showStructureSeqPanel || showMonomerPanel;

  // ── Resizable panel refs + layout state ──
  const molstarPanelRef = useRef<ImperativePanelHandle>(null);
  const msaPanelRef = useRef<ImperativePanelHandle>(null);
  // The side panel: resizable by its edge, hidden and shown from the rail in every mode. Its
  // width is remembered (the group's autoSaveId).
  const sidePanelRef = useRef<ImperativePanelHandle>(null);
  const sidePanelOpen = useAppSelector(selectSidePanelOpen);
  // On mount the panel's remembered state sets the flag (its onCollapse / onExpand); after
  // that a change of the flag moves the panel.
  const sidePanelMountedRef = useRef(false);
  useEffect(() => {
    if (!sidePanelMountedRef.current) { sidePanelMountedRef.current = true; return; }
    const side = sidePanelRef.current;
    if (!side) return;
    if (sidePanelOpen && side.isCollapsed()) side.expand(SIDE_PANEL_DEFAULT);
    if (!sidePanelOpen && !side.isCollapsed()) side.collapse();
  }, [sidePanelOpen]);
  const DEFAULT_MOLSTAR_SIZE = 66;
  const DEFAULT_MSA_SIZE = 34;
  const [layoutState, setLayoutState] = useState<LayoutState>('split');
  // Set when the user explicitly closes the easy-mode MSA, so the auto-default
  // effect below doesn't immediately re-open it with the default chain. Cleared
  // once the panel is reopened (any visible MSA size).
  const msaUserClosedRef = useRef(false);

  const handlePanelLayout = useCallback((sizes: number[]) => {
    const [molstarSize, msaSize] = sizes;
    if (molstarSize === 0 || (msaSize ?? 0) > 99.9) setLayoutState('msa-only');
    else if ((msaSize ?? 0) === 0) setLayoutState('molstar-only');
    else setLayoutState('split');
    if ((msaSize ?? 0) > 0) msaUserClosedRef.current = false;
  }, []);

  // The viewport card's layout strip: 3D only, both, or the sequence only.
  const setLayout = useCallback((next: LayoutState) => {
    const molstar = molstarPanelRef.current;
    const msa = msaPanelRef.current;
    if (next === 'molstar-only') {
      msa?.collapse();
    } else if (next === 'msa-only') {
      msa?.expand(DEFAULT_MSA_SIZE);
      molstar?.collapse();
    } else {
      molstar?.expand(DEFAULT_MOLSTAR_SIZE);
      msa?.expand(DEFAULT_MSA_SIZE);
      molstar?.resize(DEFAULT_MOLSTAR_SIZE);
      msa?.resize(DEFAULT_MSA_SIZE);
    }
  }, []);

  // The 3D canvas takes the theme's page colour as its ground.
  const [theme] = useTheme();
  const canvasGround = theme === 'dark' ? 0x161a20 : 0xffffff;
  useEffect(() => {
    if (!instance || !isInitialized) return;
    instance.viewer.setBackground(canvasGround);
  }, [instance, isInitialized, canvasGround]);

  // ── Tiled 3D view (expert view): the active chain keeps the main viewer, every aligned chain
  //    gets a viewer of its own beside it, and a TileBus keeps camera, highlight and selection
  //    in step. See components/molstar/tiles. ──
  const [tiled, setTiled] = useState(false);
  const visibleAligned = useMemo(
    () => (isMonomerView ? alignedStructures.filter(a => a.visible) : []),
    [isMonomerView, alignedStructures],
  );
  // The structures on stage, numbered (lib/stageViews): the reference chain is 1, the aligned
  // chains follow. An aligned chain keeps its number while its eye is off.
  const stageViews = useMemo<StageView[]>(() => {
    const entry = loadedStructure ?? pdbIdFromUrl;
    if (!isMonomerView || !activeChainId || !entry) return [];
    return [
      { n: 1, rcsb_id: entry.toUpperCase(), auth_asym_id: activeChainId, family: activeFamily ?? null, role: 'reference', visible: true },
      ...alignedStructures.map((a, i): StageView => ({
        n: i + 2, rcsb_id: a.sourcePdbId, auth_asym_id: a.sourceChainId,
        family: a.family ?? activeFamily ?? null, role: 'aligned', visible: a.visible,
      })),
    ];
  }, [isMonomerView, activeChainId, loadedStructure, pdbIdFromUrl, activeFamily, alignedStructures]);
  const stageNumbers = useMemo(
    () => Object.fromEntries(stageViews.map(v => [makeChainKey(v.rcsb_id, v.auth_asym_id), v.n])),
    [stageViews],
  );
  const numberOf = (pdbId: string, chainId: string) => stageNumbers[makeChainKey(pdbId, chainId)] ?? 0;

  // Each tile is a WebGL context and browsers allow about sixteen a page.
  const tileChains = useMemo(() => visibleAligned.slice(0, MAX_TILES), [visibleAligned]);
  const showTiles = tiled && tileChains.length > 0;
  const [savingImage, setSavingImage] = useState(false);
  const [tileBus, setTileBus] = useState<TileBus | null>(null);
  const positionMappings = useAppSelector(state => state.sequenceRegistry.positionMappings);

  // A tile reports the pointer and the click by alignment column; the sequence view follows.
  const tileHooksRef = useRef({
    onHover: (_tileId: string, _column: number, _authSeqId: number) => {},
    onHoverEnd: () => {},
    onClick: (_tileId: string, _column: number, _authSeqId: number, _additive: boolean) => {},
  });
  const tileChainKey = (tileId: string) => {
    const a = alignedStructures.find(x => x.id === tileId);
    return a ? makeChainKey(a.sourcePdbId, a.sourceChainId) : null;
  };
  tileHooksRef.current = {
    onHover: (tileId, column) => {
      const ck = tileChainKey(tileId);
      const msa = msaRef.current;
      if (!ck || !msa) return;
      const row = chainRowMapRef.current[ck];
      if (row && row.displayRow >= 0) {
        msa.setCrosshairHighlight(row.displayRow, column - 1);
        dispatch(setHoveredChain(ck));
      } else {
        msa.setHighlight(column, column);
      }
    },
    onHoverEnd: () => {
      msaRef.current?.clearHighlight();
      dispatch(setHoveredChain(null));
    },
    onClick: (tileId, column, authSeqId, additive) => {
      const ck = tileChainKey(tileId);
      if (ck) msaRef.current?.selectResidueByChainKey(ck, column, authSeqId, additive);
    },
  };

  useEffect(() => {
    if (!instance || !isInitialized || !showTiles) return;
    const bus = new TileBus(instance, {
      onHover: (...args) => tileHooksRef.current.onHover(...args),
      onHoverEnd: () => tileHooksRef.current.onHoverEnd(),
      onClick: (...args) => tileHooksRef.current.onClick(...args),
    }, canvasGround);
    instance.setTileBus(bus);
    setTileBus(bus);
    return () => {
      instance.setTileBus(null);
      bus.dispose();
      setTileBus(null);
    };
    // canvasGround is only the starting value; the effect below keeps it current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance, isInitialized, showTiles]);

  useEffect(() => {
    if (!tileBus || !activeChainId) return;
    const maps: Record<string, Record<number, number> | undefined> = {};
    for (const a of tileChains) maps[a.id] = positionMappings[makeChainKey(a.sourcePdbId, a.sourceChainId)];
    tileBus.setColumns(activeChainId, activePositionMapping ?? undefined, maps);
  }, [tileBus, activeChainId, activePositionMapping, tileChains, positionMappings]);

  useEffect(() => {
    tileBus?.setBackground(canvasGround);
  }, [tileBus, canvasGround]);

  const tileCols = Math.ceil(Math.sqrt(tileChains.length + 1));
  const tileRows = Math.ceil((tileChains.length + 1) / tileCols);

  const expertHintActive = useAppSelector(selectExpertHintActive);

  // Each structure starts fresh: a close on one structure shouldn't keep the
  // MSA suppressed after navigating to another.
  useEffect(() => { msaUserClosedRef.current = false; }, [loadedStructure]);

  // Auto expand/collapse MSA panel based on whether the bottom panel should be visible.
  // In structure (easy) mode, it starts collapsed until a chain is clicked; in monomer
  // mode it follows activeChainId. We keep the molstar panel expanded across the toggle.
  useEffect(() => {
    const msa = msaPanelRef.current;
    if (!msa) return;
    if (showBottomPanel) {
      if (msa.isCollapsed()) {
        msa.expand(DEFAULT_MSA_SIZE);
        msa.resize(DEFAULT_MSA_SIZE);
      }
    } else {
      if (!msa.isCollapsed()) msa.collapse();
    }
    // showBottomPanel is derived above; refs are stable
  }, [showBottomPanel]);

  // Easy mode: when the user opens MSA via the layout bar (no chain selected yet),
  // default to the first α/β chain so the panel renders a populated alignment.
  // If the structure has no alignable chain, leave it unset (nothing to show).
  useEffect(() => {
    if (isMonomerView) return;
    if (msaUserClosedRef.current) return; // user closed it; don't auto-reopen
    if (layoutState === 'molstar-only') return;
    if (structureSequenceChainId) return;
    if (!expertDefaultChainId) return;
    setStructureSequenceChainId(expertDefaultChainId);
  }, [layoutState, isMonomerView, structureSequenceChainId, expertDefaultChainId]);

  // Single place that dispatches a batch of viewer actions with the page's
  // full dispatch context. Reused by the assistant handler (auto-apply) and by
  // suggested-action chips (user click).
  // Whether the viewer holds an undo point. The stack lives in the instance
  // (not reactive), so it is re-read after every batch and whenever the
  // structure or view mode changes (both clear it).
  const [canUndo, setCanUndo] = useState(false);
  useEffect(() => {
    setCanUndo(instance?.getViewState().can_undo ?? false);
  }, [instance, loadedStructure, viewMode, activeChainId]);

  const runViewerActions = useCallback(
    async (actions: ViewerAction[]) => {
      if (!instance) return [] as Awaited<ReturnType<typeof dispatchViewerActions>>;
      const reports = await dispatchViewerActions(instance, actions, {
        alignChain: alignChainById,
        dispatch,
        getTracks: () => {
          const s = store.getState();
          return s.annotationTracks.order
            .map((id: string) => s.annotationTracks.tracks[id])
            .filter(Boolean);
        },
        viewMode,
        focusBindingSite: handleFocusBindingSiteForLLM,
        showChainInterface: handleShowChainInterface,
      });
      setCanUndo(instance.getViewState().can_undo);
      return reports;
    },
    [instance, alignChainById, dispatch, store, viewMode, handleFocusBindingSiteForLLM, handleShowChainInterface],
  );

  // Development only: send viewer actions by hand from the browser console, to try what the
  // viewer does with an action before (or without) the assistant producing it:
  //   __runViewerActions([{ type: 'StyleResidues', args: { targets: [...], color: '#d62728' } }])
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    (window as unknown as { __runViewerActions?: typeof runViewerActions }).__runViewerActions = runViewerActions;
    return () => { delete (window as unknown as { __runViewerActions?: unknown }).__runViewerActions; };
  }, [runViewerActions]);

  // Run a single suggested action (clicked chip). Failures are swallowed to a
  // console warning — the chip is best-effort.
  const onRunSuggestedAction = useCallback(
    async (action: AssistantViewerActionCall) => {
      const reports = await runViewerActions([action as unknown as ViewerAction]);
      const failed = reports.filter(r => !r.ok);
      if (failed.length) {
        console.warn('[assistant] suggested action failed', failed.map(r => r.error));
      }
    },
    [runViewerActions],
  );

  // Replay precomputed arrival actions handed off from a landing card click.
  // Mirrors the pendingAligns gating: wait until the structure is loaded in
  // expert mode with master data, the URL-pending aligns have drained, and the
  // active chain's ligand data is present (FocusBindingSite reads it). One-shot
  // per arrival (by nonce, claimed synchronously before the await); cleared
  // after applying so a refresh / back-nav doesn't re-apply.
  useEffect(() => {
    if (arrival.actions.length === 0) return;
    if (arrival.nonce === arrivalAppliedNonceRef.current) return;
    if (!loadedStructure || (arrival.rcsbId ?? '').toUpperCase() !== loadedStructure.toUpperCase()) return;
    if (!instance || !activeChainId || !activeFamily) return;
    if (viewMode !== 'monomer') return;
    if ((masterData?.alignment_length ?? 0) === 0) return;
    if (pendingAligns.length > 0) return;
    if (!activeChainData) return; // annoReady: the active chain's ligand data has loaded

    arrivalAppliedNonceRef.current = arrival.nonce;
    const actions = arrival.actions as unknown as ViewerAction[];
    // Claim the binding-site focus so the URL focusLigand fallback won't re-run it
    // after this replay clears the arrival slice.
    if (actions.some((a) => a.type === 'FocusBindingSite')) bindingFocusDoneRef.current = true;
    (async () => {
      try {
        const reports = await runViewerActions(actions);
        const failed = reports.filter(r => !r.ok);
        if (failed.length) {
          console.warn('[arrival] some actions failed', failed.map(r => r.error));
        }
      } catch (e) {
        console.warn('[arrival] replay failed', e);
      } finally {
        dispatch(clearArrivalActions());
      }
    })();
  }, [
    arrival,
    loadedStructure,
    instance,
    activeChainId,
    activeFamily,
    viewMode,
    masterData,
    pendingAligns,
    activeChainData,
    runViewerActions,
    dispatch,
  ]);

  // A card that targets the structure already open is applied here: enter expert
  // view on its chain and hand what it paints to the replay effect above. A
  // router.push to the same structure would do nothing, because the URL is read
  // once at mount.
  const handleCardHere = useCallback(
    (card: ActionCard): boolean => {
      if (!instance || !loadedStructure || !profile) return false;
      if ((card.rcsb_id ?? '').toUpperCase() !== loadedStructure.toUpperCase()) return false;
      if (card.action !== 'open_expert' && card.action !== 'inspect_ligand') return false;
      const chain = card.primary_chain ?? card.suggested_chain ?? activeChainId;
      if (!chain || !chainIsAlignable(profile, chain)) return false;
      let actions = (card.arrival_actions ?? []) as unknown as AssistantViewerActionCall[];
      if (actions.length === 0 && card.action === 'inspect_ligand' && card.chemical_id) {
        actions = [{ type: 'FocusBindingSite', args: { chemical_id: card.chemical_id, auth_asym_id: chain } }];
      }
      if (card.aligned?.length) {
        setPendingAligns(card.aligned.map(a => ({ pdbId: a.rcsb_id, authAsymId: a.auth_asym_id })));
      }
      if (actions.length) dispatch(setArrivalActions({ rcsbId: loadedStructure, actions }));
      if (viewMode !== 'monomer' || activeChainId !== chain) {
        Promise.resolve(instance.enterMonomerView(chain)).catch(e =>
          console.warn('[card-here] enterMonomerView failed', e),
        );
      }
      return true;
    },
    [instance, loadedStructure, profile, activeChainId, viewMode, dispatch],
  );

  // Fallback for the focusLigand URL param (e.g. a refreshed or shared
  // /structures/X?mode=monomer&chain=A&focus_ligand=LOC link, where the Redux
  // arrival-action handoff was lost on reload). Mirrors the arrival effect's
  // gating so the pocket is shown once the chain's ligand data is ready. The
  // arrival channel owns the focus when present; this is purely the no-handoff
  // path, guarded by bindingFocusDoneRef so the two never double-toggle.
  useEffect(() => {
    if (urlFocusLigandAppliedRef.current || bindingFocusDoneRef.current) return;
    const chem = urlInitialState.focusLigand;
    if (!chem) return;
    if (arrival.actions.length > 0) return; // the arrival replay will handle it
    if (!instance || !activeChainId || !activeFamily) return;
    if (viewMode !== 'monomer') return;
    if ((masterData?.alignment_length ?? 0) === 0) return;
    if (pendingAligns.length > 0) return;
    if (!activeChainData) return;

    urlFocusLigandAppliedRef.current = true;
    bindingFocusDoneRef.current = true;
    handleFocusBindingSiteForLLM(chem, urlInitialState.chain ?? undefined).catch((e) =>
      console.warn('[url-focus-ligand] focus failed', e),
    );
  }, [
    urlInitialState,
    arrival.actions.length,
    instance,
    activeChainId,
    activeFamily,
    viewMode,
    masterData,
    pendingAligns,
    activeChainData,
    handleFocusBindingSiteForLLM,
  ]);

  // ── Assistant target: enables the cross-page PillChatInput to drive this viewer ──
  const assistantValue = useMemo<AssistantTargetValue | null>(() => {
    if (!instance || !loadedStructure) return null;
    return {
      target: 'viewer',
      placeholder: 'Ask about this structure...',
      undo: {
        available: canUndo,
        run: async () => {
          const reports = await runViewerActions([{ type: 'UndoLastChange', args: {} }]);
          const failed = reports.find(r => !r.ok);
          return failed ? { error: failed.error ?? 'Could not undo.' } : { summary: 'Last change undone.' };
        },
      },
      handle: async (text, signal) => {
        const loadedTracks = (() => {
          const s = store.getState();
          return s.annotationTracks.order
            .map((id: string) => s.annotationTracks.tracks[id]?.spec?.label)
            .filter(Boolean) as string[];
        })();
        const body = {
          text,
          page_context: {
            page: 'structure',
            rcsb_id: loadedStructure,
            chain_ids: polymerComponents.map(p => p.chainId),
            ligand_keys: ligandComponents.map(l => l.uniqueKey),
            view_mode: viewMode,
            // What differs from the default view, so "the other chain" or
            // "undo that" means something to a single-shot assistant.
            view_state: instance?.getViewState() ?? null,
            active_monomer_chain: activeChainId,
            active_family: activeFamily,
            // The structures on stage in expert view, by the numbers the user sees, so a
            // request can name one of them ("structure 2"). One whose eye is off is sent
            // too, marked hidden, so the answer can say that instead of "no structure 3".
            views: stageViews.map(({ visible, ...v }) => (visible ? v : { ...v, hidden: true })),
            layout: showTiles ? 'tiled' : 'superposed',
            loaded_tracks: loadedTracks,
          },
        };
        const resp = await fetch(`${API_BASE_URL}/assistant/query`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        });
        if (resp.status === 429) {
          // nginx rate limit on the LLM endpoints.
          return { clarification: 'The assistant is getting a lot of questions right now. Please try again in a minute.' };
        }
        if (!resp.ok) {
          const txt = await resp.text().catch(() => '');
          return { error: `HTTP ${resp.status}: ${txt.slice(0, 200)}` };
        }
        const data = (await resp.json()) as AssistantResult;

        const resetPanel = () => {
          setViewerEntities([]);
          setViewerSummary('');
          setViewerNavCard(null);
          setViewerAnswer(null);
          setViewerCards([]);
          setViewerSuggestedActions([]);
          setViewerQueries([]);
        };

        if (data.kind === 'clarify') {
          resetPanel();
          return { clarification: data.clarification ?? 'Please clarify.' };
        }
        if (data.kind === 'cannot') {
          // Honest decline — surface as a soft note, not a red error.
          resetPanel();
          return { clarification: data.reason ?? "I can't answer that with the data we have." };
        }

        // kind === 'respond' — render whatever is present and auto-apply actions.
        const reports = await runViewerActions(
          (data.viewer_actions ?? []) as unknown as ViewerAction[],
        );
        // A pure view command ("rotate left", "show chain B as a surface")
        // carries no answer, table or cards. It must not wipe the panel: the
        // user is usually adjusting the view of the answer they just got.
        const pureViewCommand =
          (data.viewer_actions?.length ?? 0) > 0 && !data.answer_markdown && !data.data && !(data.cards?.length);
        if (!pureViewCommand) {
          resetPanel();
          setViewerEntities(data.entities ?? []);
          setViewerSummary(data.summary ?? '');
          setViewerCards(data.cards ?? []);
          setViewerQueries(data.queries ?? []);
          setViewerSuggestedActions(data.suggested_actions ?? []);
        }
        // Set the answer block when there's prose OR structured data (e.g. a
        // table-only answer with just a short lead-in or none at all).
        if (data.answer_markdown || data.data) {
          setViewerAnswer({ markdown: data.answer_markdown ?? '', data: data.data ?? null, meta: data.meta });
        }

        // Surface action failures and server-dropped actions honestly.
        const failed = reports.filter(r => !r.ok);
        const dropped = data.dropped_actions ?? [];
        if (failed.length > 0 || dropped.length > 0) {
          // A reason the backend wrote for the user (a residue set that could not be drawn, a
          // change that does not reach a numbered structure) is said as it is; anything else
          // keeps the action's name in front. One the answer already carries is not repeated.
          const plain = (d: { type: string; on?: boolean }) =>
            d.on || d.type === 'StyleResidues' || d.type === 'IsolateResidues';
          const parts: string[] = [
            ...failed.map(r => `${r.action.type}: ${r.error ?? 'unknown'}`),
            ...dropped
              .filter(d => !(data.answer_markdown ?? '').includes(d.reason))
              .map(d => (plain(d) ? d.reason : `${d.type}: ${d.reason}`)),
          ];
          const ok = reports.filter(r => r.ok);
          const detail = parts.join('; ');
          // If at least some actions applied, or there's an answer/cards to show,
          // a soft note; only a hard error if nothing useful came back.
          const haveContent = ok.length > 0 || !!data.answer_markdown || (data.cards?.length ?? 0) > 0 || (data.suggested_actions?.length ?? 0) > 0;
          if (!haveContent) return { error: detail };
          const done = describeAppliedActions(ok.map(r => r.action as unknown as AssistantViewerActionCall));
          return { summary: [done, detail ? `Not done: ${detail}.` : ''].filter(Boolean).join(' ') || 'Answer ready.' };
        }
        // The confirmation of a view change is written here, from the actions
        // that actually ran, not by the model.
        const applied = describeAppliedActions(reports.filter(r => r.ok).map(r => r.action as unknown as AssistantViewerActionCall));
        return { summary: data.summary || (data.answer_markdown ? 'Answer ready.' : applied || `${reports.length} action(s) applied`) };
      },
    };
  }, [
    instance,
    loadedStructure,
    polymerComponents,
    ligandComponents,
    viewMode,
    activeChainId,
    activeFamily,
    stageViews,
    showTiles,
    store,
    runViewerActions,
    canUndo,
  ]);

  const ready = isInitialized && !isLoading;
  const handleSaveImage = async () => {
    if (!instance) return;
    const name = [loadedStructure ?? pdbIdFromUrl, isMonomerView && activeChainId].filter(Boolean).join('_');
    setSavingImage(true);
    try {
      await instance.viewer.saveImage(`${name}.png`);
    } catch (e) {
      console.error('Saving the 3D view failed', e);
    } finally {
      setSavingImage(false);
    }
  };
  // The sequence view needs an alpha or beta chain: nothing else has an alignment.
  const hasSequence = isMonomerView || !!expertDefaultChainId;
  const NO_SEQUENCE_TIP = 'No alpha or beta tubulin chain';
  const activeIsotype = activeChainId ? getIsotypeForChain(profile, activeChainId) : null;
  const dismissAssistant = () => {
    setViewerEntities([]);
    setViewerSummary('');
    setViewerNavCard(null);
    setViewerAnswer(null);
    setViewerCards([]);
    setViewerSuggestedActions([]);
    setViewerQueries([]);
  };
  const hasLiveResponse =
    viewerEntities.length > 0 || !!viewerSummary || !!viewerNavCard ||
    !!viewerAnswer || viewerCards.length > 0 || viewerSuggestedActions.length > 0;
  // What brought the visitor here (an answer on another page), until an answer given here
  // takes its place in the prompt's pop-up.
  const handoffHere = useHandoffHere(loadedStructure);
  const assistantPanel = hasLiveResponse
    ? (close: () => void) => (
      <ViewerAssistantPanel
        entities={viewerEntities}
        summary={viewerSummary}
        navCard={viewerNavCard}
        answer={viewerAnswer}
        cards={viewerCards}
        queries={viewerQueries}
        suggestedActions={viewerSuggestedActions}
        onRunAction={onRunSuggestedAction}
        onCardHere={handleCardHere}
        instance={instance}
        onDismiss={() => { dismissAssistant(); close(); }}
      />
    )
    : handoffHere
      ? (close: () => void) => <AssistantHandoffPanel loadedStructure={loadedStructure} onClose={close} />
      : null;

  // The page on the desk: the Structure panel docked at the left, then a column of two cards,
  // the viewport over the sequence, with a splitter between them.
  return (
    <StageNumbersContext.Provider value={stageNumbers}>
    <AssistantTargetProvider value={assistantValue}>
    <div className="h-full w-full p-2 overflow-hidden">
      {chainsToFetch.map(chain => (
        <ChainAnnotationFetcher key={chain.chainKey} {...chain} />
      ))}

      <ResizablePanelGroup direction="horizontal" autoSaveId="tubxz.workspace.side" className="h-full w-full">
      <ResizablePanel
        ref={sidePanelRef}
        id="side"
        order={1}
        defaultSize={SIDE_PANEL_DEFAULT}
        minSize={12}
        maxSize={45}
        collapsible
        collapsedSize={0}
        onCollapse={() => dispatch(setSidePanelOpen(false))}
        onExpand={() => dispatch(setSidePanelOpen(true))}
      >
      <div className="h-full min-w-0" style={sidePanelOpen ? undefined : { display: 'none' }}>
      <StructurePanel
        loadedStructure={loadedStructure ?? pdbIdFromUrl}
        profile={profile}
        polymerComponents={polymerComponents}
        instance={instance}
        activeChainId={activeChainId}
        sequenceChainId={sequencePanelChainId}
        isMonomerView={isMonomerView}
        msaRef={msaRef}
        alignedStructures={alignedStructures}
        activeBindingSite={activeBindingSite}
        onActivateBindingSite={handleActivateBindingSite}
        onDeactivateBindingSite={handleDeactivateBindingSite}
        activeChainInterface={activeChainInterface}
        onCloseChainInterface={handleCloseChainInterface}
        onOpenChainSequence={handleOpenChainSequence}
        onOpenAlignDialog={handleOpenAlignDialog}
      />
      </div>
      </ResizablePanel>

      <PanelResizeHandle className="hb-splitter-v" style={sidePanelOpen ? undefined : { display: 'none' }} />

      <ResizablePanel id="main" order={2} minSize={40}>
      {/* ── Viewport (top) | splitter | Sequence (bottom) ── */}
      <ResizablePanelGroup
        direction="vertical"
        className="h-full min-w-0"
        onLayout={handlePanelLayout}
      >
        <ResizablePanel
          ref={molstarPanelRef}
          defaultSize={DEFAULT_MOLSTAR_SIZE}
          minSize={20}
          collapsible
          collapsedSize={0}
        >
          <main className="hb-card h-full">
            <div className="hb-view-head">
              <IconCube size={14} />
              <span className="hb-view-title">Structure</span>
              {isMonomerView && activeChainId ? (
                <span className="hb-view-meta inline-flex items-center gap-[5px]">
                  <span className="hb-pip" style={{ background: getHexForFamily(activeFamily) }} />
                  chain {activeChainId}
                  {activeIsotype && <span className="hb-tag">{activeIsotype}</span>}
                </span>
              ) : (
                <span className="hb-view-meta">whole assembly</span>
              )}
              <PromptLine inline placeholder={isMonomerView ? 'ask about this chain...' : 'ask about this structure...'} panel={assistantPanel} />
              <span className="flex-1" />
              {tileChains.length > 0 && (
                <Segmented
                  className="mr-1.5"
                  value={tiled ? 'tiles' : 'one'}
                  onChange={v => setTiled(v === 'tiles')}
                  options={[
                    { value: 'one', label: 'Superposed', title: 'One view' },
                    { value: 'tiles', label: 'Tiled', title: 'One view per chain' },
                  ]}
                />
              )}
              <Segmented
                value={isMonomerView ? 'expert' : 'easy'}
                onChange={mode => {
                  if (mode === 'easy' && isMonomerView) instance?.exitMonomerView();
                  if (mode === 'expert' && !isMonomerView && expertDefaultChainId) instance?.enterMonomerView(expertDefaultChainId);
                }}
                options={[
                  { value: 'easy', label: 'Easy', title: 'The whole structure' },
                  {
                    value: 'expert',
                    label: 'Expert',
                    disabled: !isMonomerView && !expertDefaultChainId,
                    title: expertDefaultChainId || isMonomerView
                      ? 'One chain, with its alignment'
                      : NO_SEQUENCE_TIP,
                  },
                ]}
                // A chain row that leads to expert mode is hovered: the strip takes the accent line.
                style={expertHintActive && !isMonomerView ? { borderColor: 'var(--hb-accent)' } : undefined}
              />
              <Segmented
                className="ml-1.5"
                value={layoutState === 'molstar-only' ? '3d' : layoutState === 'msa-only' ? 'seq' : 'split'}
                onChange={lay => setLayout(lay === '3d' ? 'molstar-only' : lay === 'seq' ? 'msa-only' : 'split')}
                options={[
                  { value: '3d', label: '3D', title: 'The 3D view only' },
                  { value: 'split', label: 'Split', title: hasSequence ? '3D over the sequence view' : NO_SEQUENCE_TIP, disabled: !hasSequence },
                  { value: 'seq', label: 'Seq', title: hasSequence ? 'The sequence view only' : NO_SEQUENCE_TIP, disabled: !hasSequence },
                ]}
              />
              {/* Tiles are viewers of their own; the main one would save only the first of them. */}
              <button
                type="button"
                className="hb-icon-btn ml-1 disabled:opacity-40 disabled:pointer-events-none"
                title="Save the 3D view as an image"
                disabled={!ready || showTiles || savingImage}
                onClick={handleSaveImage}
              >
                <IconExport size={14} />
              </button>
            </div>

            {/* The stage: Mol* draws here; what floats over it keeps to the corners. */}
            <div className="relative flex-1 min-h-0 bg-hb-page">
              {/* One view, or a grid of them. The main viewer's element is the same node in both
                  (Mol* is mounted in it and would be torn down if it were replaced). */}
              <div
                className="absolute inset-0"
                style={showTiles ? {
                  display: 'grid',
                  gridTemplateColumns: `repeat(${tileCols}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${tileRows}, minmax(0, 1fr))`,
                  gap: 1,
                  background: 'var(--hb-card-line)',
                } : undefined}
              >
                <div className={showTiles ? 'relative min-w-0 min-h-0 bg-hb-page' : 'absolute inset-0'}>
                  <div
                    ref={containerRef}
                    className="absolute inset-0"
                    onMouseDown={handleContainerMouseDown}
                    onMouseUp={handleContainerMouseUp}
                    onContextMenu={handleSuppressContextMenu}
                  />
                  {showTiles && activeChainId && (
                    <TileCaption n={1} pdbId={loadedStructure ?? pdbIdFromUrl} chainId={activeChainId} family={activeFamily}>
                      {visibleAligned.length > tileChains.length && (
                        <span className="hb-note">+ {visibleAligned.length - tileChains.length} not tiled</span>
                      )}
                    </TileCaption>
                  )}
                </div>
                {showTiles && tileChains.map(a => (
                  <TileCell
                    key={a.id}
                    id={a.id}
                    n={numberOf(a.sourcePdbId, a.sourceChainId)}
                    pdbId={a.sourcePdbId}
                    chainId={a.sourceChainId}
                    family={a.family ?? activeFamily}
                    rmsd={a.rmsd}
                    transform={instance?.getAlignedTransform(a.id) ?? null}
                    bus={tileBus}
                  />
                ))}
              </div>

              {!ready && !error && (
                <LoadingOverlay text={isLoading ? 'loading the structure' : 'starting the viewer'} />
              )}
              {error && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-hb-page">
                  <span className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>{error}</span>
                </div>
              )}

            </div>
          </main>
        </ResizablePanel>

        <PanelResizeHandle className="hb-splitter" style={layoutState === 'split' ? undefined : { display: 'none' }} />

        <ResizablePanel
          ref={msaPanelRef}
          defaultSize={isMonomerView ? DEFAULT_MSA_SIZE : 0}
          minSize={15}
          collapsible
          collapsedSize={0}
        >
          <section className="hb-card h-full">
            {showBottomPanel && sequencePanelChainId && (
              <SequenceAlignmentPanel
                ref={msaRef}
                chainId={sequencePanelChainId}
                onChainChange={chainId => {
                  if (isMonomerView) {
                    instance?.enterMonomerView(chainId);
                  } else {
                    setStructureSequenceChainId(chainId);
                  }
                }}
                profile={profile}
                instance={instance}
                polymerComponents={polymerComponents}
                pdbId={loadedStructure}
                onClose={() => {
                  if (isMonomerView) {
                    instance?.exitMonomerView();
                  } else {
                    // Easy mode: actually collapse the panel and don't let the
                    // auto-default effect re-open it with the default chain.
                    msaUserClosedRef.current = true;
                    setStructureSequenceChainId(null);
                    msaPanelRef.current?.collapse();
                  }
                }}
                alignedStructures={isMonomerView ? alignedStructures : undefined}
                onResidueHover={handleMSAHover}
                onResidueLeave={handleMSAHoverEnd}
                onChainRowMapChange={(map) => { chainRowMapRef.current = map; }}
                onClearColors={handleClearAllAnnotations}
                onWindowMaskChange={handleDisplayRangeChange}
                onWindowMaskClear={clearWindowMask}
                onResidueContextMenu={handleMSAContextMenu}
                onDisplaySequencesChange={handleDisplaySequencesChange}
                onExpandedChainKeysChange={setExpandedChainKeys}
                onAddAlignment={isMonomerView ? handleOpenAlignDialog : undefined}
              />
            )}
          </section>
        </ResizablePanel>
      </ResizablePanelGroup>
      </ResizablePanel>
      </ResizablePanelGroup>

      {/* ── AlignmentDialog (lifted from MonomerSidebar) ── */}
      {alignDialogOpen && activeChainId && isMonomerView && (
        <AlignmentDialog
          targetChainId={activeChainId}
          targetFamily={activeFamily}
          instance={instance}
          masterLength={masterData?.alignment_length ?? 0}
          alignedStructures={alignedStructures}
          primaryPdbId={loadedStructure}
          onClose={() => setAlignDialogOpen(false)}
        />
      )}

      <ResiduePopupLayer popups={popups} instance={instance} onClose={removePopup} onCloseAll={clearPopups} onFocusResidue={handleFocusResidue} onAlignChain={isMonomerView ? handleDirectAlign : undefined} onHoverResidue={handleHoverResidueMsa} />
    </div>
    </AssistantTargetProvider>
    </StageNumbersContext.Provider>
  );
}
