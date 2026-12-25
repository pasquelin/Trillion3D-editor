import { execFileSync } from 'node:child_process'
import { relative } from 'node:path'
import { expect, it } from 'vitest'
import { ENGINE_SCRATCH, ROOT } from './engine.ts'

it('keeps the scratch files of a light tree in it, in no folder that is a link there', () => {
  const [folder = ''] = relative(ROOT, ENGINE_SCRATCH).split('/')
  // The links of a light tree: `AGENTS.md`, Sub-agents.
  expect(['..', '', 'node_modules', '.engine', '.engine-types', 'public']).not.toContain(folder)
  const ignored = execFileSync('git', ['check-ignore', `${folder}/a-file`], { cwd: ROOT })
  expect(ignored.toString().trim()).toBe(`${folder}/a-file`)
})
