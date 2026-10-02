/** Percent-encodes every byte of an ASCII string (`AB` becomes `%41%42`). */
export const encodeEveryByte = (text: string): string =>
  Array.from(Buffer.from(text, 'ascii'), (byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join('');

/** `text` with every byte percent-encoded, then re-encoded until it is `levels` levels deep (1 = encoded once). */
export const encodeLevels = (text: string, levels: number): string => {
  let out = encodeEveryByte(text);
  for (let level = 1; level < levels; level += 1) out = out.replace(/%/g, '%25');
  return out;
};

/** Replaces `{x}` in `template` with `inner` encoded `levels` deep. */
export const encodedPath = (template: string, inner: string, levels: number): string =>
  template.replace('{x}', encodeLevels(inner, levels));

const decodeRun = (run: string): string => {
  try {
    return decodeURIComponent(run);
  } catch {
    // An invalid UTF-8 sequence: decode the ASCII escapes one by one and keep the rest.
    return run.replace(/%([0-7][0-9A-Fa-f])/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
};

/** Decodes every valid escape in `text`, again and again, until nothing changes: what a reader could recover. */
export const decodeEverything = (text: string): string => {
  let current = text;
  for (;;) {
    const next = current.replace(/(?:%[0-9A-Fa-f]{2})+/g, decodeRun);
    if (next === current) return current;
    current = next;
  }
};
