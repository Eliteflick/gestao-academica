import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
// base relativa: funciona em qualquer nome de repositório no GitHub Pages
// duas páginas: a vitrine (/) e o sistema de gestão (/sistema/)
export default defineConfig({
  base: './',
  plugins: [react(), tailwind()],
  build: { rollupOptions: { input: { vitrine: 'index.html', sistema: 'sistema/index.html' } } },
})
