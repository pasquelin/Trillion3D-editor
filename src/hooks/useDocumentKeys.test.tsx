// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CommandId, CommandScope } from '@shared/domain/command'
import { defineAction, onAction, registerActions } from '@/core/actions/registry'
import { COMMAND_REGISTRY } from '@shared/domain/command'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { reachesVerbPageWide, verbOfCommand } from '@/features/shell/frontVerbs'
import { entryUnavailable } from '@/features/shell/menuRunner'
import { menuRows, MENUS } from '@/features/shell/menus'
import { useGlobalShortcuts } from '@/features/shell/useGlobalShortcuts'
import { IS_MAC } from '@/helpers/platform'
import { i18n } from '@/i18n/i18n'
import { emptyParticleSystem } from '@/model/particleSystem'
import { renderHook } from '@/testing/library-fixtures'
import { useDocumentKeys, windowKeys, type DocumentKeys } from './useDocumentKeys'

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
  // A kind that keeps no history of its own: its keys alone say whether Annuler runs.
  useFrontDocument.setState({ id: documentId('code', PATH) })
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

  // The Sequence editor plays on Space: a tick, a radio or a colour square focused in a panel keeps it.
  it('leave Space to a focused tick, which it ticks, and play from anywhere else', async () => {
    const unmount = mount(['sequenceEditor'], { 'sequenceEditor.play': { action: 'kind.undo' } })
    const space = (target: EventTarget, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        code: 'Space',
        key: ' ',
        bubbles: true,
        cancelable: true,
        ...init,
      })
      target.dispatchEvent(event)
      return event
    }
    const tick = document.body.appendChild(document.createElement('input'))
    tick.type = 'checkbox'

    const onTick = space(tick)
    space(document.body)
    await flush()

    expect(onTick.defaultPrevented).toBe(false)
    expect(heard).toEqual(['kind.undo shortcut'])
    tick.remove()
    unmount()
  })

  // Delete with nothing picked in a sequence: its row greyed, its key runs nothing, nor the level's.
  it('run nothing for a key of their own scope they refuse now, as its row is greyed', async () => {
    let refused: string | null = 'Nothing picked'
    const unmount = mount(['sequenceEditor'], {
      'sequenceEditor.delete': { action: 'kind.duplicate', refuses: () => refused },
    })
    const del = () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'Delete',
          key: 'Delete',
          bubbles: true,
          cancelable: true,
        }),
      )

    del()
    await flush()
    expect(heard).toEqual([])
    refused = null
    del()
    await flush()

    expect(heard).toEqual(['kind.duplicate shortcut'])
    unmount()
  })

  // A frame step repeats while its key is held; Play does not start again on every repeat.
  it('run again on a held key only the commands that step on while held', async () => {
    const unmount = mount(['sequenceEditor'], {
      'sequenceEditor.play': { action: 'kind.undo' },
      'sequenceEditor.nextFrame': { action: 'kind.duplicate' },
    })
    const held = (code: string, key: string) =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { code, key, repeat: true, bubbles: true, cancelable: true }),
      )

    held('Space', ' ')
    held('ArrowRight', 'ArrowRight')
    await flush()

    expect(heard).toEqual(['kind.duplicate shortcut'])
    unmount()
  })
})

describe('a window’s keys', () => {
  // A window holds the keyboard: its keys are heard by its own handler, on the same road.
  it('run once for a held ⌘Z, the repeats kept from the page', async () => {
    const onKey = windowKeys(PATH, ['scene'], { 'scene.undo': { action: 'kind.undo' } })
    const chord = (repeat: boolean) => {
      const event = new KeyboardEvent('keydown', {
        code: 'KeyZ',
        key: 'z',
        metaKey: IS_MAC,
        ctrlKey: !IS_MAC,
        repeat,
        cancelable: true,
      })
      onKey(event)
      return event.defaultPrevented
    }

    const taken = [chord(false), chord(true), chord(true)]
    await flush()

    expect(taken).toEqual([true, true, true])
    expect(heard).toEqual(['kind.undo ui'])
  })
})

describe('a key the document refuses now', () => {
  // Annuler with nothing to undo: its row says why, and neither the row nor the key runs it.
  it('greys its row saying why, and takes its key without running it', async () => {
    let why: string | null = 'Nothing to undo yet'
    const unmount = mount(['global', 'scene'], {
      'scene.undo': { action: 'kind.undo', refuses: path => (path === PATH ? why : null) },
    })
    const undo = MENUS.flatMap(menuRows).find(one => 'front' in one && one.front === 'undo')
    if (!undo) throw new Error('no Édition › Annuler')

    expect(entryUnavailable(undo)).toBe('Nothing to undo yet')
    press('KeyZ')
    await flush()
    expect(heard).toEqual([])

    why = null
    expect(entryUnavailable(undo)).toBeNull()
    press('KeyZ')
    await flush()
    expect(heard).toEqual(['kind.undo menu'])
    unmount()
  })
})

describe('the verbs of the keymap', () => {
  it('read a verb off a command’s id, in any scope, and saving off the keymap’s own', () => {
    const cases: [CommandId, string | null][] = [
      ['scene.undo', 'undo'],
      ['gui.undo', 'undo'],
      ['sequenceEditor.delete', 'delete'],
      ['level.save', 'save'],
      ['level.saveAs', null],
      ['sequenceEditor.play', null],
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

describe('Annuler and Rétablir on a document that keeps its own history', () => {
  const FIRE = 'Effects/Fire.particles.json'
  const verbRow = (verb: string) => {
    const row = MENUS.flatMap(menuRows).find(one => 'front' in one && one.front === verb)
    if (!row) throw new Error(`no Édition row for ${verb}`)
    return row
  }

  // Every kind alike — an interface, a material, a sound —, read off its own history.
  it('are greyed while it has no step to take, saying so, and its keys run nothing', async () => {
    particleDocuments.hold(FIRE, emptyParticleSystem())
    useFrontDocument.setState({ id: documentId('particleSystem', FIRE) })
    const unmount = mount(['global', 'scene'], {
      'scene.undo': { action: 'kind.undo' },
      'scene.redo': { action: 'kind.undo' },
    })

    expect(entryUnavailable(verbRow('undo'))).toBe(i18n.t('menus.needs.nothingToUndo'))
    expect(entryUnavailable(verbRow('redo'))).toBe(i18n.t('menus.needs.nothingToRedo'))
    press('KeyZ')
    await flush()
    expect(heard).toEqual([])

    particleDocuments.change(FIRE, {
      ...emptyParticleSystem(),
      parameters: [{ name: 'Rate', type: 'float', value: 2 }],
    })
    expect(entryUnavailable(verbRow('undo'))).toBeNull()
    unmount()
    particleDocuments.forget(FIRE)
  })
})
