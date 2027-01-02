# jmk-backend

Backend chatbot **Asisten Perencanaan Usaha UMKM** berbasis Express.js.

- Bisa jalan di **laptop** dan **STB Armbian (ARM64)** dengan Docker Compose atau Node langsung.
- Default memakai **OpenCode service lokal** (`127.0.0.1`) sebagai provider AI — tidak perlu API key AI Studio.
- Bisa diganti ke provider **OpenAI-compatible** (Groq, OpenRouter, dll) lewat env untuk deploy publik.
- Chat dibatasi ke topik UMKM (system prompt + filter prompt injection + rate limit + timeout).

## Struktur

```
src/
  server.js           # entrypoint
  app.js              # express app, CORS, rate limit, health check
  config.js           # env config
  routes/chat.js      # POST /api/umkm/chat + guardrails
  services/ai.js      # provider: opencode | openai | mock
deploy/opencode.service  # contoh systemd user unit untuk OpenCode di STB/laptop
Dockerfile
docker-compose.yml
.github/workflows/docker.yml  # build image multi-arch (amd64 + arm64) ke GHCR
```

## API

### `GET /api/health`

```json
{ "ok": true, "service": "jmk-backend", "provider": "opencode", "aiReady": true }
```

### `POST /api/umkm/chat`

Request:

```json
{
  "message": "Modal 5 juta cukup untuk jualan bakso keliling?",
  "history": [
    { "role": "user", "content": "Halo" },
    { "role": "assistant", "content": "Halo, ada yang bisa dibantu soal UMKM?" }
  ]
}
```

Response sukses (`200`):

```json
{
  "reply": "Bisa cukup untuk mulai skala kecil ...",
  "provider": "opencode"
}
```

Catatan:
- `history` opsional, hanya role `user` / `assistant` yang dipakai (role `system` dari client diabaikan).
- Rate limit default 15 request/menit per IP (`RATE_LIMIT_MAX`).
- Kalau AI gagal: `503` dengan pesan ramah, atau `200` fallback kalau `AI_MOCK_FALLBACK=true`.

### Tes pakai Postman

Import file `postman/jmk-backend.postman_collection.json` di Postman (Import → File), lalu klik **Send**.
Pastikan backend sudah jalan dan variable `baseUrl` = `http://localhost:3000` (atau URL tunnel/IP STB).
Koleksinya sudah berisi: health check, chat UMKM, chat dengan history, uji luar topik, uji prompt injection, dan validasi pesan kosong.

Atau manual di Postman:

- Method: `POST`
- URL: `http://localhost:3000/api/umkm/chat`
- Headers: `Content-Type: application/json`
- Body → raw → JSON:

```json
{ "message": "Ide usaha modal 2 juta apa ya? Singkat aja." }
```

### `POST /api/umkm/poster`

Generate poster UMKM 1080×1350 (PNG) dari 1–4 foto upload — **tanpa API key tambahan** (copy dari LLM yang ada, background removal offline model lokal).

`multipart/form-data`:

| Field | Wajib | Keterangan |
|---|---|---|
| `photos` (atau `foto`) | ya | 1–4 file JPG/PNG/WEBP, maks 8 MB per foto |
| `namaUsaha` | salah satu dari `namaUsaha`/`produk` | maks 40 char, tampil di badge |
| `produk` | salah satu dari `namaUsaha`/`produk` | maks 80 char |
| `harga` | tidak | maks 32 char, tampil di footer |
| `kontak` | tidak | maks 60 char (WA/IG/alamat) |
| `tagline` | tidak | maks 80 char, dipakai kalau AI copy off/gagal |
| `gaya` | tidak | `hangat` (default) \| `elegan` \| `bersih` \| `gelap` \| `laut` \| `segar` \| `manis` \| `retro` \| `promo` \| `minimal` |
| `hapusBg` | tidak | `true` (default) atau `false` |

Response: `image/png` (binary), header `X-Poster-Gaya`, `X-Poster-Bg-Removed`, `X-Poster-Copy-Source`.

### `GET /api/umkm/poster/styles`

Daftar preset gaya poster (untuk ditampilkan di frontend sebagai pilihan):

