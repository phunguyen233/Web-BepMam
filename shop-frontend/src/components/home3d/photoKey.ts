// Removes the flat studio background from a product photo and finds where the photo can be split into depth layers.
// Pure pixel code shared by the web worker and the main-thread fallback.

export interface PhotoCuts {
  /** x (0..1) of the empty column between the bottle and the ingredients */
  seam: number;
  /** y (0..1) of the empty row between the title and the bottle cap */
  bottleTop: number;
  /** ingredient rows right of the seam that are separated by empty space, [top, bottom] in 0..1 */
  bands: [number, number][];
  /** false when the photo doesn't follow the bottle-left / ingredients-right template */
  layered: boolean;
}

export interface KeyedPhoto extends PhotoCuts {
  blob: Blob;
}

export type MakeCanvas = (width: number, height: number) => { canvas: CanvasImageSource; ctx: CanvasRenderingContext2D };
export type EncodeCanvas = (canvas: CanvasImageSource) => Promise<Blob>;

const ANALYSIS_SIZE = 512;
// How much darker than the backdrop (0..1) a pixel may be and still be flood-filled as background
const BG_TOLERANCE = 0.085;
// Minimum darkness for a pixel to count as content when looking for empty rows and columns
const INK = 0.06;
// Tints below this are backdrop noise and become fully transparent
const HAZE = 0.03;

interface Analysis {
  w: number;
  h: number;
  bg: [number, number, number];
  outside: Uint8Array;
  cuts: PhotoCuts;
}

function borderMedian(data: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const frame = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const channels: number[][] = [[], [], []];
  for (let y = 0; y < h; y++) {
    const edgeRow = y < frame || y >= h - frame;
    for (let x = 0; x < w; x++) {
      if (!edgeRow && x >= frame && x < w - frame) continue;
      const i = (y * w + x) * 4;
      channels[0].push(data[i]);
      channels[1].push(data[i + 1]);
      channels[2].push(data[i + 2]);
    }
  }
  const median = (c: number[]) => {
    c.sort((a, b) => a - b);
    return Math.max(1, c[c.length >> 1]);
  };
  return [median(channels[0]), median(channels[1]), median(channels[2])];
}

// The product photos share one template: title across the top, bottle on the left, ingredients stacked on the right
function findCuts(ink: Uint8Array, w: number, h: number): PhotoCuts {
  const rowInk = (y: number, x0: number, x1: number) => {
    let s = 0;
    for (let x = x0; x < x1; x++) s += ink[y * w + x];
    return s;
  };
  const colInk = (x: number, y0: number, y1: number) => {
    let s = 0;
    for (let y = y0; y < y1; y++) s += ink[y * w + x];
    return s;
  };
  // Centre of the empty run closest to `to`, scanning upwards
  const lowestGap = (from: number, to: number, count: (i: number) => number, tol: number) => {
    let i = to;
    while (i >= from && count(i) > tol) i--;
    if (i < from) return -1;
    const end = i;
    while (i >= from && count(i) <= tol) i--;
    return Math.round((i + 1 + end) / 2);
  };
  // Centre of the widest empty run in [from, to)
  const widestGap = (from: number, to: number, count: (i: number) => number, tol: number) => {
    let best = -1;
    let bestLength = 0;
    let start = -1;
    for (let i = from; i <= to; i++) {
      const empty = i < to && count(i) <= tol;
      if (empty && start < 0) start = i;
      if (!empty && start >= 0) {
        if (i - start > bestLength) {
          bestLength = i - start;
          best = Math.round((start + i - 1) / 2);
        }
        start = -1;
      }
    }
    return best;
  };

  const none: PhotoCuts = { seam: 0, bottleTop: 0, bands: [], layered: false };
  const rowTol = Math.max(1, Math.round(w * 0.003));
  const searchTop = Math.round(h * 0.06);
  const searchBottom = Math.round(h * 0.32);

  // Lowest empty row above the bottle cap: below the subtitle, above the bottle
  let bottleTop = lowestGap(searchTop, searchBottom, (y) => rowInk(y, 0, Math.round(w * 0.45)), rowTol);
  if (bottleTop < 0) return none;
  const seam = widestGap(Math.round(w * 0.36), Math.round(w * 0.62), (x) => colInk(x, bottleTop, h), Math.max(1, Math.round(h * 0.004)));
  if (seam < 0) return none;
  const refined = lowestGap(searchTop, searchBottom, (y) => rowInk(y, 0, seam), rowTol);
  if (refined > 0) bottleTop = refined;

  // Right of the seam, split wherever a fully empty row separates two ingredients
  const tol = Math.max(1, Math.round((w - seam) * 0.006));
  const cuts: number[] = [];
  let start = -1;
  for (let y = searchTop; y <= h; y++) {
    const empty = y < h && rowInk(y, seam, w) <= tol;
    if (empty && start < 0) start = y;
    if (!empty && start >= 0) {
      cuts.push(Math.round((start + y - 1) / 2));
      start = -1;
    }
  }
  // Gaps inside the title (between the name and the subtitle) must not start a band, or the subtitle would tear at the seam
  const first = cuts.findIndex((c) => c >= bottleTop - h * 0.03);
  const bands: [number, number][] = [];
  if (first >= 0) {
    for (let i = first + 1; i < cuts.length; i++) bands.push([cuts[i - 1], cuts[i]]);
  }
  const minHeight = h * 0.05;
  for (let i = 0; i < bands.length; ) {
    if (bands.length > 1 && bands[i][1] - bands[i][0] < minHeight) {
      if (i < bands.length - 1) bands[i + 1][0] = bands[i][0];
      else bands[i - 1][1] = bands[i][1];
      bands.splice(i, 1);
    } else {
      i++;
    }
  }
  while (bands.length > 6) {
    let k = 0;
    let smallest = Infinity;
    for (let i = 0; i < bands.length - 1; i++) {
      const size = bands[i + 1][1] - bands[i][0];
      if (size < smallest) {
        smallest = size;
        k = i;
      }
    }
    bands[k][1] = bands[k + 1][1];
    bands.splice(k + 1, 1);
  }
  if (bands.length) bands[bands.length - 1][1] = h;

  return {
    seam: seam / w,
    bottleTop: bottleTop / h,
    bands: bands.map(([t, b]) => [t / h, b / h] as [number, number]),
    layered: true,
  };
}

