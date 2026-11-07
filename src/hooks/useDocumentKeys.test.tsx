// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CommandId, CommandScope } from '@shared/domain/command'
import { defineAction, onAction, registerActions } from '@/core/actions/registry'
import { COMMAND_REGISTRY } from '@shared/domain/command'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { reachesVerbPageWide, verbOfCommand } from '@/features/shell/frontVerbs'
import { menuRows, MENUS } from '@/features/shell/menus'
import { useGlobalShortcuts } from '@/features/shell/useGlobalShortcuts'
import { IS_MAC } from '@/helpers/platform'
import { renderHook } from '@/testing/library-fixtures'
import { useDocumentKeys, type DocumentKeys } from './useDocumentKeys'

/** A document's key is one road to one answer, whichever surface hears it. */

const PATH = 'Maps/a.json'
const ran = vi.fn((_input: unknown) => undefined)
const heard: string[] = []

const stand = (name: string) =>
  defineAction({
    name,
    title: 'actions.level.save',
    description: 'Stands for a document’s own action.',
    input: z.object({ path: z.string() }),
    risk: 'edit',
    run: input => ran(input),
  })

beforeAll(() => {
  registerActions([stand('kind.undo'), stand('kind.save'), stand('kind.duplicate')])
  onAction(event => heard.push(`${event.name} ${event.source}`))
})

beforeEach(() => {
  vi.clearAllMocks()
  heard.length = 0
  useFrontDocument.setState({ id: documentId('inputMap', PATH) })
})

/** The two listeners a page has, and the keys of the tab in front. */
function mount(scopes: readonly CommandScope[], keys: DocumentKeys) {
  const page = renderHook(() => useGlobalShortcuts())
  const tab = renderHook(() => useDocumentKeys(true, PATH, scopes, keys))
  return () => {
    tab.unmount()
    page.unmount()
  }
}

/** A chord with ⌘, or Ctrl where ⌘ is not the command key. */
const press = (code: string, target: EventTarget = document.body) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      code,
      metaKey: IS_MAC,
      ctrlKey: !IS_MAC,
      bubbles: true,
      cancelable: true,
    }),
  )

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('a document’s keys', () => {
  const SCENE: readonly CommandScope[] = ['global', 'scene']

  it('run its action once, by its menu row, for a key that names a verb', async () => {
    const unmount = mount(SCENE, { 'scene.undo': { action: 'kind.undo' } })

    press('KeyZ')
    await flush()

    expect(heard).toEqual(['kind.undo menu'])
    unmount()
  })

  it('leave ⌘Z to a field it is pressed in', async () => {
    const unmount = mount(SCENE, { 'scene.undo': { action: 'kind.undo' } })
    const field = document.body.appendChild(document.createElement('input'))

    press('KeyZ', field)
    await flush()

    expect(heard).toEqual([])
    field.remove()
    unmount()
  })

  // A key the page-wide listener does not hear stays the document's, and it runs once.
  it('hear a scope of their own, ahead of the same chord on the level', async () => {
    const unmount = mount(['gui', 'global', 'scene'], {
      'gui.undo': { action: 'kind.undo' },
      'scene.duplicate': { action: 'kind.duplicate' },
    })

    press('KeyZ')
    press('KeyD')
    await flush()

    expect(heard).toEqual(['kind.undo shortcut', 'kind.duplicate menu'])
    unmount()
  })
})

describe('the verbs of the keymap', () => {
  it('read a verb off a command’s id, in any scope, and saving off the keymap’s own', () => {
    const cases: [CommandId, string | null][] = [
      ['scene.undo', 'undo'],
      ['gui.undo', 'undo'],
      ['sequencer.delete', 'delete'],
      ['level.save', 'save'],
      ['level.saveAs', null],
      ['sequencer.play', null],
    ]
    for (const [command, verb] of cases) expect(verbOfCommand(command)).toBe(verb)
  })

  // What lets a document drop its listener: the row is the road, so it must exist and say so.
  it('that the page-wide listener hears each have the menu row that runs the verb', () => {
    const rows = MENUS.flatMap(menuRows)
    const heardPageWide = COMMAND_REGISTRY.filter(one => reachesVerbPageWide(one.id))

    expect(heardPageWide.length).toBeGreaterThan(5)
    for (const { id } of heardPageWide) {
      const row = rows.find(entry => 'binding' in entry && entry.binding === id)
      expect(row && 'front' in row ? row.front : null, id).toBe(verbOfCommand(id))
    }
  })
})
