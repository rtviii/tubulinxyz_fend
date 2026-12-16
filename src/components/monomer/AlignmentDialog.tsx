import { useEffect, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Segmented } from '@/components/harbor/controls';
import { AlignStructureForm } from './AlignStructureForm';
import { PolymerBrowser } from './PolymerBrowser';
import { RawFastaForm } from './RawFastaForm';
import { useChainAlignment } from '@/hooks/useChainAlignment';
import { useGetStructureProfileQuery } from '@/store/tubxz_api';
import { useAppStore } from '@/store/store';
import { selectIsChainAligned } from '@/store/slices/sequence_registry';
import { makeChainKey } from '@/lib/chain_key';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';
import type { AlignedStructure } from '@/components/molstar/core/types';

interface AlignmentDialogProps {
  targetChainId: string;
  targetFamily?: string;
  instance: MolstarInstance | null;
  masterLength: number;
  alignedStructures: AlignedStructure[];
  primaryPdbId: string | null;
  onClose: () => void;
}

type Tab = 'browse' | 'direct' | 'fasta';

export function AlignmentDialog({
  targetChainId,
  targetFamily,
  instance,
  masterLength,
  alignedStructures,
  primaryPdbId,
  onClose,
}: AlignmentDialogProps) {
  const [tab, setTab] = useState<Tab>('browse');

  // Build set of already-aligned chain keys (including primary)
  const alignedChainKeys = useMemo(() => {
    const keys = new Set<string>();
    if (primaryPdbId && targetChainId) {
      keys.add(makeChainKey(primaryPdbId, targetChainId));
    }
    for (const a of alignedStructures) {
      keys.add(makeChainKey(a.sourcePdbId, a.sourceChainId));
    }
    return keys;
  }, [primaryPdbId, targetChainId, alignedStructures]);

  // ── Browse-mode alignment ──
  const [pendingAlign, setPendingAlign] = useState<{
    pdbId: string; chainId: string; family?: string;
  } | null>(null);
  const [alignError, setAlignError] = useState<string | null>(null);

  const { alignChainFromProfile } = useChainAlignment();
  const store = useAppStore();

  const {
    data: sourceProfile,
    error: profileError,
  } = useGetStructureProfileQuery(
    { rcsbId: pendingAlign?.pdbId ?? '' },
    { skip: !pendingAlign }
  );

  useEffect(() => {
    if (!pendingAlign) return;

    if (profileError) {
      setAlignError(`Could not fetch profile for ${pendingAlign.pdbId}`);
      setPendingAlign(null);
      return;
    }

    if (!sourceProfile) return;

    const doAlign = async () => {
      if (!instance) return;

      // Block duplicates: is this chain already aligned into the viewer?
      if (selectIsChainAligned(store.getState(), pendingAlign.pdbId, pendingAlign.chainId)) {
        alert(`${pendingAlign.pdbId}:${pendingAlign.chainId} is already loaded in the view.`);
        setPendingAlign(null);
        return;
      }

      const ok = await instance.loadAlignedStructure(
        targetChainId, pendingAlign.pdbId, pendingAlign.chainId, pendingAlign.family
      );

      if (!ok) {
        setAlignError(`Failed to superpose ${pendingAlign.pdbId}:${pendingAlign.chainId}`);
        setPendingAlign(null);
        return;
      }

      const result = alignChainFromProfile(sourceProfile, pendingAlign.chainId, masterLength);

      if (!result) {
        setAlignError(`No alignment mapping for chain ${pendingAlign.chainId}`);
      } else {
        if (pendingAlign.family) {
          const alignedId = `${pendingAlign.pdbId}_${pendingAlign.chainId}_on_${targetChainId}`;
          instance.styleAlignedChainAsGhost(targetChainId, alignedId, pendingAlign.family);
        }
        setAlignError(null);
      }

      setPendingAlign(null);
    };

    doAlign();
  }, [sourceProfile, profileError, pendingAlign, instance, targetChainId, masterLength, alignChainFromProfile, store]);

  const handleBrowseSelect = useCallback((pdbId: string, chainId: string, family?: string) => {
    setAlignError(null);
    // chainId is an auth_asym_id (case-sensitive, e.g. 9WDA uses 'a'/'b') — do NOT uppercase it.
    setPendingAlign({ pdbId: pdbId.toUpperCase(), chainId, family });
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const familyName = targetFamily?.startsWith('tubulin_') ? `${targetFamily.slice(8)}-tubulin` : targetFamily;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0" style={{ background: 'rgba(16, 42, 67, 0.22)' }} onClick={onClose} />

      <div className="hb-pop relative flex flex-col" style={{ width: 'min(900px, calc(100vw - 32px))', height: 'min(640px, 80vh)' }}>
        {/* Title line: what this is, onto what, how to pick the chain */}
        <div className="hb-view-head">
          <span className="hb-view-title">Align structure / sequence</span>
          <span className="hb-view-meta">
            onto {targetChainId}{familyName ? ` · ${familyName}` : ''}
          </span>
          <span className="flex-1" />
          <Segmented<Tab>
            options={[
              { value: 'browse', label: 'Browse', title: 'Pick a chain from the database' },
              { value: 'direct', label: 'PDB + chain', title: 'Name a structure and a chain' },
              { value: 'fasta', label: 'FASTA', title: 'Paste a sequence' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <button type="button" onClick={onClose} className="hb-icon-btn ml-1" title="Close">
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {tab === 'browse' && (
            <>
              {(pendingAlign || alignError) && (
                <div className="flex-shrink-0 px-3 py-1 border-b border-hb-line">
                  {pendingAlign && <div className="hb-note">aligning {pendingAlign.pdbId}:{pendingAlign.chainId}</div>}
                  {alignError && <div className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>{alignError}</div>}
                </div>
              )}
              <PolymerBrowser
                defaultFamily={targetFamily}
                alignedChainKeys={alignedChainKeys}
                onSelectChain={handleBrowseSelect}
              />
            </>
          )}
          {tab === 'direct' && (
            <AlignStructureForm
              targetChainId={targetChainId}
              instance={instance}
              targetFamily={targetFamily}
              masterLength={masterLength}
              onClose={onClose}
            />
          )}
          {tab === 'fasta' && (
            <RawFastaForm
              targetFamily={targetFamily}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
