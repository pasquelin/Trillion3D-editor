import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { compilerCandidates, hashedInputs, implementationHash } from './engine-compiler.ts'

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
