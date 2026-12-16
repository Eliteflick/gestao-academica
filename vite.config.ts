import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
// base relativa: funciona em qualquer nome de repositório no GitHub Pages
export default defineConfig({ base: './', plugins: [react(), tailwind()] })
