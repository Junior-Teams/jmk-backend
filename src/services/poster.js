import sharp from "sharp";
import { config } from "../config.js";
import { generateText } from "./ai.js";
import { isBackgroundRemovalEnabled, removeImageBackground } from "./bgRemoval.js";

const W = 1080;
const H = 1350;

const PRESETS = {
  hangat: {
    layout: "classic",
    nama: "Hangat",
    deskripsi: "Cream hangat dengan aksen oranye, judul tebal, cocok untuk kuliner.",
    cocokUntuk: "Kuliner, warung, katering",
    bg: "#FFF6EC",
    ink: "#3B1E12",
    sub: "#6F4A3A",
    accent: "#D96C2C",
    deep: "#3B1E12",
    soft: "#F6D4AD",
    cardFill: "#F7D9B8",
    footerText: "#FFF4E6",
    footerSub: "#F2C28D",
    titleFont: "Poppins",
    bodyFont: "Poppins",
    titleWeight: 800,
    titleSize: 78,
    titleFactor: 0.63,
    pillStyle: "solid",
    defaultLabel: "UMKM LOKAL",
    defaultTagline: "Cita rasa lokal, dibuat fresh setiap hari.",
    decor: `<circle cx="1036" cy="26" r="178" fill="#F6D4AD" opacity="0.75"/>
      <circle cx="1020" cy="14" r="228" fill="none" stroke="#D96C2C" stroke-opacity="0.16" stroke-width="3"/>`,
  },
  elegan: {
    layout: "classic",
    nama: "Elegan",
    deskripsi: "Ivory dan terracotta dengan headline serif, berkelas untuk fashion & kerajinan.",
    cocokUntuk: "Fashion, kerajinan, butik",
    bg: "#F3EEE5",
    ink: "#1E1B17",
    sub: "#5E554B",
    accent: "#B45A32",
    deep: "#1E1B17",
    soft: "#E7DCCB",
    cardFill: "#E7DED0",
    footerText: "#FAF5EC",
    footerSub: "#D8B59A",
    titleFont: "DM Serif Display",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 88,
    titleFactor: 0.52,
    pillStyle: "outline",
    defaultLabel: "BUATAN LOKAL",
    defaultTagline: "Detail rapi, kualitas yang terasa.",
    decor: `<rect x="0" y="0" width="1080" height="14" fill="#B45A32"/>
      <rect x="844" y="86" width="164" height="164" rx="82" fill="none" stroke="#1E1B17" stroke-opacity="0.12" stroke-width="2"/>`,
  },
  bersih: {
    layout: "classic",
    nama: "Bersih",
    deskripsi: "Putih dan teal modern dengan aksen garis, rapi untuk jasa & produk.",
    cocokUntuk: "Jasa, produk modern, teknologi",
    bg: "#F7FAFC",
    ink: "#0F2F3A",
    sub: "#46606A",
    accent: "#0E7490",
    deep: "#0F4C5C",
    soft: "#CDEAF0",
    cardFill: "#E1F1F5",
    footerText: "#FFFFFF",
    footerSub: "#B9E2EA",
    titleFont: "Poppins",
    bodyFont: "Poppins",
    titleWeight: 800,
    titleSize: 76,
    titleFactor: 0.63,
    pillStyle: "soft",
    defaultLabel: "USAHA LOKAL",
    defaultTagline: "Praktis, terpercaya, siap bantu harianmu.",
    decor: `<rect x="0" y="0" width="16" height="1350" fill="#0E7490"/>
      <rect x="900" y="64" width="180" height="180" rx="40" fill="#CDEAF0" opacity="0.7"/>`,
  },
  gelap: {
    layout: "overlay",
    nama: "Gelap Premium",
    deskripsi: "Background gelap dengan aksen emas dan foto full-bleed, kesan eksklusif.",
    cocokUntuk: "Coffee shop, resto, brand premium",
    bg: "#111418",
    ink: "#F7F1E3",
    sub: "#B9B1A3",
    accent: "#E2A94C",
    deep: "#1C2026",
    soft: "#262B33",
    cardFill: "#1A1E24",
    footerText: "#FFF8EA",
    footerSub: "#C9A36B",
    titleFont: "DM Serif Display",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 82,
    titleFactor: 0.52,
    pillStyle: "outline",
    defaultLabel: "PREMIUM LOCAL",
    defaultTagline: "Sentuhan istimewa untuk momen terbaik.",
    decor: `<circle cx="1020" cy="1290" r="170" fill="#E2A94C" opacity="0.07"/>
      <circle cx="1000" cy="1300" r="230" fill="none" stroke="#E2A94C" stroke-opacity="0.12" stroke-width="2"/>`,
  },
  laut: {
    layout: "overlay",
    nama: "Laut",
    deskripsi: "Biru navy dan aksen coral dengan foto penuh di atas, segar untuk jasa & kuliner.",
    cocokUntuk: "Seafood, jasa, travel, produk segar",
    bg: "#F1F8FB",
    ink: "#0B2545",
    sub: "#4A6478",
    accent: "#F97316",
    deep: "#0B2545",
    soft: "#D9ECF4",
    cardFill: "#DCEEF6",
    footerText: "#FFFFFF",
    footerSub: "#BFDCEA",
    titleFont: "Poppins",
    bodyFont: "Poppins",
    titleWeight: 800,
    titleSize: 74,
    titleFactor: 0.63,
    pillStyle: "soft",
    defaultLabel: "USAHA LOKAL",
    defaultTagline: "Pilihan tepat untuk kebutuhan harianmu.",
    decor: `<circle cx="1040" cy="1300" r="190" fill="#D9ECF4" opacity="0.8"/>
      <circle cx="1050" cy="1290" r="250" fill="none" stroke="#F97316" stroke-opacity="0.14" stroke-width="3"/>`,
  },
  segar: {
    layout: "split",
    nama: "Segar",
    deskripsi: "Hijau daun dan putih dengan blok header lembut, natural untuk makanan sehat & agri.",
    cocokUntuk: "Makanan sehat, pertanian, minuman",
    bg: "#F7FBF4",
    headerBg: "#DFF3D8",
    ink: "#14351F",
    sub: "#3F6448",
    accent: "#16A34A",
    deep: "#14532D",
    soft: "#CDEBC8",
    cardFill: "#D9EED2",
    footerText: "#FFFFFF",
    footerSub: "#B7E4C7",
    titleFont: "Poppins",
    bodyFont: "Poppins",
    titleWeight: 800,
    titleSize: 72,
    titleFactor: 0.63,
    pillStyle: "solid",
    defaultLabel: "UMKM LOKAL",
    defaultTagline: "Segar, alami, dan bikin sehat setiap hari.",
    decor: `<circle cx="975" cy="30" r="160" fill="#C6E8BE" opacity="0.8"/>
      <circle cx="1010" cy="0" r="215" fill="none" stroke="#16A34A" stroke-opacity="0.16" stroke-width="3"/>`,
  },
  manis: {
    layout: "split",
    nama: "Manis",
    deskripsi: "Pink pastel dengan headline serif, lembut dan menarik untuk bakery & fashion.",
    cocokUntuk: "Bakery, kue, fashion, beauty",
    bg: "#FFF8F8",
    headerBg: "#FCE4E8",
    ink: "#4A1F2D",
    sub: "#7D4B59",
    accent: "#C24D68",
    deep: "#4A1F2D",
    soft: "#F7D3DB",
    cardFill: "#FBE1E7",
    footerText: "#FFF7F9",
    footerSub: "#F0BDC9",
    titleFont: "DM Serif Display",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 82,
    titleFactor: 0.52,
    pillStyle: "soft",
    defaultLabel: "BUATAN LOKAL",
    defaultTagline: "Manisnya pas, bikin pengin lagi.",
    decor: `<circle cx="980" cy="40" r="170" fill="#F7D3DB" opacity="0.7"/>
      <rect x="860" y="330" width="150" height="150" rx="36" fill="#F7D3DB" opacity="0.35"/>`,
  },
  retro: {
    layout: "promo",
    nama: "Retro",
    deskripsi: "Cream, brick red, dan huruf condensed tebal dengan stiker harga, gaya vintage.",
    cocokUntuk: "Warung, promo, street food, event",
    bg: "#F7E8C8",
    ink: "#2E1E16",
    sub: "#6B4A38",
    accent: "#C64B32",
    deep: "#2E1E16",
    soft: "#EFCF8A",
    cardFill: "#EBD3A4",
    footerText: "#FFF6E4",
    footerSub: "#E8C38E",
    titleFont: "Bebas Neue",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 118,
    titleFactor: 0.43,
    titleUppercase: true,
    pillStyle: "solid",
    defaultLabel: "UMKM LOKAL",
    defaultTagline: "Rasa rumahan yang bikin kangen.",
    decor: `<rect x="0" y="0" width="1080" height="20" fill="#2E1E16"/>
      <rect x="0" y="1330" width="1080" height="20" fill="#2E1E16"/>
      <circle cx="990" cy="110" r="140" fill="#EFCF8A" opacity="0.75"/>`,
  },
  promo: {
    layout: "promo",
    nama: "Promo",
    deskripsi: "Kuning terang, hitam, dan merah dengan tipografi tebal + stiker harga, mencolok.",
    cocokUntuk: "Diskon, promo, jualan harian",
    bg: "#FFD43B",
    ink: "#111111",
    sub: "#3A2F00",
    accent: "#E03131",
    deep: "#111111",
    soft: "#FFE680",
    cardFill: "#FFE680",
    footerText: "#FFFFFF",
    footerSub: "#FFE066",
    titleFont: "Archivo Black",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 66,
    titleFactor: 0.68,
    titleUppercase: true,
    pillStyle: "solid",
    pillFill: "#111111",
    pillText: "#FFD43B",
    defaultLabel: "PROMO LOKAL",
    defaultTagline: "Harga bersahabat, kualitas juara.",
    decor: `<rect x="0" y="0" width="1080" height="18" fill="#111111"/>
      <rect x="0" y="1332" width="1080" height="18" fill="#111111"/>
      <circle cx="980" cy="100" r="150" fill="#FFE680" opacity="0.85"/>`,
  },
  minimal: {
    layout: "frame",
    nama: "Minimal",
    deskripsi: "Bingkai tipis, ruang kosong lega, dan headline serif centered, estetik editorial.",
    cocokUntuk: "Kerajinan, kopi, studio, brand lokal",
    bg: "#F4F1EA",
    ink: "#1B1B1A",
    sub: "#6B655C",
    accent: "#B07A48",
    deep: "#1B1B1A",
    soft: "#E8E2D6",
    cardFill: "#EAE4D8",
    footerText: "#1B1B1A",
    footerSub: "#6B655C",
    titleFont: "DM Serif Display",
    bodyFont: "Poppins",
    titleWeight: 400,
    titleSize: 78,
    titleFactor: 0.52,
    pillStyle: "outline",
    defaultLabel: "USAHA LOKAL",
    defaultTagline: "Sederhana, rapi, dan bermakna.",
    decor: "",
  },
};

