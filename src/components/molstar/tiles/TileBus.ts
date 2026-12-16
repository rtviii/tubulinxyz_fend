// Keeps the tiled 3D view in step: the main viewer (the active chain, with everything the page
// can do to it) and one TileViewer per aligned chain.
//
//   camera     whichever viewer's camera moved last is copied to the others (the main viewer at
//              once, the tiles at most thirty times a second)
//   highlight  the residue under the pointer, or under the sequence view's pointer, is highlighted
//              in every viewer at the same alignment column
//   selection  likewise
//   look       annotation paint, the in-range mask and the residue sets drawn on an aligned chain
//              (the assistant's StyleResidues) go to its tile
//
// The bus exists only while the tiled view is on. The main viewer holds it (MolstarInstance.tileBus)
// and calls into it from the methods the page already uses for aligned chains, so the page's own
// hover, selection and colour code does not need to know that tiles exist.

import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { MolstarInstance } from '../services/MolstarInstance';
import type { TileMask, TilePaint, TileSet, TileViewer } from './TileViewer';

/** Alignment column (1-based master index) to the chain's own residue number. */
export type ColumnMap = Record<number, number>;
type Origin = 'main' | string; // 'main', or an aligned structure's id

/** What the page wants to hear from a tile: the sequence view follows the pointer and the click. */
export interface TileBusHooks {
  /** `tileId` is the aligned structure's id, `column` the 1-based alignment column. */
  onHover: (tileId: string, column: number, authSeqId: number) => void;
  onHoverEnd: () => void;
  onClick: (tileId: string, column: number, authSeqId: number, additive: boolean) => void;
}

// radiusMax travels too: a tile does not let Mol* manage its camera, and the trackball takes its
// zoom limits from it, so without it a tile and the main viewer would stop zooming at different
// distances and tug at each other.
interface View { position: Vec3; target: Vec3; up: Vec3; radius: number; radiusMax: number; mode: Camera.Mode; fov: number }

const viewOf = (s: Camera.Snapshot): View => ({
  position: Vec3.clone(s.position), target: Vec3.clone(s.target), up: Vec3.clone(s.up),
  radius: s.radius, radiusMax: s.radiusMax, mode: s.mode, fov: s.fov,
});
// Position, target and up say whether a camera moved. Radius and clipping are left out of the
// test on purpose: each viewer adjusts those to its own scene, and treating that as a move would
// have two viewers correcting each other for ever.
const near = (a: Vec3, b: Vec3) => Vec3.distance(a, b) < 1e-3;
const sameView = (s: Camera.Snapshot, v: View) => near(s.position, v.position) && near(s.target, v.target) && near(s.up, v.up);

const invert = (map: ColumnMap | undefined): Record<number, number> => {
  const out: Record<number, number> = {};
  if (map) for (const [column, auth] of Object.entries(map)) out[auth] = Number(column);
  return out;
};

// A tile that has just been drawn may still be finishing Mol*'s own camera reset. For this long
// after it joins, a difference between its camera and the shared one is corrected, not adopted.
const SETTLE_MS = 700;

// Placing a tile's camera makes that plugin redraw its whole scene, outline pass included. While
// one viewer is being turned the tiles follow at this interval, always with the newest view and
// with one trailing call, instead of on every frame of the viewer under the pointer (as hetstar's
// replicas do). The main viewer follows a tile at once.
const FOLLOW_INTERVAL_MS = 32;

export class TileBus {
  private tiles = new Map<string, TileViewer>();
  private settleUntil = new Map<string, number>();
  private unsubscribe = new Map<Origin, Array<() => void>>();
  private shared: View | null = null;
  // The view each viewer was last given, or last moved to by its user. A viewer has MOVED when
  // its camera differs from this, not when it differs from the shared view: between two follow
  // calls a tile is legitimately behind, and a frame it draws then (a repaint, a highlight)
  // must not be taken for the user turning it.
  private given = new Map<Origin, View>();
  private followTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFollow = -Infinity;

  private primaryChainId = '';
  private columns = new Map<Origin, { map: ColumnMap; reverse: Record<number, number> }>();

  private paint = new Map<string, TilePaint[]>();
  private masks = new Map<string, TileMask | null>();

