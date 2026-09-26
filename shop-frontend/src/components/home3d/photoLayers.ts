import { KeyedPhoto, PhotoCuts, keyPhoto } from "./photoKey";

export interface PhotoLayers extends PhotoCuts {
  /** object URL of the photo with its backdrop removed */
  src: string;
}

type Job = { resolve: (photo: KeyedPhoto) => void; reject: (err: Error) => void };

const cache = new Map<string, Promise<PhotoLayers>>();
const jobs = new Map<number, Job>();
let nextId = 0;
let worker: Worker | null | undefined;

// Phones get a smaller cut-out: less to download and process, still sharp at the stage size
export const photoWidth = () => (window.innerWidth < 768 ? 800 : 1000);

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./photoKey.worker.ts", import.meta.url));
    worker.onmessage = (event) => {
      const job = jobs.get(event.data.id);
      if (!job) return;
      jobs.delete(event.data.id);
      if (event.data.ok) job.resolve(event.data.result);
      else job.reject(new Error(event.data.error));
    };
    worker.onerror = () => {
      // The worker script itself failed; hand everything to the main-thread fallback from now on
      worker = null;
      jobs.forEach((job) => job.reject(new Error("worker failed")));
      jobs.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function viaWorker(url: string, output: number): Promise<KeyedPhoto> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error("no worker"));
  return new Promise((resolve, reject) => {
    const id = nextId++;
    jobs.set(id, { resolve, reject });
    w.postMessage({ id, url, output });
  });
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh ${src}`));
    img.src = src;
  });

// Older browsers without OffscreenCanvas in workers; runs one photo at a time to limit jank
let mainThreadQueue: Promise<unknown> = Promise.resolve();
function viaMainThread(url: string, output: number): Promise<KeyedPhoto> {
  const run = async () => {
    const img = await loadImage(url);
    return keyPhoto(
      img,
      img.naturalWidth,
      img.naturalHeight,
      output,
      (w, h) => {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
      },
      (canvas) =>
        new Promise((resolve, reject) =>
          (canvas as HTMLCanvasElement).toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))), "image/webp", 0.92)
        )
    );
  };
  const job = mainThreadQueue.then(run, run);
  mainThreadQueue = job.catch(() => undefined);
  return job;
}

export function getPhotoLayers(url: string): Promise<PhotoLayers> {
  let job = cache.get(url);
  if (!job) {
    const output = photoWidth();
    job = viaWorker(url, output)
      .catch(() => viaMainThread(url, output))
      .then(({ blob, ...cuts }) => ({ ...cuts, src: URL.createObjectURL(blob) }));
    // A failed photo may succeed later (flaky network), so don't cache the failure
    job.catch(() => cache.delete(url));
    cache.set(url, job);
  }
  return job;
}

export function preloadPhotoLayers(urls: string[]) {
  urls.forEach((url) => getPhotoLayers(url).catch(() => undefined));
}