const LAYOUT_GEOMETRY = {
  classic: {
    area: { x: 72, y: 470, w: 936, h: 590 },
    radius: 44,
    cutout: { maxW: 760, maxH: 440 },
    thumb: { size: 160, border: 6, radius: 30, top: 912 },
  },
  overlay: {
    area: { x: 0, y: 0, w: 1080, h: 780 },
    radius: 0,
    cutout: { maxW: 780, maxH: 540 },
    thumb: { size: 140, border: 6, radius: 28, top: 36, rightInset: 28 },
  },
  split: {
    area: { x: 48, y: 440, w: 984, h: 720 },
    radius: 44,
    cutout: { maxW: 760, maxH: 550 },
    thumb: { size: 140, border: 6, radius: 26, top: 1030 },
  },
  promo: {
    area: { x: 64, y: 500, w: 952, h: 620 },
    radius: 32,
    cutout: { maxW: 720, maxH: 470 },
    thumb: { size: 150, border: 6, radius: 28, top: 980 },
  },
  frame: {
    area: { x: 140, y: 420, w: 800, h: 570 },
    radius: 10,
    cutout: { maxW: 620, maxH: 420 },
    thumb: { size: 110, border: 4, radius: 20, top: 895 },
  },
};

export const POSTER_STYLES = Object.keys(PRESETS);

