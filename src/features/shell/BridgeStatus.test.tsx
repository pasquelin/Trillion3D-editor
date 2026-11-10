// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { onAction, registerActions, runAction, type ActionEvent } from '@/core/actions/registry'
import { SETTINGS_ACTIONS } from '@/features/settings/actions'
import { descriptorAt } from '@/features/settings/registry'
import { startBridgeClient, stopBridgeClient } from '@/mcp/bridgeClient'
import { useEditorStore } from '@/stores/editor'
import { act, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { BridgeStatus } from './BridgeStatus'

/** No bridge listens in a test: a socket that never opens, so nothing reaches a real one. */
class SilentSocket {
  static readonly OPEN = 1
  readyState = 0
  onopen = null
  onmessage = null
  onclose = null
  send() {}
  close() {}
}

const KEY = 't3d-editor.bridge'
const face = () => screen.getByRole('button', { name: /connexion IA/ })
const toggle = () => screen.getByRole('menuitemcheckbox', { name: 'Connecter Claude' })

beforeAll(() => registerActions(SETTINGS_ACTIONS))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('WebSocket', SilentSocket)
})

afterEach(() => {
  stopBridgeClient()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('the AI status in the status line', () => {
  it('stays hidden on the published site while nobody chose', () => {
    vi.stubGlobal('location', new URL('https://www.trillion3d.com/editor/'))
    act(() => startBridgeClient())
    const { container } = render(<BridgeStatus />)
    expect(container.childElementCount).toBe(0)
  })

  it('turns the search off through the setting’s own action, and stays to turn it on again', async () => {
    act(() => startBridgeClient())
    const ran: ActionEvent[] = []
    const off = onAction(event => void ran.push(event))
    render(<BridgeStatus />)

    await userEvent.click(face())
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(toggle().getAttribute('data-tooltip-content')).toMatch(/^Coché, l’éditeur cherche/)

    await userEvent.click(toggle())
    await waitFor(() => expect(useEditorStore.getState().bridge).toBe('disabled'))
    off()

    expect(ran.map(event => [event.name, event.result])).toEqual([
      ['editor.setSetting', { ok: true, data: { path: 'mcp.connect', value: false } }],
    ])
    expect(localStorage.getItem(KEY)).toBe('off')
    expect(face().textContent).toContain('IA : pont coupé')
    expect(toggle().getAttribute('aria-checked')).toBe('false')

    await userEvent.click(toggle())
    await waitFor(() => expect(useEditorStore.getState().bridge).toBe('connecting'))
    expect(localStorage.getItem(KEY)).toBe('on')
  })

  it('follows the line of Settings, the same choice', async () => {
    act(() => startBridgeClient())
    render(<BridgeStatus />)
    await userEvent.click(face())

    await act(async () => {
      await runAction('editor.setSetting', { path: 'mcp.connect', value: false }, 'mcp')
    })
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(descriptorAt('mcp.connect')?.source.fallback).toBe(true)
  })
})
