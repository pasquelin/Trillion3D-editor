import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { freshPlayer } from './scripts/fresh-player.ts'
import { languagePages } from './scripts/language-pages.ts'
import { EDITOR_PORT, portNumber } from './src/mcp/protocol.ts'

/**
 * Cross-origin isolation: the engine's physics runs on several threads only on an isolated page
 * (SharedArrayBuffer); without it, it runs on one worker, silently. `credentialless` keeps
 * cross-origin images loadable without CORP headers, as the Trillion3D site does.
 */
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}

/** `T3D_PORT` moves the dev server and the preview alike. */
const EDITOR_SERVER_PORT = portNumber(process.env.T3D_PORT, EDITOR_PORT)

export default defineConfig({
  plugins: [react(), tailwindcss(), freshPlayer(), languagePages()],
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: { port: EDITOR_SERVER_PORT, strictPort: true, headers: ISOLATION },
  preview: { port: EDITOR_SERVER_PORT, strictPort: true, headers: ISOLATION },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    // `i18n.ts` reads a language's sections one file at a time: one chunk per language, one
    // request. The engine's field words stay apart, fetched only for the forms that draw them.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: id => /\/src\/i18n\/(\w+)\/(?!engineFields\.)\w+\.json$/.exec(id)?.[1] ?? null,
            },
          ],
        },
      },
    },
  },
  test: {
    // The engine checkout carries its own tests, run in its own repository.
    exclude: [...configDefaults.exclude, '.engine/**', '.engine-types/**', '.worktrees/**'],
    // A stylesheet read as text stays text, as ADS's config has it: served empty, the guards that
    // read it would pass on nothing.
    css: { include: [/\.css\?raw$/] },
    setupFiles: ['src/testing/language-fixtures.ts'],
  },
})
