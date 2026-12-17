import { describe, expect, it } from 'vitest'
import { admitsCompile, admitsEditor, admitsHttp, corsHeaders, editorOrigins } from './access.ts'
import { insidePath } from './compile.ts'
import { noEditor } from './hub.ts'
import { originFlags, readConfig } from './http.ts'
import { CALL_TIMEOUT_MS } from '../src/mcp/protocol.ts'

const PORT = 5198
const ORIGINS = editorOrigins(undefined)

describe('admitsHttp', () => {
  it('serves a command-line client on the loopback', () => {
    expect(admitsHttp({ host: '127.0.0.1:5198' }, PORT, null)).toBe('granted')
  })

  it('refuses a rebound host name and a foreign page', () => {
    expect(admitsHttp({ host: 'evil.example:5198' }, PORT, null)).toBe('badHost')
    expect(admitsHttp({ host: 'localhost:5198', origin: 'https://evil.example' }, PORT, null)).toBe(
      'badOrigin',
    )
  })

  it('asks for the token only when one is set', () => {
    expect(admitsHttp({ host: 'localhost:5198' }, PORT, 'secret')).toBe('badToken')
    expect(
      admitsHttp({ host: 'localhost:5198', authorization: 'Bearer secret' }, PORT, 'secret'),
    ).toBe('granted')
  })
})

describe('admitsEditor', () => {
  it('lets in the editor page only', () => {
    expect(
      admitsEditor({ host: '127.0.0.1:5198', origin: 'http://localhost:5199' }, PORT, ORIGINS),
    ).toBe('granted')
    expect(
      admitsEditor({ host: '127.0.0.1:5198', origin: 'http://localhost:3000' }, PORT, ORIGINS),
    ).toBe('badOrigin')
    expect(admitsEditor({ host: '127.0.0.1:5198' }, PORT, ORIGINS)).toBe('badOrigin')
  })

  it('adds the origins of T3D_EDITOR_ORIGINS', () => {
    expect(editorOrigins('http://localhost:4173/, http://127.0.0.1:4173')).toContain(
      'http://localhost:4173',
    )
  })

  it('lets in the dev server where T3D_PORT moved it, and sends agents there', () => {
    const config = readConfig({ T3D_PORT: '5300' }, null)
    expect(config.editorOrigins).toEqual(['http://localhost:5300', 'http://127.0.0.1:5300'])
    expect(config.editorUrl).toBe('http://localhost:5300')
    expect(noEditor(config.editorUrl, config.editorIsDevServer)).toContain('pnpm dev')
    expect(readConfig({ T3D_PORT: '70000' }, null).editorUrl).toBe('http://localhost:5199')
    const local = readConfig({}, null, ['--origin', 'http://localhost:3000'])
    expect(noEditor(local.editorUrl, local.editorIsDevServer)).not.toContain('pnpm dev')
  })

  it('lets in the site the editor is published on, and that site only', () => {
    const origins = editorOrigins(undefined, ['https://example.com/editeur/', 'not an address'])
    expect(origins).toEqual([
      'http://localhost:5199',
      'http://127.0.0.1:5199',
      'https://example.com',
    ])
    const page = (origin: string) => ({ host: '127.0.0.1:5198', origin })
    expect(admitsEditor(page('https://example.com'), PORT, origins)).toBe('granted')
    expect(admitsEditor(page('https://other.example'), PORT, origins)).toBe('badOrigin')
  })
})

describe('originFlags', () => {
  it('reads --origin in both spellings, and the site becomes where agents are sent', () => {
    const argv = ['--stdio', '--origin', 'https://example.com/editeur/', '--origin=https://b.fr']
    expect(originFlags(argv)).toEqual(['https://example.com/editeur/', 'https://b.fr'])
    const config = readConfig({}, null, argv)
    expect(config.editorUrl).toBe('https://example.com/editeur/')
    expect(config.editorOrigins).toContain('https://b.fr')
    expect(readConfig({}, null).editorUrl).toBe('http://localhost:5199')
  })
})

describe('readConfig', () => {
  // Under the default, the waits the editor holds open (task.wait, compile.wait…) were cut off.
  it('lets T3D_CALL_TIMEOUT_MS raise the call timeout, never lower it', () => {
    expect(readConfig({ T3D_CALL_TIMEOUT_MS: '30000' }, null).timeoutMs).toBe(CALL_TIMEOUT_MS)
    expect(readConfig({ T3D_CALL_TIMEOUT_MS: '90000' }, null).timeoutMs).toBe(90_000)
  })

  // What the start says: the value asked, read once, by the same rule as the one kept.
  it('keeps the timeout asked under the least, and only then', () => {
    expect(readConfig({ T3D_CALL_TIMEOUT_MS: '30000' }, null).raisedTimeoutMs).toBe(30_000)
    expect(readConfig({ T3D_CALL_TIMEOUT_MS: '90000' }, null).raisedTimeoutMs).toBeNull()
    expect(readConfig({ T3D_CALL_TIMEOUT_MS: 'soon' }, null).raisedTimeoutMs).toBeNull()
    expect(readConfig({}, null).raisedTimeoutMs).toBeNull()
  })
})

describe('admitsCompile', () => {
  it('needs the session of the connected page', () => {
    const headers = {
      host: '127.0.0.1:5198',
      origin: 'http://localhost:5199',
      authorization: 'Bearer abc',
    }
    expect(admitsCompile(headers, PORT, ORIGINS, 'abc')).toBe('granted')
    expect(admitsCompile(headers, PORT, ORIGINS, 'other')).toBe('badToken')
    expect(admitsCompile(headers, PORT, ORIGINS, null)).toBe('badToken')
  })

  it('answers CORS for the editor only', () => {
    expect(
      corsHeaders({ origin: 'http://localhost:5199' }, ORIGINS)['access-control-allow-origin'],
    ).toBe('http://localhost:5199')
    expect(corsHeaders({ origin: 'https://evil.example' }, ORIGINS)).toEqual({})
  })
})

describe('insidePath', () => {
  it('keeps an upload inside its folder', () => {
    expect(insidePath('/tmp/job', 'textures/a.png')).toBe('/tmp/job/textures/a.png')
    expect(insidePath('/tmp/job', '../evil')).toBeNull()
    expect(insidePath('/tmp/job', 'a//b')).toBeNull()
    expect(insidePath('/tmp/job', 'C:\\x')).toBeNull()
  })
})
