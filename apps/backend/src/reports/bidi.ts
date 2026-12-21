import bidiFactory from 'bidi-js';

const bidi = bidiFactory();
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
export const hasArabic = (s: string) => ARABIC.test(s);

/**
 * PDFKit lays words out left-to-right; fontkit already shapes and reverses the
 * letters inside each Arabic word. So we only need to reorder WORDS into visual
 * order using the Unicode Bidi Algorithm levels (rule L2, applied per token).
 */
export function visualWordOrder(line: string, baseRtl: boolean): string {
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 2 && !baseRtl) return line;
  const text = words.join(' ');
  const { levels } = bidi.getEmbeddingLevels(text, baseRtl ? 'rtl' : 'ltr');
  let pos = 0;
  const tokens = words.map((w) => {
    let lvl = levels[pos];
    // Use the level of the first strong (non-neutral) character when available.
    for (let i = 0; i < w.length; i++) {
      const type = bidi.getBidiCharTypeName(w[i]);
      if (type === 'L' || type === 'R' || type === 'AL' || type === 'EN' || type === 'AN') { lvl = levels[pos + i]; break; }
    }
    pos += w.length + 1;
    return { w, lvl };
  });
  const max = Math.max(...tokens.map((t) => t.lvl));
  const minOdd = Math.min(...tokens.map((t) => t.lvl).filter((l) => l % 2 === 1), Infinity);
  for (let level = max; level >= (Number.isFinite(minOdd) ? minOdd : max + 1); level--) {
    let i = 0;
    while (i < tokens.length) {
      if (tokens[i].lvl >= level) {
        let j = i;
        while (j < tokens.length && tokens[j].lvl >= level) j++;
        const seg = tokens.slice(i, j).reverse();
        tokens.splice(i, j - i, ...seg);
        i = j;
      } else i++;
    }
  }
  return tokens.map((t) => t.w).join(' ');
}
