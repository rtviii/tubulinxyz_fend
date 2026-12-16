// The colour ramp of a consensus site: a pale tint of the ligand's colour where a position is
// rarely contacted, the full colour where every entry contacts it. Hex in, hex out, so the
// 3D paint, the panel legend and (later) the alignment row all draw the same ramp.

const TINT_AT_ZERO = 0.78;

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** frequency is in [0, 1]. */
export function consensusRampHex(baseHex: string, frequency: number): string {
  const t = Math.max(0, Math.min(1, frequency));
  const mix = TINT_AT_ZERO * (1 - t);
  const out = channels(baseHex).map(c => Math.round(c + (255 - c) * mix));
  return '#' + out.map(c => c.toString(16).padStart(2, '0')).join('');
}

export function consensusRampCss(baseHex: string): string {
  return `linear-gradient(to right, ${consensusRampHex(baseHex, 0)}, ${consensusRampHex(baseHex, 1)})`;
}
