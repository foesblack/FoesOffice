export const THEME_KEY = "rk-tema";

/**
 * Dijalankan di <head> sebelum halaman tampil agar tidak ada kilatan tema salah.
 * Menulis data-theme (terang/gelap yang berlaku) dan data-tema (pilihan pengguna) di <html>.
 */
export const THEME_SCRIPT = `(function(){var r=document.documentElement,p='sistem';try{p=localStorage.getItem('${THEME_KEY}')||'sistem'}catch(e){}if(p!=='terang'&&p!=='gelap')p='sistem';var d=p==='gelap'||(p==='sistem'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);r.setAttribute('data-theme',d?'dark':'light');r.setAttribute('data-tema',p);})();`;

