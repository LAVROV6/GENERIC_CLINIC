import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type { Canvas } from '@napi-rs/canvas';
import { config } from '../config';

const require = createRequire(import.meta.url);

/**
 * Local OCR with Tesseract (WebAssembly). Language models ship as npm packages, so nothing is
 * downloaded at run time and no image ever leaves the server.
 */
let modelDir: Promise<string> | null = null;
/** Gathers the installed language models (one npm package each) into a single folder for Tesseract. */
function langDir(): Promise<string> {
  modelDir ??= (async () => {
    const dir = path.join(os.tmpdir(), 'ivf-tessdata');
    await fs.mkdir(dir, { recursive: true });
    for (const code of ['eng', 'fra', 'tur', 'ara']) {
      try {
        // node_modules/@tesseract.js-data/<code>/4.0.0_best_int/<code>.traineddata.gz (fast integer LSTM model)
        const src = path.join(path.dirname(require.resolve(`@tesseract.js-data/${code}/package.json`)), '4.0.0_best_int', `${code}.traineddata.gz`);
        const dest = path.join(dir, `${code}.traineddata.gz`);
        const [a, b] = await Promise.all([fs.stat(src), fs.stat(dest).catch(() => null)]);
        if (!b || a.size !== b.size) await fs.copyFile(src, dest);
      } catch { /* language not installed */ }
    }
    return dir;
  })();
  return modelDir;
}

const IDLE_MS = 5 * 60_000;
type Kind = 'text' | 'mrz';
const workers: Partial<Record<Kind, { worker: Promise<Worker>; timer?: NodeJS.Timeout }>> = {};

async function makeWorker(kind: Kind): Promise<Worker> {
  const langs = kind === 'mrz' ? ['eng'] : config.SCAN_OCR_LANGS.split('+').filter(Boolean);
  // One worker per language set.
  const worker = await createWorker(langs, OEM.LSTM_ONLY, { langPath: await langDir(), cacheMethod: 'none', gzip: true });
  if (kind === 'mrz') {
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '0',
      user_defined_dpi: '300',
    });
  } else {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1', user_defined_dpi: '300' });
  }
  return worker;
}

function getWorker(kind: Kind): Promise<Worker> {
  let w = workers[kind];
  if (!w) {
    w = { worker: makeWorker(kind) };
    workers[kind] = w;
    w.worker.catch(() => { delete workers[kind]; });
  }
  if (w.timer) clearTimeout(w.timer);
  w.timer = setTimeout(() => void shutdownOcr(kind), IDLE_MS);
  w.timer.unref();
  return w.worker;
}

export async function shutdownOcr(kind?: Kind) {
  for (const k of kind ? [kind] : (Object.keys(workers) as Kind[])) {
    const w = workers[k];
    delete workers[k];
    if (w) await (await w.worker.catch(() => null))?.terminate().catch(() => {});
  }
}

// OCR is CPU-heavy: run one job at a time so the API stays responsive.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export interface OcrText {
  text: string;
  /** Mean word confidence, 0–100 */
  confidence: number;
}

export function ocrText(img: Canvas): Promise<OcrText> {
  return enqueue(async () => {
    const r = await (await getWorker('text')).recognize(img.toBuffer('image/png'));
    return { text: r.data.text, confidence: r.data.confidence };
  });
}

/** OCR tuned for the machine-readable zone (OCR-B capitals, digits and '<' only). */
export function ocrMrz(img: Canvas): Promise<OcrText> {
  return enqueue(async () => {
    const r = await (await getWorker('mrz')).recognize(img.toBuffer('image/png'));
    return { text: r.data.text, confidence: r.data.confidence };
  });
}
