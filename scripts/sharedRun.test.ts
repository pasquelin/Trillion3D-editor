import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import isolatedConfig from '../vite.config.ts'
import sharedConfig from '../vitest.config.shared.ts'

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')

it('runs the CI at a pull request to `develop` and at a merge into it', () => {
  const workflow = read('.github/workflows/quality.yml')
  expect(workflow.match(/^ {4}branches: \[develop, main\]$/gm)).toHaveLength(2)
  expect(workflow).toContain("cancel-in-progress: ${{ github.ref != 'refs/heads/develop' }}")
})

it('leaves the CI every file, each isolated', () => {
  // `as`: the file is this repository's own `package.json`.
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
  expect(read('.github/workflows/quality.yml')).toMatch(/^\s+- run: pnpm test$/m)
  expect(scripts.test).toBe('vitest run')
  expect(isolatedConfig.test).not.toHaveProperty('isolate')
  expect(isolatedConfig.test).not.toHaveProperty('projects')
  expect(isolatedConfig.test?.setupFiles).toEqual(['src/testing/language-fixtures.ts'])
})

it('isolates in the local run the files with a DOM, and no other', () => {
  const [shared, isolated] = sharedConfig.test?.projects ?? []
  expect(sharedConfig.test?.projects).toHaveLength(2)
  if (typeof shared !== 'object' || typeof isolated !== 'object') throw new Error('not inline')
  if (!('test' in shared) || !('test' in isolated)) throw new Error('not a project')
  const alone = isolated.test?.include ?? []
  expect(shared.test).toMatchObject({ isolate: false, exclude: alone })
  expect(alone.length).toBeGreaterThan(0)
  // `[ ]`: written with a plain space, vitest would read this very line as asking for jsdom.
  for (const path of alone) expect(read(path), path).toMatch(/@vitest-environment[ ]jsdom/)
})