  /** `background` is the canvas ground of every tile, 0xRRGGBB. */
  constructor(private main: MolstarInstance, private hooks: TileBusHooks, public background: number) {
    const canvas = main.viewer.ctx?.canvas3d;
    const subs: Array<() => void> = [];
    if (canvas) {
      const sub = canvas.didDraw.subscribe(() => this.cameraMoved('main'));
      subs.push(() => sub.unsubscribe());
    }
    // The pointer over the main viewer: Mol* highlights the residue there itself; the tiles follow.
    subs.push(main.viewer.subscribeToHover(info => {
      if (info && info.chainId === this.primaryChainId) this.highlightFrom('main', info.authSeqId, false);
      else this.clearHighlights('main');
    }));
    this.unsubscribe.set('main', subs);
  }

  // ── Who is where in the alignment ────────────────────────────────────────

  setColumns(primaryChainId: string, primary: ColumnMap | undefined, tiles: Record<string, ColumnMap | undefined>): void {
    this.primaryChainId = primaryChainId;
    this.columns.clear();
    this.columns.set('main', { map: primary ?? {}, reverse: invert(primary) });
    for (const [id, map] of Object.entries(tiles)) this.columns.set(id, { map: map ?? {}, reverse: invert(map) });
  }

  private residueAt(who: Origin, column: number | undefined): number | null {
    if (column === undefined) return null;
    return this.columns.get(who)?.map[column] ?? null;
  }

  // ── Tiles come and go ────────────────────────────────────────────────────

  add(tile: TileViewer): void {
    const id = tile.chain.id;
    this.tiles.set(id, tile);
    tile.ready.then(() => {
      if (this.tiles.get(id) !== tile) return; // removed while it was loading
      const canvas = tile.viewer.ctx?.canvas3d;
      const subs: Array<() => void> = [];
      // A tile without a superposition keeps a camera of its own (see TileViewer.superposed).
      if (canvas && tile.superposed) {
        const view = this.shared ?? this.mainView();
        if (view) { tile.setCamera(view); this.given.set(id, view); }
        this.settleUntil.set(id, Date.now() + SETTLE_MS);
        const sub = canvas.didDraw.subscribe(() => this.cameraMoved(id));
        subs.push(() => sub.unsubscribe());
      }
      subs.push(tile.viewer.subscribeToHover(info => {
        if (info) {
          this.highlightFrom(id, info.authSeqId, false);
          const column = this.columns.get(id)?.reverse[info.authSeqId];
          if (column !== undefined) this.hooks.onHover(id, column, info.authSeqId);
        } else {
          this.clearHighlights(id);
          this.hooks.onHoverEnd();
        }
      }));
      subs.push(tile.viewer.subscribeToClick(info => {
        const column = info ? this.columns.get(id)?.reverse[info.authSeqId] : undefined;
        if (info && column !== undefined) this.hooks.onClick(id, column, info.authSeqId, info.shift);
      }));
      this.unsubscribe.set(id, subs);

      tile.setBackground(this.background);
      const look = this.main.getAlignedLook(id);
      tile.setPaint(this.paint.get(id) ?? look.paint);
      tile.setMask(this.masks.has(id) ? this.masks.get(id)! : look.mask);
      if (look.sets.length > 0) tile.setSets(look.sets);
    }).catch(err => console.warn(`[tiles] ${id} did not load:`, err));
  }

  remove(id: string): void {
    this.unsubscribe.get(id)?.forEach(off => off());
    this.unsubscribe.delete(id);
    this.tiles.delete(id);
    this.settleUntil.delete(id);
    this.given.delete(id);
    this.paint.delete(id);
    this.masks.delete(id);
  }

