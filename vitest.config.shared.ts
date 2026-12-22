import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import base from './vite.config.ts'

/**
 * The local run (`pnpm test:fast`): the files without DOM share their workers, each started as if
 * new (`src/testing/sharedWorker-fixtures.ts`). The files that ask for jsdom keep a worker each.
 * `vite.config.ts`, which the CI runs, knows nothing of this and isolates every file.
 */
const ROOT = fileURLToPath(new URL('.', import.meta.url))

const domFiles = globSync('{src,scripts,bridge}/**/*.test.{ts,tsx}', { cwd: ROOT })
  .filter(path => /@vitest-environment\s+jsdom/.test(readFileSync(`${ROOT}${path}`, 'utf8')))
  .sort()

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [
      {
        test: {
          name: 'shared',
          isolate: false,
          exclude: domFiles,
          setupFiles: ['src/testing/sharedWorker-fixtures.ts'],
        },
      },
      { test: { name: 'isolated', include: domFiles } },
    ],
  },
})
