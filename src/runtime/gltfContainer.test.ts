import { describe, expect, it } from 'vitest'
import { withGltfJson } from './gltfContainer'

const encoded = (text: string) => new TextEncoder().encode(text)
const decoded = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe("a .gltf's JSON written back", () => {
  const renamed = (json: Record<string, unknown>) => ({ ...json, scene: 1 })

  it('keeps the indent the file had: four spaces, a tab, and its last new line', () => {
    const four = `${JSON.stringify({ asset: { version: '2.0' } }, null, 4)}\n`
    const tab = JSON.stringify({ asset: { version: '2.0' } }, null, '\t')

    expect(decoded(withGltfJson(encoded(four), renamed))).toBe(
      `${JSON.stringify({ asset: { version: '2.0' }, scene: 1 }, null, 4)}\n`,
    )
    expect(decoded(withGltfJson(encoded(tab), renamed))).toBe(
      JSON.stringify({ asset: { version: '2.0' }, scene: 1 }, null, '\t'),
    )
  })

  it('keeps its byte order mark and its Windows line endings', () => {
    const crlf = `\uFEFF${JSON.stringify({ asset: { version: '2.0' } }, null, 2).replaceAll('\n', '\r\n')}\r\n`
    const bytes = encoded(crlf)

    const out = withGltfJson(bytes, renamed)

    const expected = `\uFEFF${JSON.stringify({ asset: { version: '2.0' }, scene: 1 }, null, 2).replaceAll('\n', '\r\n')}\r\n`
    expect([...out.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(out)).toBe(expected)
  })

  it('keeps a file on one line on one line', () => {
    const line = JSON.stringify({ asset: { version: '2.0' } })

    expect(decoded(withGltfJson(encoded(line), renamed))).toBe(
      JSON.stringify({ asset: { version: '2.0' }, scene: 1 }),
    )
  })

  it('writes a change made in place on the JSON it was given', () => {
    const line = JSON.stringify({ asset: { version: '2.0' } })

    const out = withGltfJson(encoded(line), json => {
      json.scene = 2
      return json
    })

    expect(JSON.parse(decoded(out))).toEqual({ asset: { version: '2.0' }, scene: 2 })
  })
})