```json
{
  "data": [
    {
      "id": "hangat",
      "nama": "Hangat",
      "deskripsi": "Cream hangat dengan aksen oranye, judul tebal, cocok untuk kuliner.",
      "cocokUntuk": "Kuliner, warung, katering",
      "layout": "classic",
      "palette": { "background": "#FFF6EC", "accent": "#D96C2C", "ink": "#3B1E12" }
    }
  ]
}
```

Preset yang tersedia (5 jenis layout):

| Gaya | Layout | Tema | Cocok untuk |
|---|---|---|---|
| `hangat` | classic | cream + oranye, Poppins bold | kuliner, warung, katering |
| `elegan` | classic | ivory + terracotta, serif | fashion, kerajinan, butik |
| `bersih` | classic | putih + teal, modern | jasa, produk modern, teknologi |
| `gelap` | overlay (foto full-bleed) | hitam + emas, serif | coffee shop, resto, brand premium |
| `laut` | overlay (foto full-bleed) | biru navy + coral | seafood, jasa, travel, produk segar |
| `segar` | split (header blok) | hijau daun + putih | makanan sehat, pertanian, minuman |
| `manis` | split (header blok) | pink pastel, serif | bakery, kue, fashion, beauty |
| `retro` | promo (stiker harga) | cream + brick red, Bebas Neue | warung, street food, event |
| `promo` | promo (stiker harga) | kuning + hitam + merah, Archivo Black | diskon, promo, jualan harian |
| `minimal` | frame (centered) | ivory + bingkai tipis, serif | kerajinan, kopi, studio |

```bash
curl -X POST http://127.0.0.1:3000/api/umkm/poster \
  -F 'photos=@foto-produk.jpg' \
  -F 'namaUsaha=Kopi Senja' \
  -F 'produk=Kopi Susu Gula Aren' \
  -F 'harga=Mulai Rp18.000' \
  -F 'kontak=WA 0812-3456-7890' \
  -F 'gaya=hangat' \
  -o poster.png
```

Cara kerjanya:
1. `sharp` auto-rotate, crop `cover`/`attention`, koreksi warna ringan, sharpen, mask rounded.
2. Background removal offline pakai `@imgly/background-removal-node` (model ONNX di-bundle, `small` ~40 MB) untuk foto hero — antrean serial biar RAM aman di STB. Gagal/timeout → otomatis pakai foto asli (poster tetap jadi).
3. Copy (judul, tagline, CTA) digenerate LLM yang sama dengan chat, output divalidasi JSON + batas karakter + filter anti-repetisi; gagal → fallback teks dari field.
4. Template SVG preset (10 gaya, 5 layout) dirender sharp + foto asli → PNG 1080×1350.

Catatan:
- Font Poppins, DM Serif Display, Bebas Neue, dan Archivo Black ada di `assets/fonts` dan otomatis di-install di image Docker. Untuk run native tanpa Docker:
  ```bash
  mkdir -p ~/.local/share/fonts/jmk && cp assets/fonts/*.ttf ~/.local/share/fonts/jmk/ && fc-cache -f
  ```
- Background removal offline butuh RAM/CPU lumayan (di laptop x64 ~6–15 detik & puncak ~1.2 GB saat model load; STB bisa lebih lambat). Kalau STB mepet: `BG_REMOVAL_MODEL=small`, `BG_REMOVAL_MAX_PHOTOS=1`, `POSTER_AI_COPY=false`, atau `BG_REMOVAL_PROVIDER=none`.
- Rate limit poster default 10 request/menit/IP (`POSTER_RATE_LIMIT_MAX`).

### Autentikasi (`/api/auth`)

Semua body berupa JSON (`Content-Type: application/json`). Login/register/google mengembalikan `{ ok, token, user }`; `token` adalah JWT 7 hari yang dikirim balik sebagai `Authorization: Bearer <token>`. `user` berisi `id`, `email`, `role`, `businessProfile`, dan `profileComplete`.

