'use client';

// One cell of the tiled 3D view: mounts a TileViewer for one aligned chain and hands it to the bus.

import { useEffect, useRef, useState } from 'react';
import type { Mat4 } from 'molstar/lib/mol-math/linear-algebra';
import { Busy } from '@/components/harbor/controls';
import { StageNumber } from '@/lib/stageViews';
import { getHexForFamily } from '../colors/palette';
import type { TileBus } from './TileBus';
import { TileViewer } from './TileViewer';

export function TileCell({ id, n, pdbId, chainId, family, rmsd, transform, bus }: {
  id: string;
  /** The structure's number on stage (see lib/stageViews). */
  n: number;
  pdbId: string;
  chainId: string;
  family?: string;
  rmsd?: number | null;
  transform: Mat4 | null;
  bus: TileBus | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [reason, setReason] = useState('');

  useEffect(() => {
    const el = ref.current;
    if (!el || !bus) return;
    let alive = true;
    setState('loading');
    setReason('');
    const tile = new TileViewer(el, { id, pdbId, chainId, family, transform }, bus.background);
    bus.add(tile);
    tile.ready.then(
      () => { if (alive) setState('ready'); },
      err => {
        if (!alive) return;
        setReason(err instanceof Error ? err.message : String(err));
        setState('failed');
      },
    );
    // No resize handling here: Mol* watches its canvas's parent itself and settles before it
    // reallocates (a debounce), which is what a grid of up to nine canvases wants.
    return () => {
      alive = false;
      bus.remove(id);
      tile.dispose();
    };
    // The chain behind an id does not change; the matrix is read once, when the tile is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bus, id]);

  return (
    <div className="relative min-w-0 min-h-0 bg-hb-page">
      <div ref={ref} className="absolute inset-0" onContextMenu={e => e.preventDefault()} />
      <TileCaption n={n} pdbId={pdbId} chainId={chainId} family={family}>
        {rmsd != null && <span className="hb-note">rmsd {rmsd.toFixed(2)}</span>}
        {state === 'loading' && <Busy label="loading" />}
        {state === 'ready' && !transform && (
          <span className="hb-note" title="No superposition onto the active chain was found, so this view keeps a camera of its own.">
            not superposed, own camera
          </span>
        )}
        {state === 'failed' && (
          <span className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>
            could not load{reason ? `: ${reason}` : ''}
          </span>
        )}
      </TileCaption>
    </div>
  );
}

export function TileCaption({ n, pdbId, chainId, family, children }: {
  n: number;
  pdbId: string;
  chainId: string;
  family?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="absolute top-1.5 left-2 z-10 flex items-center gap-[6px] pointer-events-none">
      <StageNumber n={n} />
      <span className="hb-pip" style={{ background: getHexForFamily(family) }} />
      <span className="hb-label" style={{ color: 'var(--hb-ink-1)' }}>{pdbId}:{chainId}</span>
      {children}
    </div>
  );
}
