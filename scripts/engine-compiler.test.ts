import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  compilerCandidates,
  hashedInputs,
  implementationHash,
  joltCommit,
} from './engine-compiler.ts'

const text = (value: string) => new TextEncoder().encode(value)

describe('implementationHash', () => {
  it("hashes each path, a zero, its bytes, then the physics engine's commit, as build.rs does", () => {
    const files: Record<string, string> = { 'src/a.rs': 'fn a() {}', '../math/rust/b.rs': 'b' }
    const expected = createHash('sha256')
      .update(text('src/a.rs\0fn a() {}../math/rust/b.rs\0bjolt'))
      .digest('hex')
    expect(
      implementationHash(['src/a.rs', '../math/rust/b.rs'], path => text(files[path]), 'jolt'),
    ).toBe(expected)
  })

  it('moves with one byte of one source', () => {
    const hash = (body: string) => implementationHash(['src/a.rs'], () => text(body), 'jolt')
    expect(hash('fn a() {}')).not.toBe(hash('fn a() { }'))
  })
})

describe('hashedInputs', () => {
  it('keeps the files of --build-inputs, the crate folders and blank lines left out', () => {
    expect(hashedInputs('./\n../math/rust/\n../../.cargo/config.toml\nsrc/lib.rs\n\n')).toEqual([
      '../../.cargo/config.toml',
      'src/lib.rs',
    ])
  })
})

describe('compilerCandidates', () => {
  it('takes the named file alone, else the checkout then a local engine repository', () => {
    expect(compilerCandidates('/x/c.wasm', '/repo')).toEqual(['/x/c.wasm'])
    const found = compilerCandidates(undefined, '/repo')
    expect(found).toHaveLength(2)
    expect(found[1]).toBe('/repo/packages/sdk-browser/src/compiler/trillion3d-compiler.wasm')
    expect(compilerCandidates(undefined, 'https://example.com/engine.git')).toHaveLength(1)
  })
})

describe('joltCommit', () => {
  it('is the one the physics library records when its sources are not fetched', () => {
    const library = mkdtempSync(join(tmpdir(), 'physics-library-'))
    onTestFinished(() => rmSync(library, { recursive: true }))
    const git = (...args: string[]) => execFileSync('git', ['-C', library, ...args])
    const recorded = '6a985659a781c5a196b8f34a8394b2ccf6a9e1cc'
    git('init', '--quiet')
    git('update-index', '--add', '--cacheinfo', `160000,${recorded},JoltPhysics`)
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'library')
    expect(joltCommit(library)).toBe(recorded)
  })
})
