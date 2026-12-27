import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { songPackages } from './build/packages.ts'
import { policy } from './build/policy.ts'
import { roomPage } from './build/room-page.ts'

export default defineConfig({
  plugins: [svelte(), tailwindcss(), roomPage()],
  resolve: { alias: songPackages },
  // Tauri shows this address, so another one would be an empty window.
  server: { port: 4420, strictPort: true },
  preview: { port: 4421, strictPort: true, headers: { 'content-security-policy': policy() } },
  // The policy allows no fonts inside a style sheet.
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
})
