import { Router } from "express";
import multer from "multer";
import { config } from "../config.js";
import { POSTER_STYLES, generatePoster } from "../services/poster.js";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.poster.maxFileMb * 1024 * 1024,
    files: config.poster.maxPhotos * 2,
    fields: 20,
    fieldSize: 4096,
  },
  fileFilter(_req, file, cb) {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      const err = new Error("UNSUPPORTED_TYPE");
      err.code = "UNSUPPORTED_TYPE";
      return cb(err);
    }
    cb(null, true);
  },
}).fields([
  { name: "photos", maxCount: config.poster.maxPhotos },
  { name: "foto", maxCount: config.poster.maxPhotos },
]);

const router = Router();

function handleUpload(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res
        .status(400)
        .json({ error: `Ukuran tiap foto maksimal ${config.poster.maxFileMb}MB.` });
    }
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
      return res
        .status(400)
        .json({ error: `Maksimal ${config.poster.maxPhotos} foto per poster.` });
    }
    if (err.code === "UNSUPPORTED_TYPE") {
      return res
        .status(400)
        .json({ error: "Format foto harus JPG, PNG, atau WEBP." });
    }
    return res.status(400).json({ error: "Upload foto tidak valid." });
  });
}

router.post("/umkm/poster", handleUpload, async (req, res) => {
  const files = [...(req.files?.photos || []), ...(req.files?.foto || [])].slice(
    0,
    config.poster.maxPhotos
  );

  if (!files.length) {
    return res.status(400).json({
      error: "Kirim minimal 1 foto lewat field multipart 'photos' (atau 'foto').",
    });
  }

  const { namaUsaha, produk } = req.body ?? {};
  if (!String(namaUsaha || "").trim() && !String(produk || "").trim()) {
    return res.status(400).json({
      error: "Isi minimal namaUsaha atau produk.",
    });
  }

  console.log(
    `[poster] masuk ip=${req.ip || "-"} foto=${files.length} gaya=${req.body?.gaya || "hangat"}`
  );

  try {
    const { buffer, meta } = await generatePoster(files, req.body);
    res.set({
      "Content-Type": "image/png",
      "Content-Disposition": 'inline; filename="poster-umkm.png"',
      "Cache-Control": "no-store",
      "X-Poster-Gaya": meta.gaya,
      "X-Poster-Bg-Removed": String(meta.backgroundRemoved),
      "X-Poster-Copy-Source": meta.copySource,
    });
    return res.send(buffer);
  } catch (err) {
    if (err.message === "MIN_PHOTOS" || err.message === "MISSING_FIELDS") {
      return res.status(400).json({ error: "Data poster belum lengkap." });
    }
    console.error(`[poster] error: ${err.message}`);
    return res.status(500).json({ error: "Gagal membuat poster." });
  }
});

export { POSTER_STYLES };
export default router;