export function getPosterStyles() {
  return Object.entries(PRESETS).map(([id, preset]) => ({
    id,
    nama: preset.nama,
    deskripsi: preset.deskripsi,
    cocokUntuk: preset.cocokUntuk,
    layout: preset.layout,
    palette: {
      background: preset.bg,
      accent: preset.accent,
      ink: preset.ink,
    },
  }));
}

function singleLine(value = "", maxLen = 200) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function escapeXml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text, maxChars, maxLines) {
  const words = singleLine(text).split(" ").filter(Boolean);
  const lines = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + " " + word).length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
    }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) lines.push(current);

  if (!lines.length) return [""];
  const usedAll = lines.join(" ").length >= words.join(" ").length;
  if (!usedAll) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] =
      last.length >= maxChars ? last.slice(0, Math.max(1, maxChars - 1)) + "…" : last + "…";
  }
  return lines.slice(0, maxLines);
}

function extractJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function refineCopy(parsed, input, fallback) {
  let judul = singleLine(parsed.judul, 34);
  let tagline = singleLine(parsed.tagline, 70);
  let cta = singleLine(parsed.cta, 20);

  if (judul && input.namaUsaha) {
    const brandPrefix = new RegExp(
      `^${escapeRegExp(input.namaUsaha)}\\s*[-–—|:]\\s*`,
      "i"
    );
    judul = judul.replace(brandPrefix, "").trim();
  }
  if (judul && input.namaUsaha && judul.toLowerCase() === input.namaUsaha.toLowerCase()) {
    judul = singleLine(input.produk, 34);
  }

  const taglineLower = tagline.toLowerCase();
  const repeatsPrice =
    input.harga && input.harga.length >= 4 && taglineLower.includes(input.harga.toLowerCase());
  const repeatsContact =
    input.kontak &&
    input.kontak.length >= 5 &&
    taglineLower.includes(input.kontak.toLowerCase().slice(0, 8));
  const repeatsProduct = input.produk && taglineLower === input.produk.toLowerCase();
  const repeatsBrand = input.namaUsaha && taglineLower === input.namaUsaha.toLowerCase();
  if (!tagline || repeatsPrice || repeatsContact || repeatsProduct || repeatsBrand) {
    tagline = fallback.tagline;
  }

  return {
    judul: judul || fallback.judul,
    tagline: tagline || fallback.tagline,
    cta: cta || fallback.cta,
  };
}

