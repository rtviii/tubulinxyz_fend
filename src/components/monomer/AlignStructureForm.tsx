import { useState, useEffect } from 'react';
import { Busy, Row, SectionHead } from '@/components/harbor/controls';
import { useChainAlignment } from '@/hooks/useChainAlignment';
import { useGetStructureProfileQuery } from '@/store/tubxz_api';
import { useAppStore } from '@/store/store';
import { selectIsChainAligned } from '@/store/slices/sequence_registry';
import type { MolstarInstance } from '@/components/molstar/services/MolstarInstance';

interface AlignStructureFormProps {
  targetChainId: string;
  instance: MolstarInstance | null;
  targetFamily?: string;
  masterLength: number;
  onClose: () => void;
}

export function AlignStructureForm({
  targetChainId,
  instance,
  targetFamily,
  masterLength,
  onClose,
}: AlignStructureFormProps) {
  const [sourcePdbId, setSourcePdbId] = useState('');
  const [sourceChainId, setSourceChainId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // We only fetch the source profile after the user submits, so track
  // a "committed" PDB ID separately from the text input.
  const [committedPdbId, setCommittedPdbId] = useState<string | null>(null);

  const { alignChainFromProfile } = useChainAlignment();
  const store = useAppStore();

  const {
    data: sourceProfile,
    isLoading: profileLoading,
    error: profileError,
  } = useGetStructureProfileQuery(
    { rcsbId: committedPdbId! },
    { skip: !committedPdbId }
  );

  // Once the profile arrives (or errors), drive the alignment to completion.
  useEffect(() => {
    if (!committedPdbId || !loading) return;

    if (profileError) {
      setError(
        'Could not fetch profile for ' + committedPdbId +
        '. Make sure it has been ingested.'
      );
      setLoading(false);
      setCommittedPdbId(null);
      return;
    }

    if (!sourceProfile) return;

    // auth_asym_id is case-sensitive (e.g. 9WDA's chains are 'a'/'b') — use exactly as entered.
    const chainId = sourceChainId.trim();
    const result = alignChainFromProfile(sourceProfile, chainId, masterLength);

    if (!result) {
      setError(
        `No alignment mapping found for chain ${chainId} in ${committedPdbId}. ` +
        `The chain may not be a classified tubulin.`
      );
    } else if (instance && targetChainId) {
      // Find the family from the source profile and restyle the aligned chain
      const poly = sourceProfile.polypeptides?.find(p => p.auth_asym_id === chainId);
      const entity = poly ? sourceProfile.entities?.[poly.entity_id] : null;
      const family = entity && 'family' in entity ? (entity as any).family : undefined;

      if (family) {
        const alignedId = `${committedPdbId}_${chainId}_on_${targetChainId}`;
        instance.styleAlignedChainAsGhost(targetChainId, alignedId, family);
      }
    }

    setLoading(false);
    setCommittedPdbId(null);
    if (result) onClose();
  }, [
    sourceProfile, profileError, committedPdbId, loading,
    sourceChainId, masterLength, alignChainFromProfile, onClose,
    instance, targetChainId,
  ]);;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pdbId = sourcePdbId.trim().toUpperCase();   // RCSB ids are case-insensitive / canonical-upper
    const chainId = sourceChainId.trim();             // auth_asym_id is case-sensitive — preserve exact case
    if (!instance || !pdbId || !chainId) return;

    // Block duplicates: is this chain already aligned into the viewer?
    if (selectIsChainAligned(store.getState(), pdbId, chainId)) {
      alert(`${pdbId}:${chainId} is already loaded in the view.`);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Step 1: 3D superposition (this already works)
      const ok = await instance.loadAlignedStructure(targetChainId, pdbId, chainId);
      if (!ok) {
        setError('Failed to load or align structure in 3D');
        setLoading(false);
        return;
      }

      // Step 2: Kick off profile fetch for MSA registration.
      // The useEffect above handles the rest once data arrives.
      setCommittedPdbId(pdbId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error during alignment');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="hb-sec px-3 py-2.5" style={{ maxWidth: 420 }}>
      <SectionHead title="A structure and one of its chains" />
      <Row label="PDB ID">
        <input
          type="text"
          placeholder="1JFF"
          value={sourcePdbId}
          onChange={e => setSourcePdbId(e.target.value)}
          className="hb-field hb-field-num"
          style={{ width: 96 }}
          disabled={loading}
          autoFocus
        />
      </Row>
      <Row label="Chain">
        <input
          type="text"
          placeholder="B"
          value={sourceChainId}
          onChange={e => setSourceChainId(e.target.value)}
          className="hb-field hb-field-num"
          style={{ width: 48 }}
          disabled={loading}
        />
        <span className="hb-unit">auth_asym_id, case as in the entry</span>
      </Row>
      {loading && <div><Busy label="superposing and aligning" /></div>}
      {error && <div className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>{error}</div>}
      <div className="flex gap-1.5 mt-1">
        <button
          type="submit"
          disabled={loading || !sourcePdbId.trim() || !sourceChainId.trim()}
          className="hb-btn hb-btn-accent"
        >
          Align
        </button>
        <button type="button" onClick={onClose} disabled={loading} className="hb-btn">
          Cancel
        </button>
      </div>
    </form>
  );
}
