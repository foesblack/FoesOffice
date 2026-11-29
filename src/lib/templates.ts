// Template ruang kerja. Isi template DISALIN ke ruang saat ruang dibuat,
// jadi semua instruksi, peran agen, dan contoh tugas bisa diedit per ruang
// tanpa mengubah template atau kode.

export interface TemplateAgent {
  roleKey: string;
  name: string;
  description: string;
  instructions: string;
}

export interface WorkspaceTemplate {
  key: string;
  name: string;
  tagline: string;
  purpose: string;
  instructions: string;
  agents: TemplateAgent[];
  exampleTasks: string[];
}

const REVIEWER_GENERIC: TemplateAgent = {
  roleKey: "reviewer",
  name: "Reviewer",
  description: "Memeriksa hasil agen lain terhadap brief, fakta, dan instruksi ruang.",
  instructions:
    "Periksa hasil yang diteruskan Leader. Tulis daftar temuan (masalah, risiko, bagian yang kurang), beri versi perbaikan bila perlu, dan akhiri dengan kesimpulan: LAYAK atau PERLU REVISI.",
};

export const TEMPLATES: WorkspaceTemplate[] = [
  {
    key: "makefun",
    name: "Make.fun",
    tagline: "Riset bounty dan siapkan entry",
    purpose: "Menyiapkan entry bounty Make.fun: memahami brief, merancang konsep, dan menulis materi entry.",
    instructions:
      "Fokus pada syarat bounty yang tertulis. Tandai syarat yang belum jelas. Semua hasil adalah draf untuk saya; PENGIRIMAN ENTRY ke Make.fun selalu saya lakukan sendiri — jangan pernah menyatakan entry sudah dikirim.",
    agents: [
      {
        roleKey: "peneliti_bounty",
        name: "Peneliti Bounty",
        description: "Membaca brief bounty, merangkum syarat, kriteria penilaian, dan tenggat.",
        instructions:
          "Ekstrak syarat wajib, kriteria penilaian, format pengumpulan, dan tenggat dari bahan. Tandai hal yang ambigu sebagai pertanyaan.",
      },
      {
        roleKey: "perancang_konsep",
        name: "Perancang Konsep",
        description: "Menyusun ide dan rancangan entry yang memenuhi syarat.",
        instructions:
          "Usulkan 1–3 konsep entry. Untuk tiap konsep: ringkasan, cara memenuhi setiap syarat, dan risiko.",
      },
      {
        roleKey: "penulis_entry",
        name: "Penulis Entry",
        description: "Menulis deskripsi, judul, dan teks pendukung entry.",
        instructions: "Tulis teks entry yang ringkas, jelas, dan sesuai format pengumpulan bounty.",
      },
      {
        ...REVIEWER_GENERIC,
        name: "Reviewer Kepatuhan",
        description: "Mencocokkan draf entry dengan setiap syarat bounty.",
      },
    ],
    exampleTasks: [
      "Rangkum syarat dan kriteria penilaian dari brief bounty yang ada di bahan.",
      "Tulis draf deskripsi entry lalu minta reviewer memeriksa kesesuaiannya dengan syarat.",
    ],
  },
  {
    key: "rexlox",
    name: "REXLOX YouTube",
    tagline: "Naskah dan paket upload episode",
    purpose: "Produksi episode REXLOX (Shorts animasi bertema Roblox, vertikal 1080×1920, ±50 detik).",
    instructions:
      "Gaya bahasa santai dan lucu untuk penonton muda Indonesia. Durasi target ±50 detik. Hasil berupa draf; PUBLIKASI ke YouTube selalu saya lakukan sendiri — jangan pernah menyatakan video sudah diunggah atau dipublikasikan.",
    agents: [
      {
        roleKey: "penulis_naskah",
        name: "Penulis Naskah",
        description: "Menulis naskah episode lengkap dengan dialog dan arahan adegan.",
        instructions:
          "Tulis naskah per adegan dengan perkiraan durasi tiap adegan. Pastikan ada hook di 3 detik pertama dan punchline di akhir.",
      },
      {
        roleKey: "storyboard",
        name: "Penyusun Storyboard",
        description: "Mengubah naskah menjadi daftar shot dan kebutuhan aset 2D.",
        instructions: "Buat tabel shot: nomor, durasi, komposisi, karakter, aset yang dibutuhkan.",
      },
      {
        roleKey: "seo_youtube",
        name: "Spesialis Judul & SEO",
        description: "Menyiapkan judul, deskripsi, dan tag untuk upload.",
        instructions: "Usulkan 3 judul (maks 60 karakter), satu deskripsi, dan 10 tag yang relevan.",
      },
      { ...REVIEWER_GENERIC, name: "Reviewer Episode" },
    ],
    exampleTasks: [
      "Tulis naskah episode baru berdurasi 50 detik tentang ibu yang ikut main Roblox.",
      "Buat judul, deskripsi, dan tag untuk episode terbaru, lalu minta reviewer memeriksanya.",
    ],
  },
  {
    key: "clipper",
    name: "Clipper",
    tagline: "Cari momen dan siapkan klip pendek",
    purpose: "Memilih momen terbaik dari video panjang dan menyiapkan klip pendek beserta caption.",
    instructions:
      "Gunakan transkrip atau catatan di bahan. Setiap usulan klip wajib punya timestamp mulai–selesai dan alasan kenapa menarik.",
    agents: [
      {
        roleKey: "pencari_momen",
        name: "Pencari Momen",
        description: "Menemukan momen yang layak dijadikan klip dari transkrip.",
        instructions: "Daftar 3–5 momen terbaik dengan timestamp, durasi, dan alasan.",
      },
      {
        roleKey: "penulis_caption",
        name: "Penulis Caption",
        description: "Menulis hook, caption, dan teks layar untuk tiap klip.",
        instructions: "Untuk tiap klip: hook 1 kalimat, caption, dan 3 hashtag.",
      },
      { ...REVIEWER_GENERIC, name: "Reviewer Klip" },
    ],
    exampleTasks: [
      "Cari 3 momen terbaik dari transkrip di bahan untuk dijadikan Shorts.",
      "Tulis caption untuk klip terpilih lalu minta reviewer memeriksanya.",
    ],
  },
];

