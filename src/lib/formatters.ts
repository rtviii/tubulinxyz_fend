export function formatFamilyShort(family: string): string {
  const tubulinMatch = family.match(/^tubulin_(\w+)$/);
  if (tubulinMatch) {
    const t = tubulinMatch[1];
    // Families are always written with their Greek letter, never spelled out or as A / B.
    const greek = ({ alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η' } as Record<string, string>)[t];
    return greek ? `${greek}-tubulin` : t.charAt(0).toUpperCase() + t.slice(1);
  }
  const mapMatch = family.match(/^map_(\w+)/);
  if (mapMatch) return mapMatch[1].toUpperCase();
  return family;
}