function analyze(source: CanvasImageSource, srcW: number, srcH: number, makeCanvas: MakeCanvas): Analysis {
  const w = ANALYSIS_SIZE;
  const h = Math.max(1, Math.round((ANALYSIS_SIZE * srcH) / srcW));
  const { ctx } = makeCanvas(w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const bg = borderMedian(data, w, h);
  const n = w * h;

  const deficit = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    deficit[p] = Math.max(0, 1 - data[i] / bg[0], 1 - data[i + 1] / bg[1], 1 - data[i + 2] / bg[2]);
  }

  // Background = near-backdrop pixels connected to the border. Anything enclosed by an outline
  // (white coconut flesh, the bottle label, pale milk) stays solid even though it is as light as the backdrop.
  const outside = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const visit = (p: number) => {
    if (!outside[p] && deficit[p] < BG_TOLERANCE) {
      outside[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit(n - w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < n - w) visit(p + w);
  }

  const ink = new Uint8Array(n);
  for (let p = 0; p < n; p++) ink[p] = !outside[p] && deficit[p] >= INK ? 1 : 0;

  return { w, h, bg, outside, cuts: findCuts(ink, w, h) };
}

export async function keyPhoto(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  output: number,
  makeCanvas: MakeCanvas,
  encode: EncodeCanvas
): Promise<KeyedPhoto> {
  const a = analyze(source, srcW, srcH, makeCanvas);
  const W = Math.min(output, srcW);
  const H = Math.max(1, Math.round((W * srcH) / srcW));

  const mask = makeCanvas(a.w, a.h);
  const maskData = mask.ctx.createImageData(a.w, a.h);
  for (let p = 0; p < a.w * a.h; p++) maskData.data[p * 4 + 3] = a.outside[p] ? 0 : 255;
  mask.ctx.putImageData(maskData, 0, 0);

  const { canvas, ctx } = makeCanvas(W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Upscaling the low-res mask gives it soft edges for free
  ctx.drawImage(mask.canvas, 0, 0, W, H);
  const solid = ctx.getImageData(0, 0, W, H).data;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(source, 0, 0, W, H);
  const image = ctx.getImageData(0, 0, W, H);
  const px = image.data;
  const [bgR, bgG, bgB] = a.bg;
  for (let i = 0; i < px.length; i += 4) {
    // White-balance so the backdrop becomes pure white, then "colour to alpha" against white:
    // composited over a white page the result matches the photo pixel for pixel, whatever alpha ends up being.
    const r = Math.min(255, (px[i] * 255) / bgR);
    const g = Math.min(255, (px[i + 1] * 255) / bgG);
    const b = Math.min(255, (px[i + 2] * 255) / bgB);
    let alpha = Math.max(255 - r, 255 - g, 255 - b) / 255;
    if (alpha < HAZE) alpha = 0;
    const s = solid[i + 3] / 255;
    if (s > alpha) alpha = s;
    if (alpha <= 0) {
      px[i + 3] = 0;
      continue;
    }
    px[i] = 255 - (255 - r) / alpha;
    px[i + 1] = 255 - (255 - g) / alpha;
    px[i + 2] = 255 - (255 - b) / alpha;
    px[i + 3] = alpha * 255;
  }
  ctx.putImageData(image, 0, 0);
  return { ...a.cuts, blob: await encode(canvas) };
}