| Method | Endpoint | Body / Header | Fungsi |
|---|---|---|---|
| POST | `/api/auth/register` | `{ email, password (8–200), businessName (1–120), category (1–80) }` | Daftar akun + profil usaha. `409` kalau email sudah terdaftar |
| POST | `/api/auth/login` | `{ email, password }` | Login email. `401` kalau salah |
| POST | `/api/auth/google` | `{ credential }` (Google `id_token`) | Login/daftar Google. Akun baru mendapat profil placeholder (`Usaha Saya` / `Belum dipilih`) → `profileComplete: false` |
| GET | `/api/auth/me` | `Authorization: Bearer` | User + profil terbaru dari database, `profileComplete`, `providers` (`password`, `google`). `Cache-Control: no-store` |
| PUT | `/api/auth/profile/setup` | `Authorization: Bearer` + `{ businessName, category, avatarUrl?, isPublic? }` | Lengkapi/ubah profil usaha. Kategori placeholder ditolak |

`GOOGLE_CLIENT_ID` backend harus sama dengan milik frontend, karena `aud` pada `id_token` dicek.

### Keuangan (`/api/finance`)

Semua endpoint butuh `Authorization: Bearer <token>` dan hanya menyentuh data usaha milik token tersebut.

| Method | Endpoint | Body / Query | Fungsi |
|---|---|---|---|
| GET | `/api/finance/records` | `?type=income\|expense&status=draft\|posted&q=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&pageSize=20` (maks 100) | Daftar transaksi + `pagination` + `summary` (`income`, `expense`, `profit` dari transaksi terposting, `draftCount`) untuk periode yang sama |
| GET | `/api/finance/records/:id` | | Satu transaksi |
| POST | `/api/finance/records` | `{ type, amount (>0), description (1–500), status? = "draft" }` | Catat transaksi |
| PATCH | `/api/finance/records/:id` | Sebagian field di atas, mis. `{ "status": "posted" }` | Ubah / posting draf |
| DELETE | `/api/finance/records/:id` | | Hapus transaksi |

### Integrasi iklan (Google Ads & Meta)

Semua endpoint butuh `Authorization: Bearer <token>`, kecuali `callback` (dipanggil Google/Meta). Token iklan dienkripsi AES-256-GCM dan tidak pernah dikirim ke frontend. `:provider` = `google` | `meta`.

| Method | Endpoint | Fungsi |
|---|---|---|
| GET | `/api/integrations` | Status semua provider (terhubung, akun terpilih, mode sandbox, error terakhir) |
| GET | `/api/integrations/:provider/connect` | `{ url }` halaman login Google/Meta, frontend lalu `window.location = url` |
| GET | `/api/integrations/:provider/callback` | Tukar kode OAuth, simpan token, redirect ke `FRONTEND_URL/dashboard/integrations?provider=..&status=connected\|needs_account\|cancelled\|error` |
| GET | `/api/integrations/:provider/accounts` | Daftar akun iklan (dan Halaman Facebook untuk Meta) |
| PUT | `/api/integrations/:provider` | Pilih akun: `{ "accountId": "...", "pageId": "..." }` |
| POST | `/api/integrations/:provider/test` | Panggilan baca untuk membuktikan koneksi bekerja |
| POST | `/api/integrations/:provider/sandbox` | Hubungkan ke akun sandbox tim dari `.env` (untuk akun demo juri) |
| DELETE | `/api/integrations/:provider?revoke=true` | Putuskan koneksi; `revoke=true` juga mencabut izin di Google/Meta |

Error dari provider dikembalikan sebagai `{ ok: false, error, provider, reconnect }`. Kalau `reconnect: true`, tampilkan tombol "Hubungkan ulang".

Setelah menambah model `AdConnection`, jalankan `npx prisma db push`. Variabel yang dibutuhkan ada di `.env.example` bagian *Integrasi iklan*.

## Logging

Semua request dicatat ke stdout (kelihatan di `docker compose logs -f` atau terminal `npm run dev`):

```
[http] 2026-12-23T15:30:00.000Z -> POST /api/umkm/chat ip=127.0.0.1
[chat] masuk ip=127.0.0.1 chars=42 history=0 pesan="Ide usaha modal 2 juta apa ya?"
[chat] selesai provider=opencode replyChars=310
[http] 2026-12-23T15:30:02.100Z <- POST /api/umkm/chat 200 2100ms ip=127.0.0.1
```

