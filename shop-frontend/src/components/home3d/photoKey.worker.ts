/* eslint-disable no-restricted-globals */
import { keyPhoto } from "./photoKey";

// Cutting out a photo takes a few hundred ms on phones, so it runs here instead of on the UI thread
const scope = self as any;

scope.onmessage = async (event: MessageEvent<{ id: number; url: string; output: number }>) => {
  const { id, url, output } = event.data;
  try {
    const Offscreen = (globalThis as any).OffscreenCanvas;
    if (!Offscreen) throw new Error("OffscreenCanvas unsupported");
    const response = await fetch(url, { mode: "cors" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob());
    const result = await keyPhoto(
      bitmap,
      bitmap.width,
      bitmap.height,
      output,
      (w, h) => {
        const canvas = new Offscreen(w, h);
        return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true }) };
      },
      (canvas) => (canvas as any).convertToBlob({ type: "image/webp", quality: 0.92 })
    );
    bitmap.close();
    scope.postMessage({ id, ok: true, result });
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};

export {};