async function buildCopy(input, preset) {
  const fallback = {
    judul: singleLine(input.produk || input.namaUsaha || "Usaha Lokal", 34),
    tagline: singleLine(input.tagline || preset.defaultTagline, 70),
    cta: "Pesan sekarang",
  };

  if (!config.poster.aiCopy) {
    return { ...fallback, copySource: "fallback" };
  }

  const prompt = [
    "Kamu copywriter poster UMKM Indonesia. Buat copy singkat, natural, tidak lebay, tanpa emoji, tanpa tanda kutip.",
    "Data usaha:",
    `- Merek (sudah tampil di badge poster): ${input.namaUsaha || "-"}`,
    `- Produk/layanan: ${input.produk || "-"}`,
    `- Harga: ${input.harga || "-"} (sudah tampil di footer, jangan diulang)`,
    `- Kontak: ${input.kontak || "-"} (sudah tampil di footer, jangan diulang)`,
    "",
    "Tugas:",
    "- judul: headline poster 2-5 kata (maks 32 karakter), menarik dan spesifik ke produk/manfaat. Jangan mengulang nama merek, harga, atau kontak.",
    "- tagline: satu kalimat pendek (maks 60 karakter) tentang manfaat/suasana/keunggulan. Jangan mengulang nama merek, harga, atau kontak.",
    "- cta: ajakan 2-4 kata (maks 20 karakter), contoh: 'Pesan sekarang'.",
    "",
    'Balas HANYA JSON valid tanpa code block: {"judul":"...","tagline":"...","cta":"..."}',
    "Jangan mengarang klaim, angka, sertifikat, atau diskon yang tidak ada di data.",
  ].join("\n");

  try {
    const { text } = await generateText(prompt);
    const parsed = extractJson(text);
    if (!parsed) throw new Error("output AI bukan JSON valid");
    const refined = refineCopy(parsed, input, fallback);
    return { ...refined, copySource: "ai" };
  } catch (err) {
    console.warn(`[poster] AI copy gagal, pakai fallback: ${err.message}`);
    return { ...fallback, copySource: "fallback" };
  }
}

function roundedMaskSvg(width, height, radius) {
  return Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`
  );
}

async function makeRoundedPhoto(buffer, width, height, radius) {
  return sharp(buffer)
    .rotate()
    .resize(width, height, { fit: "cover", position: "attention" })
    .modulate({ brightness: 1.03, saturation: 1.04 })
    .sharpen({ sigma: 0.7 })
    .ensureAlpha()
    .composite([{ input: roundedMaskSvg(width, height, radius), blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function makeThumbnail(buffer, size, radius, border) {
  const inner = size - border * 2;
  const photo = await sharp(buffer)
    .rotate()
    .resize(inner, inner, { fit: "cover", position: "attention" })
    .modulate({ brightness: 1.03, saturation: 1.04 })
    .ensureAlpha()
    .composite([{ input: roundedMaskSvg(inner, inner, radius - border), blend: "dest-in" }])
    .png()
    .toBuffer();

  const frame = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#ffffff"/></svg>`
  );

  return sharp(frame)
    .composite([{ input: photo, top: border, left: border }])
    .png()
    .toBuffer();
}

async function prepareCutout(buffer, maxWidth, maxHeight) {
  let source = buffer;
  try {
    const trimmed = await sharp(buffer).trim({ threshold: 20 }).png().toBuffer();
    const meta = await sharp(trimmed).metadata();
    if (meta.width && meta.height && meta.width >= 60) source = trimmed;
  } catch {
    // kalau trim gagal, pakai cutout apa adanya
  }

  return sharp(source)
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: "inside" })
    .png()
    .toBuffer();
}