- Log `[ai]` muncul kalau model fallback dipakai, `[chat] AI error` kalau provider gagal.
- Set `LOG_CHAT_PREVIEW=false` kalau tidak mau potongan pesan user ikut tercetak.
- Di Docker, log dibatasi rotasi 10 MB x 3 file (`docker-compose.yml`) supaya tidak memenuhi storage STB.
- Lihat log live: `docker compose logs -f api` (atau `docker logs -f jmk-backend`).

## 1. Prasyarat: OpenCode di host

Backend memanggil OpenCode yang jalan di **host yang sama** (laptop atau STB).

```bash
# install (Linux x64 & ARM64)
curl -fsSL https://opencode.ai/v2/install | bash
opencode --version
```

Login pakai API key OpenCode Go yang sama:

- **Cara cepat (copy dari laptop):**
  ```bash
  mkdir -p ~/.local/share/opencode
  scp laptop:~/.local/share/opencode/auth.json ~/.local/share/opencode/auth.json
  chmod 600 ~/.local/share/opencode/auth.json
  ```
  Atau copy isi file lewat USB/SCP. Jangan commit file ini.
- **Atau login langsung di perangkat:** `opencode auth login` → pilih OpenCode Go → paste API key.

Jalankan service OpenCode:

```bash
opencode serve --service   # foreground / untuk testing
# atau
opencode service start
opencode service status
opencode api get /api/info
```

Biar otomatis jalan saat boot (disarankan untuk STB):

```bash
mkdir -p ~/.config/systemd/user
cp deploy/opencode.service ~/.config/systemd/user/opencode.service
systemctl --user daemon-reload
systemctl --user enable --now opencode.service
loginctl enable-linger "$USER"
```

Cek: `opencode service status` harus menampilkan URL `http://127.0.0.1:<port>` dan file
`~/.local/state/opencode/service.json` ada.

## 2. Jalankan backend

Siapkan env:

```bash
cp .env.example .env
```

### Opsi A — Docker Compose (laptop Linux & STB Armbian)

```bash
docker compose up -d --build
docker compose exec api npx prisma db push --skip-generate
docker compose exec api npm run db:seed
docker compose ps
docker compose logs -f
```

`prisma db push` membuat tabel MySQL sesuai `prisma/schema.prisma`, lalu `db:seed` mengisi akun demo
(`admin@jmk.test` / `business@jmk.test`). Jalankan keduanya sekali setelah database baru dibuat.

Cara kerjanya:
- Image `node:22-bookworm-slim` tersedia untuk `amd64` (laptop) dan `arm64` (STB), jadi build lokal jalan di keduanya.
- Container pakai `network_mode: host` supaya bisa mengakses OpenCode di `127.0.0.1` host (termasuk port dinamisnya).
- Container membaca `~/.local/state/opencode/service.json` lewat mount read-only di `/run/opencode`.
- Kalau user Linux/STB kamu bukan UID 1000, sesuaikan `PUID` dan `PGID` di `.env` dengan hasil `id -u` dan `id -g`.

Tes:

```bash
curl http://127.0.0.1:3000/api/health
curl -X POST http://127.0.0.1:3000/api/umkm/chat \
  -H 'content-type: application/json' \
  -d '{"message":"Ide usaha modal 2 juta apa ya? singkat aja"}'
```

Stop: `docker compose down`.

> Catatan: `network_mode: host` didukung di Linux (laptop Linux + Armbian). Kalau pakai Docker Desktop
> Mac/Windows, jalankan backend langsung dengan Node (Opsi B) atau ganti konfigurasi jaringan.

### Opsi B — Node langsung (tanpa Docker)

Butuh Node 20+.

```bash
npm install
npx prisma generate
npx prisma db push
npm run db:seed
npm run dev        # atau: npm start
npm test
```

Default membaca `~/.local/state/opencode/service.json` di home user yang menjalankan Node. Database MySQL
bisa dijalankan lewat `docker compose up -d mysql` dan sesuaikan `DATABASE_URL` di `.env`.

## 3. Deploy ke STB Armbian

Checklist:

```bash
uname -m                 # harus aarch64 (ARM64)
free -h                  # OpenCode service idle ~200-400 MB RAM
docker --version && docker compose version
```

