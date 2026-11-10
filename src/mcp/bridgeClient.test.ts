// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** A socket that never reaches anything: the test closes it as a missing bridge would. */
class FakeSocket {
  static readonly OPEN = 1
  static made: FakeSocket[] = []
  readyState = 0
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  constructor(readonly url: string) {
    FakeSocket.made.push(this)
  }
  send() {}
  close() {
    this.closed = true
  }
}

const KEY = 't3d-editor.bridge'

/** The client of the visit under way, let go after each test. */
let client: typeof import('./bridgeClient') | null = null

/**
 * A visit to the page served from `href` — this machine's, or the published site —, its modules
 * loaded anew: the client reads the stored choice once a visit.
 */
async function visit(href: string) {
  vi.stubGlobal('location', new URL(href))
  vi.resetModules()
  client = await import('./bridgeClient')
  const { useEditorStore } = await import('@/stores/editor')
  return { ...client, useEditorStore }
}

beforeEach(() => {
  localStorage.clear()
  FakeSocket.made = []
  vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
  client?.stopBridgeClient()
  client = null
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('whether the page looks for the bridge', () => {
  const LOCAL = 'http://localhost:5199/'
  const SITE = 'https://www.trillion3d.com/editor/'
  const PORT = '?bridgePort=5298'

  // The person's choice wins everywhere; without one, a local page or a named port looks.
  it.each([
    [LOCAL, null, true],
    [LOCAL + PORT, null, true],
    [LOCAL, 'on', true],
    [LOCAL + PORT, 'on', true],
    [LOCAL, 'off', false],
    [LOCAL + PORT, 'off', false],
    [SITE, null, false],
    [SITE + PORT, null, true],
    [SITE, 'on', true],
    [SITE + PORT, 'on', true],
    [SITE, 'off', false],
    [SITE + PORT, 'off', false],
  ])('%s, choice %s: looks %s', async (href, stored, wanted) => {
    if (stored) localStorage.setItem(KEY, stored)
    const { bridgeWanted } = await visit(href)
    expect(bridgeWanted()).toBe(wanted)
  })

  it('keeps the choice in this browser, off included', async () => {
    const { setBridgeWanted } = await visit('http://localhost:5199/')
    setBridgeWanted(false)
    expect(localStorage.getItem(KEY)).toBe('off')
    setBridgeWanted(true)
    expect(localStorage.getItem(KEY)).toBe('on')
  })

  it('holds the choice for the visit when the browser refuses to keep it', async () => {
    const { bridgeWanted, setBridgeWanted } = await visit('http://localhost:5199/')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    setBridgeWanted(false)
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(bridgeWanted()).toBe(false)
  })
})

describe('turning the search off and on', () => {
  it('stops at once: the socket closed, no retry, nothing on focus', async () => {
    const { setBridgeWanted, startBridgeClient, useEditorStore } =
      await visit('http://localhost:5199/')
    vi.useFakeTimers()
    startBridgeClient()
    expect(FakeSocket.made).toHaveLength(1)

    // No bridge: the socket closes and a retry waits.
    FakeSocket.made[0]?.onclose?.({ code: 1006 })
    expect(vi.getTimerCount()).toBe(1)

    setBridgeWanted(false)
    // jsdom tells other tabs of the stored choice on a timer of its own, at once.
    vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(useEditorStore.getState().bridge).toBe('disabled')

    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.made).toHaveLength(1)
  })

  it('closes a socket still open', async () => {
    const { setBridgeWanted, startBridgeClient } = await visit('http://localhost:5199/')
    startBridgeClient()
    setBridgeWanted(false)
    expect(FakeSocket.made[0]?.closed).toBe(true)
  })

  it('looks at once when turned on, even on the published site', async () => {
    const { setBridgeWanted, startBridgeClient, useEditorStore } = await visit(
      'https://www.trillion3d.com/editor/',
    )
    startBridgeClient()
    expect(FakeSocket.made).toHaveLength(0)
    expect(useEditorStore.getState().bridge).toBe('disabled')

    setBridgeWanted(true)
    expect(FakeSocket.made).toHaveLength(1)
    expect(useEditorStore.getState().bridge).toBe('connecting')
  })

  it('stays off on a local page once turned off, from the next visit on', async () => {
    localStorage.setItem(KEY, 'off')
    const { startBridgeClient, useEditorStore } = await visit('http://localhost:5199/')
    startBridgeClient()
    expect(FakeSocket.made).toHaveLength(0)
    expect(useEditorStore.getState().bridge).toBe('disabled')
  })
})
