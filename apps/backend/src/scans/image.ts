import { createRequire } from 'node:module';
import path from 'node:path';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';

const require = createRequire(import.meta.url);

/** Longest side, in pixels, that pages are scaled to before OCR (bigger = slower, not more accurate). */
const TARGET = 2200;
export const MAX_PDF_PAGES = 5;

/** Reads the EXIF orientation of a JPEG (phone photos are often stored sideways). 1 = upright. */
export function jpegOrientation(buf: Buffer): number {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
  let o = 2;
  while (o + 4 < buf.length) {
    if (buf[o] !== 0xff) return 1;
    const marker = buf[o + 1];
    const len = buf.readUInt16BE(o + 2);
    if (marker === 0xe1 && buf.toString('latin1', o + 4, o + 8) === 'Exif') {
      const tiff = o + 10;
      const le = buf.toString('latin1', tiff, tiff + 2) === 'II';
      const u16 = (p: number) => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
      const u32 = (p: number) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 > buf.length) return 1;
      const n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > buf.length) return 1;
        if (u16(e) === 0x0112) return u16(e + 8) || 1;
      }
      return 1;
    }
    if (marker === 0xda) return 1; // start of image data: no EXIF before it
    o += 2 + len;
  }
  return 1;
}

/** Draws `src` rotated by 0/90/180/270° (clockwise) into a new canvas, scaled so the longest side is ≈ TARGET px, in greyscale. */
export function rotateScale(src: Canvas | Awaited<ReturnType<typeof loadImage>>, degrees: 0 | 90 | 180 | 270, maxSide = TARGET): Canvas {
  const w = src.width;
  const h = src.height;
  const scale = Math.min(2.5, maxSide / Math.max(w, h));
  const sw = Math.round(w * scale);
  const sh = Math.round(h * scale);
  const swap = degrees === 90 || degrees === 270;
  const canvas = createCanvas(swap ? sh : sw, swap ? sw : sh);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.translate(canvas.width / 2, canvas.height / 2);
  g.rotate((degrees * Math.PI) / 180);
  g.drawImage(src as never, -sw / 2, -sh / 2, sw, sh);
  // Greyscale + mild contrast stretch helps Tesseract on phone photos.
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    d[i] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - min) * 255) / range;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.putImageData(img, 0, 0);
  return canvas;
}

const EXIF_ROTATION: Record<number, 0 | 90 | 180 | 270> = { 3: 180, 6: 90, 8: 270 };

/** Loads a JPEG/PNG upright (EXIF applied), greyscale and scaled for OCR. */
export async function loadUpright(buf: Buffer): Promise<Canvas> {
  const img = await loadImage(buf);
  return rotateScale(img, EXIF_ROTATION[jpegOrientation(buf)] ?? 0);
}

/** Bottom part of a page, where a passport's machine-readable zone sits, enlarged. */
export function bottomBand(page: Canvas, fraction = 0.38): Canvas {
  const h = Math.round(page.height * fraction);
  const out = createCanvas(page.width, h);
  out.getContext('2d').drawImage(page as never, 0, page.height - h, page.width, h, 0, 0, page.width, h);
  return out;
}

export interface PdfContent {
  /** Text layer per page ('' for scanned pages without one) */
  texts: string[];
  /** Rendered pages, only for pages without a usable text layer (or all pages when `renderAll`) */
  pages: { index: number; canvas: Canvas }[];
  pageCount: number;
}

/** Extracts the text layer of a PDF and renders the pages that need OCR (scanned pages). */
export async function readPdf(buf: Buffer, opts: { renderAll?: boolean } = {}): Promise<PdfContent> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep;
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    disableFontFace: true,
    useSystemFonts: false,
    standardFontDataUrl: fonts,
    verbosity: 0,
  });
  const pdf = await task.promise;
  const texts: string[] = [];
  const pages: PdfContent['pages'] = [];
  try {
    const n = Math.min(pdf.numPages, MAX_PDF_PAGES);
    for (let i = 1; i <= n; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('').trim();
      texts.push(text);
      if (opts.renderAll || text.replace(/\s/g, '').length < 40) {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(3, TARGET / Math.max(base.width, base.height)) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx as never, viewport, canvas: canvas as never }).promise;
        pages.push({ index: i - 1, canvas: rotateScale(canvas, 0) });
      }
      page.cleanup();
    }
    return { texts, pages, pageCount: pdf.numPages };
  } finally {
    await task.destroy();
  }
}