Kalau RAM STB kecil (1 GB), pasang swap/zram dan cukup jalankan satu instance backend + OpenCode service
(hemat: `generate/text` one-shot, bukan session agent).

Langkah:
1. Install OpenCode + login (`auth.json` / `opencode auth login`) + systemd user unit seperti bagian 1.
2. Clone repo (atau copy) ke STB, lalu:
   ```bash
   cp .env.example .env
   docker compose up -d --build
   docker compose exec api npx prisma db push --skip-generate
   docker compose exec api npm run db:seed
   ```
3. Cek `opencode service status`, lalu `curl http://127.0.0.1:3000/api/health`.

### Pakai image GHCR (opsional, tanpa build di STB)

Workflow `.github/workflows/docker.yml` otomatis build image multi-arch (`linux/amd64,linux/arm64`) ke:

```
ghcr.io/junior-teams/jmk-backend:latest
```

Di STB:

```bash
# kalau package masih private:
# echo <GITHUB_TOKEN> | docker login ghcr.io -u <username> --password-stdin
# atau ubah package jadi public di GitHub Packages

# di .env tambahkan:
# IMAGE_NAME=ghcr.io/junior-teams/jmk-backend:latest

docker compose pull
docker compose up -d --no-build
```

Build multi-arch manual dari laptop (kalau perlu):

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -t ghcr.io/junior-teams/jmk-backend:latest --push .
```

## 4. Publik lewat Cloudflare Tunnel

Expose **hanya port backend (3000)**, jangan pernah expose port OpenCode (`~49374`):

```bash
cloudflared tunnel --url http://127.0.0.1:3000
```

- OpenCode tetap listen di `127.0.0.1` (default) — aman dari luar.
- Set `CORS_ORIGIN` di `.env` ke origin frontend (bukan `*`) kalau frontend beda domain.
- Rate limit sudah aktif di `/api/umkm/chat` (default 15 req/menit/IP) untuk melindungi kuota OpenCode Go.
- Bisa tambah Cloudflare Access / auth di layer frontend kalau perlu.

## 5. Pindah ke provider publik (Groq/OpenRouter, dll)

Kalau backend mau dideploy ke VPS/serverless yang tidak ada OpenCode lokal, isi `.env`:

```bash
AI_PROVIDER=openai
OPENAI_COMPAT_BASE_URL=https://api.groq.com/openai/v1
OPENAI_COMPAT_API_KEY=gsk_...
OPENAI_COMPAT_MODEL=llama-3.3-70b-versatile
```

Atau biarkan `AI_PROVIDER=auto`: backend otomatis pakai OpenAI-compatible kalau ketiga env itu terisi,
kalau tidak pakai OpenCode lokal.

`AI_PROVIDER=mock` tersedia untuk development UI tanpa AI sama sekali.

## Troubleshooting

| Gejala | Cek |
|---|---|
| `503` / log `Service OpenCode tidak ditemukan` | Jalankan `opencode serve --service` / `opencode service start`, cek `opencode service status` dan file `~/.local/state/opencode/service.json` |
| Container tidak bisa baca service OpenCode (`EACCES`) | Samakan `PUID`/`PGID` di `.env` dengan `id -u` / `id -g` host |
| OpenCode `429 free usage limit` | Pastikan model `opencode-go` (`OPENCODE_MODEL=deepseek-v4.1-flash-fast`), bukan model gratis `opencode/*` |
| `ModelNotFoundError` / `OpenCode HTTP 404` | Model tidak ada di katalog OpenCode perangkat (beda versi/katalog). Backend otomatis coba `OPENCODE_FALLBACK_MODELS`; update OpenCode (`opencode --version`), cek `opencode models \| grep opencode-go`, atau set `OPENCODE_MODEL` ke model yang tersedia lalu `docker compose up -d` |
| Chat balas "sedang sibuk" | Cek `docker compose logs` / log OpenCode; naikkan `AI_TIMEOUT_MS` kalau koneksi lambat |
| Health check container gagal | Pastikan port 3000 tidak bentrok (`PORT` di `.env`) |
| Prompt aneh tetap lolos | Guardrails berlapis: regex di `src/routes/chat.js`, system prompt, dan `generate/text` tanpa tool akses |