  dispose(): void {
    for (const subs of Array.from(this.unsubscribe.values())) subs.forEach(off => off());
    this.unsubscribe.clear();
    this.tiles.clear();
    if (this.followTimer !== null) clearTimeout(this.followTimer);
    this.followTimer = null;
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  private mainView(): View | null {
    const snapshot = this.main.viewer.ctx?.canvas3d?.camera.getSnapshot();
    return snapshot ? viewOf(snapshot) : null;
  }

  private setMainCamera(view: View): void {
    const canvas = this.main.viewer.ctx?.canvas3d;
    if (!canvas) return;
    canvas.camera.setState(view, 0);
    canvas.requestDraw();
  }

  /** A viewer drew a frame. If its camera is not where it was last put, its user moved it: the
   *  others follow. */
  private cameraMoved(who: Origin): void {
    const snapshot = who === 'main'
      ? this.main.viewer.ctx?.canvas3d?.camera.getSnapshot()
      : this.tiles.get(who)?.camera();
    if (!snapshot) return;
    const last = this.given.get(who);
    if (!last) {
      const view = viewOf(snapshot);
      this.given.set(who, view);
      this.shared ??= view;
      return;
    }
    if (sameView(snapshot, last)) return;

    if (who !== 'main' && this.shared && Date.now() < (this.settleUntil.get(who) ?? 0)) {
      this.tiles.get(who)?.setCamera(this.shared);
      this.given.set(who, this.shared);
      return;
    }
    const view = viewOf(snapshot);
    this.shared = view;
    this.given.set(who, view);
    if (who !== 'main') {
      this.setMainCamera(view);
      this.given.set('main', view);
    }
    this.scheduleFollow();
  }

  private scheduleFollow(): void {
    if (this.followTimer !== null) return;
    const wait = FOLLOW_INTERVAL_MS - (performance.now() - this.lastFollow);
    if (wait <= 0) this.follow();
    else this.followTimer = setTimeout(() => this.follow(), wait);
  }

  /** Bring every tile that is behind to the shared view. */
  private follow(): void {
    this.followTimer = null;
    this.lastFollow = performance.now();
    const view = this.shared;
    if (!view) return;
    for (const [id, tile] of Array.from(this.tiles.entries())) {
      if (!tile.superposed || !this.unsubscribe.has(id) || this.given.get(id) === view) continue;
      tile.setCamera(view);
      this.given.set(id, view);
    }
  }

  // ── Highlight and selection, by alignment column ─────────────────────────

  /** `authSeqId` is a residue of `origin`. With `includeOrigin` the origin is highlighted too
   *  (a highlight asked for from the sequence view); without it the origin is the viewer under
   *  the pointer, which Mol* has highlighted already. */
  highlightFrom(origin: Origin, authSeqId: number, includeOrigin: boolean): void {
    const column = this.columns.get(origin)?.reverse[authSeqId];
    if (origin !== 'main') {
      const auth = this.residueAt('main', column);
      if (auth != null) this.main.highlightPrimaryOnly(this.primaryChainId, auth);
      else this.main.viewer.highlightLoci(null);
    }
    for (const [id, tile] of Array.from(this.tiles.entries())) {
      if (id === origin) { if (includeOrigin) tile.highlight(authSeqId); continue; }
      tile.highlight(this.residueAt(id, column));
    }
  }

  clearHighlights(except?: Origin): void {
    if (except !== 'main') this.main.viewer.highlightLoci(null);
    for (const [id, tile] of Array.from(this.tiles.entries())) if (id !== except) tile.highlight(null);
  }

  /** Add the residues at the same columns to the selection of every viewer. To replace it, the
   *  caller clears the main viewer's selection first (which clears the tiles' too, see
   *  clearSelections). */
  selectFrom(origin: Origin, authSeqIds: number[]): void {
    const reverse = this.columns.get(origin)?.reverse;
    const columns = authSeqIds.map(id => reverse?.[id]);
    const at = (who: Origin) => columns.map(c => this.residueAt(who, c)).filter((id): id is number => id != null);
    if (origin !== 'main') this.main.selectPrimaryOnly(this.primaryChainId, at('main'));
    for (const [id, tile] of Array.from(this.tiles.entries())) {
      tile.addToSelection(id === origin ? authSeqIds : at(id));
    }
  }

  clearSelections(): void {
    for (const tile of Array.from(this.tiles.values())) tile.clearSelection();
  }

  // ── Look ─────────────────────────────────────────────────────────────────

  setPaint(id: string, paint: TilePaint[]): void {
    this.paint.set(id, paint);
    if (this.unsubscribe.has(id)) this.tiles.get(id)?.setPaint(paint);
  }

  setMask(id: string, mask: TileMask | null): void {
    this.masks.set(id, mask);
    if (this.unsubscribe.has(id)) this.tiles.get(id)?.setMask(mask);
  }

  /** The residue sets of an aligned chain changed. The main viewer keeps the list
   *  (getAlignedLook), so a tile that is still loading picks it up when it joins. */
  setSets(id: string, sets: TileSet[]): void {
    if (this.unsubscribe.has(id)) this.tiles.get(id)?.setSets(sets);
  }

  setBackground(rgb: number): void {
    this.background = rgb;
    for (const [id, tile] of Array.from(this.tiles.entries())) if (this.unsubscribe.has(id)) tile.setBackground(rgb);
  }
}
