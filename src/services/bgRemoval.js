import sharp from "sharp";
import { config } from "../config.js";

let queue = Promise.resolve();

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function isBackgroundRemovalEnabled() {
  return config.poster.bgRemoval.provider === "imgly";
}

export async function removeImageBackground(buffer, mimeType = "image/png") {
  if (!isBackgroundRemovalEnabled()) return null;

  // Kecilkan input dulu biar model lebih cepat & hemat RAM di STB.
  const prepared = await sharp(buffer)
    .rotate()
    .resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  return enqueue(async () => {
    const { removeBackground } = await import("@imgly/background-removal-node");
    const blob = new Blob([prepared], { type: "image/png" });
    const result = await withTimeout(
      removeBackground(blob, {
        model: config.poster.bgRemoval.model,
        output: { format: "image/png", type: "foreground" },
      }),
      config.poster.bgRemoval.timeoutMs,
      "background removal"
    );
    return Buffer.from(await result.arrayBuffer());
  });
}
