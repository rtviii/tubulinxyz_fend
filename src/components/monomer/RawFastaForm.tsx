import { useState } from 'react';
import { Row, SectionHead } from '@/components/harbor/controls';
import { useAlignSequenceMutation } from '@/store/tubxz_api';
import type { TubulinFamily } from '@/store/tubxz_api';
import { useAppDispatch } from '@/store/store';
import { addSequence, setPositionMapping } from '@/store/slices/sequence_registry';
import { parseFastaOrPlain } from '@/lib/fasta';

interface RawFastaFormProps {
  targetFamily?: string;
  onClose: () => void;
}

export function RawFastaForm({ targetFamily, onClose }: RawFastaFormProps) {
  const dispatch = useAppDispatch();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [alignSequence, { isLoading }] = useAlignSequenceMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!targetFamily) {
      setError('No target family — open a chain in the monomer view first');
      return;
    }

    const fallback = name.trim() || `custom_${Date.now()}`;
    const parsed = parseFastaOrPlain(text, fallback);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }

    try {
      const response = await alignSequence({
        family: targetFamily as TubulinFamily,
        alignmentRequest: {
          sequence: parsed.sequence,
          sequence_id: parsed.name,
        },
      }).unwrap();

      const id = `custom__${Date.now()}_${parsed.name.replace(/[^A-Za-z0-9_-]/g, '_')}`;
      dispatch(addSequence({
        id,
        name: parsed.name,
        sequence: response.aligned_sequence,
        originType: 'custom',
        family: targetFamily,
      }));

      if (Array.isArray(response.mapping) && response.mapping.length > 0) {
        const pm: Record<number, number> = {};
        response.mapping.forEach((authSeq, i) => {
          pm[i + 1] = authSeq;
        });
        dispatch(setPositionMapping({ sequenceId: id, mapping: pm }));
      }

      onClose();
    } catch (err: any) {
      const msg = err?.data?.detail || err?.error || err?.message || 'Alignment failed';
      setError(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="hb-sec px-3 py-2.5 min-h-0">
      <SectionHead title="A sequence of your own" meta={targetFamily ? `aligned to ${targetFamily.replace('tubulin_', '')}` : undefined} />
      <Row label="Name">
        <input
          type="text"
          placeholder="optional when the FASTA has a header"
          value={name}
          onChange={e => setName(e.target.value)}
          className="hb-field flex-1"
          disabled={isLoading}
        />
      </Row>
      <Row label="Sequence" top>
        <textarea
          placeholder={`Paste FASTA (>header\\nSEQUENCE) or plain residue letters`}
          value={text}
          onChange={e => setText(e.target.value)}
          rows={12}
          className="hb-field hb-field-num flex-1 resize-y"
          style={{ height: 'auto', padding: '4px 6px', lineHeight: 1.45 }}
          disabled={isLoading}
          spellCheck={false}
        />
      </Row>
      {isLoading && (
        <div className="hb-note">aligning against the {targetFamily?.replace('tubulin_', '') ?? 'family'} reference</div>
      )}
      {error && <div className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>{error}</div>}
      <div className="flex gap-1.5 mt-1">
        <button
          type="submit"
          disabled={isLoading || !text.trim() || !targetFamily}
          className="hb-btn hb-btn-accent"
        >
          Align and add
        </button>
        <button type="button" onClick={onClose} disabled={isLoading} className="hb-btn">
          Cancel
        </button>
      </div>
    </form>
  );
}
