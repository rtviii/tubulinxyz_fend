// Where an entry's coordinates come from.
//
// models.rcsb.org (BinaryCIF) is not behind a CDN and sends no cache headers: an ordinary entry
// took 1 to 10 s from it, every visit. files.rcsb.org serves the same entry as gzipped text CIF
// from CloudFront in about 0.1 s and the browser may keep it for an hour. Text costs some 40 ms
// more to parse on a median entry, which is nothing next to the download.
//
// The exception is the very large assemblies (doublets, axonemes: up to 500 MB of text), which
// would not fit in a string. Those stay on BinaryCIF. A HEAD request tells the two apart.

/** Gzipped size above which the text CIF is too big to be worth it (about 60 MB of text). */
const TEXT_CIF_MAX_GZ_BYTES = 15_000_000;

export interface RcsbModelSource {
  url: string;
  isBinary: boolean;
}

export async function rcsbModelSource(pdbId: string): Promise<RcsbModelSource> {
  const id = pdbId.toUpperCase();
  const textUrl = `https://files.rcsb.org/download/${id}.cif`;
  try {
    const head = await fetch(textUrl, { method: 'HEAD' });
    const size = Number(head.headers.get('content-length'));
    if (head.ok && size > 0 && size < TEXT_CIF_MAX_GZ_BYTES) return { url: textUrl, isBinary: false };
  } catch {
    // The CDN is unreachable: fall through to the model server.
  }
  return { url: `https://models.rcsb.org/${id}.bcif`, isBinary: true };
}
