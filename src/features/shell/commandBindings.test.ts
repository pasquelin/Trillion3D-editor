// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMAND_REGISTRY } from '@shared/domain/command'
import { registerAllActions } from '@/core/actions/catalog'
import { isolating, NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { outlinerMenuRows } from '@/features/outliner/outlinerMenu'
import { i18n } from '@/i18n/i18n'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { useEditorStore } from '@/stores/editor'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { runCommand } from './commandRunner'
import { menuRows, MENUS } from './menus'

/** One command, one binding: the key, the menus, the tool column and the Outliner run the same. */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const box = (id: string): Actor => ({ ...meshActor('box', id), id })

const outlinerRows = () =>
  outlinerMenuRows({
    actor: box('a'),
    canUngroup: false,
    canFrame: true,
    canPaste: false,
    hasChildren: false,
    locked: false,
    files: [],
    t: i18n.t,
    onRename: vi.fn(),
  })

const outlinerRow = (key: string) => {
  const row = outlinerRows().find(one => one.key === key)
  if (!row) throw new Error(`No Outliner row ${key}`)
  return row
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useEditorStore.setState({ isolation: NOTHING_ISOLATED })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [box('a'), box('b')] })
  selectActors(['a'])
})

describe('a command’s binding, wherever it is asked from', () => {
  it('leaves an isolation from the Outliner as the key does', async () => {
    runCommand('scene.isolate')
    await tick()
    expect(isolating(useEditorStore.getState().isolation)).toBe(true)

    outlinerRow('scene.isolate').onSelect(() => undefined)
    await tick()
    expect(isolating(useEditorStore.getState().isolation)).toBe(false)
  })

  it('draws each Outliner command with its menu row’s glyph', () => {
    const rows = MENUS.flatMap(menuRows)
    for (const key of ['scene.delete', 'scene.isolate', 'scene.duplicate']) {
      const menu = rows.find(row => 'binding' in row && row.binding === key)
      expect(outlinerRow(key).icon, key).toBe(menu?.icon)
    }
  })

  // `stepBrush` steps the size, the strength and the falloff alike: held, each steps on.
  it('steps every brush knob on while its key is held, as the size does', () => {
    const steps = COMMAND_REGISTRY.filter(one => one.id.startsWith('landscape.'))

    expect(steps).toHaveLength(6)
    for (const step of steps) expect(step.repeats, step.id).toBe(true)
  })
})