// Ruang kosong tetap butuh agen agar Leader bisa bekerja; peran ini generik
// dan bisa diubah atau dihapus dari Pengaturan Ruang.
export const BLANK_TEMPLATE: WorkspaceTemplate = {
  key: "kosong",
  name: "Ruang kosong",
  tagline: "Mulai dari nol, atur sendiri",
  purpose: "",
  instructions: "",
  agents: [
    {
      roleKey: "analis",
      name: "Analis",
      description: "Meneliti, merangkum, dan menyusun temuan dari bahan ruang.",
      instructions: "Kerjakan analisis sesuai instruksi Leader. Sebutkan bahan yang dipakai dan tandai asumsi.",
    },
    {
      roleKey: "penulis",
      name: "Penulis",
      description: "Menulis draf teks, ringkasan, atau dokumen.",
      instructions: "Tulis draf yang jelas dan terstruktur sesuai instruksi Leader.",
    },
    REVIEWER_GENERIC,
  ],
  exampleTasks: [],
};

// Ruang khusus untuk skenario "Mode Demo" Kantor Virtual. Tidak tampil di daftar template.
export const DEMO_OFFICE_TEMPLATE: WorkspaceTemplate = {
  key: "demo_kantor",
  name: "Mode Demo · Kantor",
  tagline: "Skenario demo Kantor Virtual",
  purpose: "[Mode Demo] Contoh alur Leader → Riset → Penulis → laporan. Isi teks simulasi, tanpa API key.",
  instructions: "Ruang demo. Semua hasil adalah simulasi berlabel [DEMO].",
  agents: [
    {
      roleKey: "riset",
      name: "Riset",
      description: "Mengumpulkan fakta dan temuan dari bahan ruang.",
      instructions: "Tulis temuan bernomor beserta sumbernya.",
    },
    {
      roleKey: "penulis",
      name: "Penulis",
      description: "Menyusun laporan dari temuan Riset.",
      instructions: "Susun laporan ringkas: ringkasan, poin utama, rekomendasi.",
    },
    { ...REVIEWER_GENERIC },
  ],
  exampleTasks: [],
};

export function getTemplate(key: string | null | undefined): WorkspaceTemplate | null {
  if (!key) return null;
  if (key === BLANK_TEMPLATE.key) return BLANK_TEMPLATE;
  if (key === DEMO_OFFICE_TEMPLATE.key) return DEMO_OFFICE_TEMPLATE;
  return TEMPLATES.find((t) => t.key === key) ?? null;
}