function renderSvg(svg) {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function buildBadge(preset, rawText, x, y, opts = {}) {
  const fontSize = opts.fontSize || 21;
  const height = opts.height || 54;
  const padding = opts.padding || 28;
  const maxWidth = opts.maxWidth || 470;
  const letterSpacing = opts.letterSpacing ?? 2.1;
  const display = singleLine(rawText || preset.defaultLabel, 26).toUpperCase();
  const width = Math.min(
    maxWidth,
    Math.max(150, Math.round(display.length * fontSize * 0.72 + padding * 2))
  );

  let fill = preset.accent;
  let stroke = "none";
  let color = "#ffffff";
  if (preset.pillStyle === "outline") {
    fill = "none";
    stroke = preset.ink;
    color = preset.ink;
  } else if (preset.pillStyle === "soft") {
    fill = preset.soft;
    color = preset.ink;
  }
  if (preset.pillFill) fill = preset.pillFill;
  if (preset.pillText) color = preset.pillText;
  if (preset.pillStroke) stroke = preset.pillStroke;

  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="${fill}" stroke="${stroke}" stroke-opacity="0.4" stroke-width="2"/>
    <text x="${x + padding}" y="${Math.round(y + height * 0.66)}" font-family="${preset.bodyFont}" font-weight="600" font-size="${fontSize}" letter-spacing="${letterSpacing}" fill="${color}">${escapeXml(display)}</text>`;
}

function arrowIcon(cx, cy, r, fill, strokeColor) {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>
    <path d="M${cx - r * 0.48} ${cy} h${r * 0.96} m-${r * 0.36} -${r * 0.36} l${r * 0.36} ${r * 0.36} -${r * 0.36} ${r * 0.36}" fill="none" stroke="${strokeColor}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function buildTextClassic(preset, input, copy) {
  const badge = buildBadge(preset, input.namaUsaha, 72, 62);

  const titleText = preset.titleUppercase ? copy.judul.toUpperCase() : copy.judul;
  const titleMaxChars = Math.max(
    12,
    Math.floor(920 / (preset.titleSize * preset.titleFactor))
  );
  const titleLines = wrapText(titleText, titleMaxChars, preset.titleMaxLines || 2);
  const titleLineHeight = Math.round(preset.titleSize * 1.08);
  const titleStartY = 208;
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="72" y="${titleStartY + index * titleLineHeight}" font-family="${preset.titleFont}" font-weight="${preset.titleWeight}" font-size="${preset.titleSize}" fill="${preset.ink}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const lastTitleY = titleStartY + (titleLines.length - 1) * titleLineHeight;
  const taglineSize = 33;
  const taglineLineHeight = 45;
  const taglineMaxChars = Math.max(24, Math.floor(920 / (taglineSize * 0.57)));
  const taglineLines = wrapText(copy.tagline, taglineMaxChars, 2);
  const taglineStartY = lastTitleY + 64;
  const taglineSvg = taglineLines
    .map(
      (line, index) =>
        `<text x="72" y="${taglineStartY + index * taglineLineHeight}" font-family="${preset.bodyFont}" font-weight="500" font-size="${taglineSize}" fill="${preset.sub}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const footerX = 72;
  const footerY = 1118;
  const footerW = 936;
  const footerH = 170;
  const mainText = singleLine(input.harga || copy.cta || "Pesan sekarang!", 30);
  const mainFont = mainText.length > 22 ? 36 : 44;
  const subText = singleLine(
    input.kontak ? input.kontak : input.namaUsaha ? `Hubungi ${input.namaUsaha}` : "Hubungi kami",
    42
  );

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${badge}
    ${titleSvg}
    ${taglineSvg}
    <rect x="${footerX}" y="${footerY}" width="${footerW}" height="${footerH}" rx="32" fill="${preset.deep}"/>
    <text x="${footerX + 40}" y="${footerY + 44}" font-family="${preset.bodyFont}" font-weight="600" font-size="19" letter-spacing="2.2" fill="${preset.footerSub}">PESAN SEKARANG</text>
    <text x="${footerX + 40}" y="${footerY + 102}" font-family="${preset.bodyFont}" font-weight="700" font-size="${mainFont}" fill="${preset.footerText}">${escapeXml(mainText)}</text>
    <text x="${footerX + 40}" y="${footerY + 142}" font-family="${preset.bodyFont}" font-weight="500" font-size="27" fill="${preset.footerSub}">${escapeXml(subText)}</text>
    ${arrowIcon(footerX + footerW - 78, footerY + footerH / 2, 34, preset.accent, preset.footerText)}
  </svg>`;
}

function buildTextOverlay(preset, input, copy) {
  const badge = buildBadge(preset, input.namaUsaha, 64, 824, {
    fontSize: 19,
    height: 50,
    maxWidth: 430,
  });

  const titleText = preset.titleUppercase ? copy.judul.toUpperCase() : copy.judul;
  const titleMaxChars = Math.max(
    10,
    Math.floor(952 / (preset.titleSize * preset.titleFactor))
  );
  const titleLines = wrapText(titleText, titleMaxChars, preset.titleMaxLines || 2);
  const titleLineHeight = Math.round(preset.titleSize * 1.08);
  const titleStartY = 946;
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="64" y="${titleStartY + index * titleLineHeight}" font-family="${preset.titleFont}" font-weight="${preset.titleWeight}" font-size="${preset.titleSize}" fill="${preset.ink}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const lastTitleY = titleStartY + (titleLines.length - 1) * titleLineHeight;
  const taglineLines = wrapText(
    copy.tagline,
    Math.max(24, Math.floor(952 / (30 * 0.57))),
    2
  );
  const taglineStartY = lastTitleY + 54;
  const taglineSvg = taglineLines
    .map(
      (line, index) =>
        `<text x="64" y="${taglineStartY + index * 40}" font-family="${preset.bodyFont}" font-weight="500" font-size="30" fill="${preset.sub}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const barX = 64;
  const barY = 1158;
  const barW = 952;
  const barH = 136;
  const labelText = singleLine(input.kontak || "PESAN SEKARANG", 42);
  const mainText = singleLine(input.harga || copy.cta || "Pesan sekarang", 30);
  const mainFont = mainText.length > 24 ? 30 : 36;

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${badge}
    ${titleSvg}
    ${taglineSvg}
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="28" fill="${preset.deep}"/>
    <text x="${barX + 32}" y="${barY + 44}" font-family="${preset.bodyFont}" font-weight="600" font-size="19" letter-spacing="1.6" fill="${preset.footerSub}">${escapeXml(labelText)}</text>
    <text x="${barX + 32}" y="${barY + 98}" font-family="${preset.bodyFont}" font-weight="700" font-size="${mainFont}" fill="${preset.footerText}">${escapeXml(mainText)}</text>
    ${arrowIcon(barX + barW - 62, barY + barH / 2, 30, preset.accent, preset.footerText)}
  </svg>`;
}

function buildTextSplit(preset, input, copy) {
  const badge = buildBadge(preset, input.namaUsaha, 64, 62);

  const titleText = preset.titleUppercase ? copy.judul.toUpperCase() : copy.judul;
  const titleMaxChars = Math.max(
    10,
    Math.floor(952 / (preset.titleSize * preset.titleFactor))
  );
  const titleLines = wrapText(titleText, titleMaxChars, 2);
  const titleLineHeight = Math.round(preset.titleSize * 1.06);
  const titleStartY = 196;
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="64" y="${titleStartY + index * titleLineHeight}" font-family="${preset.titleFont}" font-weight="${preset.titleWeight}" font-size="${preset.titleSize}" fill="${preset.ink}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const lastTitleY = titleStartY + (titleLines.length - 1) * titleLineHeight;
  const taglineLines = wrapText(
    copy.tagline,
    Math.max(24, Math.floor(952 / (31 * 0.57))),
    2
  );
  const taglineStartY = lastTitleY + 54;
  const taglineSvg = taglineLines
    .map(
      (line, index) =>
        `<text x="64" y="${taglineStartY + index * 42}" font-family="${preset.bodyFont}" font-weight="500" font-size="31" fill="${preset.sub}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const barX = 64;
  const barY = 1188;
  const barW = 952;
  const barH = 118;
  const labelText = singleLine(input.kontak || "PESAN SEKARANG", 42);
  const mainText = singleLine(input.harga || copy.cta || "Pesan sekarang", 30);
  const mainFont = mainText.length > 24 ? 28 : 33;

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${badge}
    ${titleSvg}
    ${taglineSvg}
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="28" fill="${preset.deep}"/>
    <text x="${barX + 32}" y="${barY + 39}" font-family="${preset.bodyFont}" font-weight="600" font-size="18" letter-spacing="1.5" fill="${preset.footerSub}">${escapeXml(labelText)}</text>
    <text x="${barX + 32}" y="${barY + 86}" font-family="${preset.bodyFont}" font-weight="700" font-size="${mainFont}" fill="${preset.footerText}">${escapeXml(mainText)}</text>
    ${arrowIcon(barX + barW - 58, barY + barH / 2, 28, preset.accent, preset.footerText)}
  </svg>`;
}

function buildTextPromo(preset, input, copy) {
  const badge = buildBadge(preset, input.namaUsaha, 64, 58, { maxWidth: 420 });

  const titleText = preset.titleUppercase ? copy.judul.toUpperCase() : copy.judul;
  const titleMaxChars = Math.max(
    10,
    Math.floor(952 / (preset.titleSize * preset.titleFactor))
  );
  const titleLines = wrapText(titleText, titleMaxChars, 2);
  const titleLineHeight = Math.round(preset.titleSize * 1.0);
  const titleStartY = preset.titleFont === "Bebas Neue" ? 214 : 204;
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="64" y="${titleStartY + index * titleLineHeight}" font-family="${preset.titleFont}" font-weight="${preset.titleWeight}" font-size="${preset.titleSize}" fill="${preset.ink}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const lastTitleY = titleStartY + (titleLines.length - 1) * titleLineHeight;
  const taglineLines = wrapText(
    copy.tagline,
    Math.max(24, Math.floor(952 / (31 * 0.57))),
    2
  );
  const taglineStartY = lastTitleY + (preset.titleFont === "Bebas Neue" ? 46 : 58);
  const taglineSvg = taglineLines
    .map(
      (line, index) =>
        `<text x="64" y="${taglineStartY + index * 42}" font-family="${preset.bodyFont}" font-weight="500" font-size="31" fill="${preset.sub}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const stickerText = singleLine(input.harga || copy.cta || "PROMO", 24);
  const stickerLines = wrapText(stickerText, 11, 2);
  const stickerFont = stickerLines.length > 1 ? 24 : 27;
  const scx = 902;
  const scy = 556;
  const sr = 106;
  const stickerLabel = input.harga ? "HARGA" : "PROMO";
  const stickerSvg = `<g transform="rotate(-8 ${scx} ${scy})">
    <circle cx="${scx}" cy="${scy}" r="${sr}" fill="${preset.accent}" stroke="${preset.ink}" stroke-width="6"/>
    <circle cx="${scx}" cy="${scy}" r="${sr - 12}" fill="none" stroke="${preset.footerText}" stroke-opacity="0.45" stroke-width="2"/>
    <text x="${scx}" y="${scy - 42}" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="700" font-size="17" letter-spacing="2.4" fill="${preset.footerText}">${stickerLabel}</text>
    ${stickerLines
      .map(
        (line, index) =>
          `<text x="${scx}" y="${scy - 8 + index * (stickerFont + 5)}" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="800" font-size="${stickerFont}" fill="${preset.footerText}">${escapeXml(line)}</text>`
      )
      .join("")}
  </g>`;

  const barX = 64;
  const barY = 1168;
  const barW = 952;
  const barH = 128;
  const labelText = singleLine(input.kontak || "PESAN SEKARANG", 42);
  const mainText = singleLine(copy.cta || "Pesan sekarang", 26);
  const mainFont = mainText.length > 20 ? 28 : 34;

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${badge}
    ${titleSvg}
    ${taglineSvg}
    ${stickerSvg}
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="24" fill="${preset.deep}"/>
    <text x="${barX + 32}" y="${barY + 42}" font-family="${preset.bodyFont}" font-weight="600" font-size="18" letter-spacing="1.5" fill="${preset.footerSub}">${escapeXml(labelText)}</text>
    <text x="${barX + 32}" y="${barY + 92}" font-family="${preset.bodyFont}" font-weight="700" font-size="${mainFont}" fill="${preset.footerText}">${escapeXml(mainText)}</text>
    ${arrowIcon(barX + barW - 58, barY + barH / 2, 28, preset.accent, preset.footerText)}
  </svg>`;
}

function buildTextFrame(preset, input, copy) {
  const brand = singleLine(input.namaUsaha || preset.defaultLabel, 28).toUpperCase();
  const titleText = preset.titleUppercase ? copy.judul.toUpperCase() : copy.judul;
  const titleMaxChars = Math.max(
    10,
    Math.floor(850 / (preset.titleSize * preset.titleFactor))
  );
  const titleLines = wrapText(titleText, titleMaxChars, 2);
  const titleLineHeight = Math.round(preset.titleSize * 1.05);
  const titleStartY = titleLines.length === 2 ? 206 : 250;
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="540" y="${titleStartY + index * titleLineHeight}" text-anchor="middle" font-family="${preset.titleFont}" font-weight="${preset.titleWeight}" font-size="${preset.titleSize}" fill="${preset.ink}">${escapeXml(line)}</text>`
    )
    .join("\n");
  const lastTitleY = titleStartY + (titleLines.length - 1) * titleLineHeight;

  const taglineLines = wrapText(
    copy.tagline,
    Math.max(24, Math.floor(850 / (29 * 0.57))),
    2
  );
  const taglineSvg = taglineLines
    .map(
      (line, index) =>
        `<text x="540" y="${1068 + index * 40}" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="500" font-size="29" fill="${preset.sub}">${escapeXml(line)}</text>`
    )
    .join("\n");

  const contactText = singleLine(
    input.kontak || (input.namaUsaha ? `Hubungi ${input.namaUsaha}` : "Hubungi kami"),
    42
  );
  let bottomSvg;
  if (input.harga) {
    const ctaText = singleLine(copy.cta || "Pesan sekarang", 24).toUpperCase();
    const priceText = singleLine(input.harga, 30);
    bottomSvg = `
      <text x="540" y="1160" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="600" font-size="19" letter-spacing="2.6" fill="${preset.accent}">${escapeXml(ctaText)}</text>
      <text x="540" y="1212" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="700" font-size="${priceText.length > 22 ? 31 : 37}" fill="${preset.ink}">${escapeXml(priceText)}</text>
      <text x="540" y="1256" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="500" font-size="24" fill="${preset.sub}">${escapeXml(contactText)}</text>`;
  } else {
    const ctaText = singleLine(copy.cta || "Pesan sekarang", 30);
    bottomSvg = `
      <text x="540" y="1200" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="700" font-size="${ctaText.length > 20 ? 30 : 35}" fill="${preset.ink}">${escapeXml(ctaText)}</text>
      <text x="540" y="1248" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="500" font-size="24" fill="${preset.sub}">${escapeXml(contactText)}</text>`;
  }

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <text x="540" y="104" text-anchor="middle" font-family="${preset.bodyFont}" font-weight="600" font-size="20" letter-spacing="4" fill="${preset.ink}">${escapeXml(brand)}</text>
    ${titleSvg}
    <rect x="500" y="${lastTitleY + 38}" width="80" height="3" fill="${preset.accent}" opacity="0.85"/>
    ${taglineSvg}
    ${bottomSvg}
  </svg>`;
}

function buildTextSvg(preset, input, copy) {
  switch (preset.layout) {
    case "overlay":
      return buildTextOverlay(preset, input, copy);
    case "split":
      return buildTextSplit(preset, input, copy);
    case "promo":
      return buildTextPromo(preset, input, copy);
    case "frame":
      return buildTextFrame(preset, input, copy);
    default:
      return buildTextClassic(preset, input, copy);
  }
}

function buildBackgroundSvg(preset, geo, hasCutout) {
  const { area } = geo;
  const base = `<rect width="${W}" height="${H}" fill="${preset.bg}"/>${preset.decor || ""}`;

  if (preset.layout === "split") {
    return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      ${base}
      <rect x="0" y="0" width="${W}" height="500" fill="${preset.headerBg}" />
      ${preset.decor || ""}
      ${
        hasCutout
          ? `<rect x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}" rx="46" fill="${preset.cardFill}"/>
             <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="260" fill="${preset.soft}" opacity="0.7"/>
             <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="306" fill="none" stroke="${preset.accent}" stroke-opacity="0.2" stroke-width="3"/>`
          : `<rect x="${area.x + 10}" y="${area.y + 12}" width="${area.w}" height="${area.h}" rx="46" fill="#000000" opacity="0.08"/>`
      }
    </svg>`;
  }

  if (preset.layout === "overlay") {
    if (!hasCutout) {
      return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${base}</svg>`;
    }
    return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${W}" height="${H}" fill="${preset.bg}"/>
      <rect x="0" y="0" width="${W}" height="${area.h}" fill="${preset.cardFill}"/>
      <circle cx="${W / 2}" cy="${area.h / 2}" r="300" fill="${preset.soft}" opacity="0.65"/>
      <circle cx="${W / 2}" cy="${area.h / 2}" r="356" fill="none" stroke="${preset.accent}" stroke-opacity="0.22" stroke-width="3"/>
      ${preset.decor || ""}
    </svg>`;
  }

  if (preset.layout === "promo") {
    return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      ${base}
      <rect x="${area.x + 14}" y="${area.y + 14}" width="${area.w}" height="${area.h}" rx="32" fill="${preset.ink}"/>
      ${
        hasCutout
          ? `<rect x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}" rx="32" fill="${preset.cardFill}" stroke="${preset.ink}" stroke-width="5"/>
             <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="250" fill="${preset.soft}" opacity="0.75"/>`
          : ""
      }
    </svg>`;
  }

  if (preset.layout === "frame") {
    return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${W}" height="${H}" fill="${preset.bg}"/>
      <rect x="32" y="32" width="${W - 64}" height="${H - 64}" fill="none" stroke="${preset.ink}" stroke-opacity="0.3" stroke-width="2.5"/>
      ${
        hasCutout
          ? `<rect x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}" rx="12" fill="${preset.cardFill}"/>
             <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="220" fill="${preset.soft}" opacity="0.75"/>`
          : ""
      }
    </svg>`;
  }

  // classic
  if (hasCutout) {
    return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      ${base}
      <rect x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}" rx="46" fill="${preset.cardFill}"/>
      <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="228" fill="${preset.soft}" opacity="0.72"/>
      <circle cx="${W / 2}" cy="${area.y + area.h / 2}" r="274" fill="none" stroke="${preset.accent}" stroke-opacity="0.22" stroke-width="3"/>
    </svg>`;
  }

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${base}
    <rect x="${area.x + 14}" y="${area.y + 16}" width="${area.w}" height="${area.h}" rx="44" fill="#000000" opacity="0.09"/>
  </svg>`;
}

