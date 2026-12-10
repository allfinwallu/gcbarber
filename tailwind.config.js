/** @type {import('tailwindcss').Config} */
// Warna tema memakai variabel CSS (diatur di src/index.css dan diganti lewat menu Tema),
// format "r g b" supaya tetap bisa dipakai dengan transparansi, mis. bg-amber-500/20.
const v = (name) => `rgb(var(${name}) / <alpha-value>)`;
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        barber: {
          gold: '#d4af37',
          dark: '#0a0a0a',
          card: '#141414',
          border: '#262626',
          neon: '#00ff66'
        },
        // aksen tema (menggantikan amber bawaan Tailwind)
        amber: { 100: v('--ac-100'), 300: v('--ac-300'), 400: v('--ac-400'), 500: v('--ac-500'), 600: v('--ac-600') },
        // permukaan tema
        card: v('--c-card'),
        inner: v('--c-inner'),
        line: v('--c-line'),
        gold: v('--c-gold'),
        goldlt: v('--c-goldlt'),
        hfrom: v('--c-hfrom'),
        hto: v('--c-hto'),
        neutral: { 700: v('--c-n700'), 800: v('--c-n800'), 900: v('--c-n900') },
      }
    },
  },
  plugins: [],
}
