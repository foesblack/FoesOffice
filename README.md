# Foes Office

Dashboard privat: ruang kerja dinamis dengan satu **Leader AI** sebagai kontak utama.

## Menjalankan

```bash
npm install
npm run build
npm start            # http://localhost:3000
```

- **Mode DEMO**: dipakai otomatis bila `ANTHROPIC_API_KEY` kosong. Alur orkestrasi berjalan sungguhan
  (rencana → validasi → agen berurutan → penerusan hasil → ringkasan), tetapi teksnya simulasi dan berlabel `[DEMO]`.
- **Mode LIVE**: isi `ANTHROPIC_API_KEY` (lihat `.env.example`). Model bawaan `claude-opus-5-5`, bisa diganti dengan `ANTHROPIC_MODEL`.
- Data tersimpan di SQLite `data/ruang-kerja.db` (ubah dengan `DATABASE_PATH`).

## Mencoba Mode Demo (tanpa API key)

Mode Demo tidak butuh kredensial apa pun. Selama `ANTHROPIC_API_KEY` kosong, semua tugas berjalan dalam mode demo
(isi teks simulasi berlabel `[DEMO]`); skenario **▶ Mode Demo** di Kantor selalu memakai mode demo.

1. Pastikan tidak ada API key: jangan buat `.env`/`.env.local`, atau salin `.env.example` dan biarkan `ANTHROPIC_API_KEY=` kosong.
   ```bash
   cp .env.example .env.local
   ```
2. Pasang, build, dan jalankan:
   ```bash
   npm install
   npm run build
   npm start
   ```
3. Buka `http://localhost:3000`. Label **DEMO** di sidebar (desktop) atau header (HP) menandakan mode demo aktif.
4. Buat ruang lewat **+ Ruang Kerja** (template atau ruang kosong), lalu buka **Kantor** dan tekan **▶ Mode Demo**.
   Anda akan melihat Leader → Riset → Penulis → laporan. Ketuk avatar untuk membuka hasilnya.
5. Buka **Chat** (HP) atau **Percakapan Agen** (Kantor) untuk membaca instruksi dan hasil yang dikirim antaragen.
6. Untuk tugas biasa, tulis brief ke Leader di Chat. Tambahkan kata “reviewer” agar hasil diteruskan ke Reviewer.

Data demo tersimpan di `data/ruang-kerja.db` (tidak ikut Git). Hapus file itu untuk mulai dari awal.

## Cara kerja

- **Ruang kerja** dibuat dari dashboard (“+ Ruang Kerja”): template Make.fun, REXLOX YouTube, Clipper, atau ruang kosong.
  Isi template disalin ke ruang, jadi nama, tujuan, instruksi, agen, contoh tugas, dan bahan bisa diedit per ruang. Ruang bisa diarsipkan dan dipulihkan.
- **Leader** sama untuk seluruh dashboard (`src/lib/prompts.ts`), tetapi konteks setiap tugas dibangun hanya dari ruang tugas itu
  (`buildContext` di `src/lib/orchestrator.ts`). Trigger database menolak pesan/eksekusi/langkah yang `workspace_id`-nya tidak cocok.
- **Backend memvalidasi rencana Leader** (`src/lib/plan.ts`): peran harus ada di ruang aktif, maksimal 5 langkah,
  dan hasil hanya bisa diteruskan dari langkah sebelumnya. Agen tidak punya alat untuk memanggil agen lain; hanya orkestrator yang menjalankan langkah.
- Langkah gagal bisa dicoba ulang dari tahap itu lewat panel **Aktivitas Agen**.
- Pengiriman entry Make.fun dan publikasi YouTube tidak pernah dilakukan sistem; Leader dan agen hanya menyiapkan draf.

## Tampilan HP & tema

- Di layar ≤ 760 px: header (ruang aktif, avatar Leader, status koneksi, menu ⋯) dan navigasi bawah **Ruang · Chat · Kantor · Tugas**.
  Membuka ruang langsung ke Chat dengan tugas terakhirnya; ruang & tugas aktif tetap saat pindah Chat ↔ Kantor (juga setelah reload).
- Chat satu kolom dari pesan yang tercatat di backend, warna per agen, waktu WIB, filter **Semua / Saya & Leader / Antaragen**,
  label Demo, dan tombol **Pesan baru** saat Anda sedang membaca pesan lama. Kolom tulis selalu mengirim ke Leader.
- Keyboard HP: viewport `interactive-widget=resizes-content` + `visualViewport`; navigasi disembunyikan saat mengetik. Safe area diperhitungkan.
- Tema **Ikuti sistem / Terang / Gelap** di menu ⋯ (default Ikuti sistem), disimpan di browser dan diterapkan sebelum halaman tampil,
  termasuk chat, Kantor Virtual (palet Phaser sendiri), pop-up, formulir, dan navigasi.

## Kantor Virtual

Tombol **Kantor** di kolom ruang menampilkan kantor isometrik (Phaser 4, grafis orisinal tanpa aset) untuk ruang aktif.

- Avatar Leader dan semua agen ruang itu, termasuk ruang yang Anda buat sendiri.
- Animasi dipicu **hanya** oleh kejadian backend (`task_events`): tugas dimulai, rencana siap, langkah mulai/selesai/gagal,
  serah terima hasil, butuh info, gagal, laporan siap.
- Saat dibuka atau di-reload, kantor membaca status terkini (`GET /api/workspaces/:id/office`) tanpa memutar ulang animasi
  dan tanpa memulai pekerjaan.
- **▶ Mode Demo** menjalankan skenario berlabel Leader → Riset → Penulis → laporan di ruang “Mode Demo · Kantor”, selalu tanpa API key.
- Ketuk avatar (atau daftar Tim) untuk membuka hasilnya; ketuk Leader untuk laporan. Chat Leader dan Aktivitas Agen tetap tersedia.
- Panel **Percakapan Agen** di halaman kantor menampilkan pesan Anda ↔ Leader ↔ agen untuk tugas aktif, urut pengiriman:
  instruksi, bahan yang diteruskan, hasil, dan laporan. Isinya dicatat orkestrator saat pesan dikirim (`agent_messages`),
  dari objek yang sama dengan yang diterima agen. Panel diperbarui otomatis, menyorot pesan yang sedang dianimasikan,
  dan memfilter ke avatar yang diketuk. Di HP, buka lewat tombol “Percakapan Agen”. Pesan simulasi berlabel Demo;
  langkah lama yang hanya punya status ditampilkan sebagai status.
- Skema database naik ke versi 3 lewat migrasi yang mempertahankan data lama.

## Uji

```bash
npm run lint
npm run typecheck
npm test             # validasi rencana + isolasi konteks antar-ruang
npm run build
npm run test:e2e     # alur lengkap lewat browser di mode demo (butuh Playwright + Chromium)
npm run test:e2e:kantor  # Kantor Virtual di desktop dan HP, mode demo
npm run test:e2e:hp      # HP 360/390 px, tema terang/gelap, keyboard, reload, desktop
```

Kait uji khusus demo: pesan yang mengandung `#uji-gagal` membuat langkah terakhir gagal pada percobaan pertama.