export async function generatePoster(files, body = {}) {
  const startedAt = Date.now();
  const gayaInput = singleLine(body.gaya || "hangat", 20).toLowerCase();
  const gaya = PRESETS[gayaInput] ? gayaInput : "hangat";
  const preset = PRESETS[gaya];
  const geo = LAYOUT_GEOMETRY[preset.layout];

  const input = {
    namaUsaha: singleLine(body.namaUsaha, 40),
    produk: singleLine(body.produk, 80),
    harga: singleLine(body.harga, 32),
    kontak: singleLine(body.kontak, 60),
    tagline: singleLine(body.tagline, 80),
    gaya,
  };

  if (!files?.length) throw new Error("MIN_PHOTOS");
  if (!input.namaUsaha && !input.produk) throw new Error("MISSING_FIELDS");

  const hapusBgRequested = !["false", "0", "no", "off"].includes(
    String(body.hapusBg ?? "true").trim().toLowerCase()
  );
  const bgRemovalAllowed = hapusBgRequested && isBackgroundRemovalEnabled();
  const maxBgPhotos = Math.min(config.poster.bgRemoval.maxPhotos, files.length);

  const copyPromise = buildCopy(input, preset);
  const bgPromises = files.map((file, index) => {
    if (!bgRemovalAllowed || index >= maxBgPhotos) return Promise.resolve(null);
    return removeImageBackground(file.buffer, file.mimetype).catch((err) => {
      console.warn(`[poster] hapus background foto ${index + 1} gagal, pakai foto asli: ${err.message}`);
      return null;
    });
  });

  const [copy, bgResults] = await Promise.all([copyPromise, Promise.all(bgPromises)]);
  const cutoutBuffer = bgResults[0] || null;
  const backgroundRemoved = Boolean(cutoutBuffer);

  const { area, radius } = geo;
  const compositeLayers = [];

  if (cutoutBuffer) {
    const cutout = await prepareCutout(cutoutBuffer, geo.cutout.maxW, geo.cutout.maxH);
    const meta = await sharp(cutout).metadata();
    const left = Math.round(area.x + (area.w - meta.width) / 2);
    const top = Math.round(area.y + (area.h - meta.height) / 2);
    compositeLayers.push({ input: cutout, left, top });
  } else {
    const hero = await makeRoundedPhoto(files[0].buffer, area.w, area.h, radius);
    compositeLayers.push({ input: hero, left: area.x, top: area.y });
  }

  const extraFiles = files.slice(1, 1 + 3);
  if (extraFiles.length) {
    const { size, border, radius: thumbRadius, top, rightInset = 0 } = geo.thumb;
    const gap = 12;
    const totalW = extraFiles.length * size + (extraFiles.length - 1) * gap;
    const rightEdge = area.x + area.w - rightInset;
    const startX = rightEdge - totalW;

    for (let i = 0; i < extraFiles.length; i++) {
      const thumb = await makeThumbnail(extraFiles[i].buffer, size, thumbRadius, border);
      compositeLayers.push({
        input: thumb,
        left: startX + i * (size + gap),
        top,
      });
    }
  }

  const backgroundSvg = buildBackgroundSvg(preset, geo, backgroundRemoved);
  const textSvg = buildTextSvg(preset, input, copy);
  const base = await renderSvg(backgroundSvg);
  const textLayer = await renderSvg(textSvg);
  compositeLayers.push({ input: textLayer, left: 0, top: 0 });

  const poster = await sharp(base)
    .composite(compositeLayers)
    .png({ compressionLevel: 8 })
    .toBuffer();

  console.log(
    `[poster] selesai gaya=${gaya} layout=${preset.layout} foto=${files.length} hapusBg=${backgroundRemoved} copy=${copy.copySource} ${Date.now() - startedAt}ms`
  );

  return {
    buffer: poster,
    meta: {
      gaya,
      layout: preset.layout,
      backgroundRemoved,
      copySource: copy.copySource,
      copy,
      elapsedMs: Date.now() - startedAt,
    },
  };
}
