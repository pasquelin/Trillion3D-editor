// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { runCommand } from './commandRunner'
import { documentId, useFrontDocument } from './documents'
import { entryLabelKey, menuRows, shownMenus, type MenuDef } from './menus'
import type { PanelState } from './panels'

const LEVEL: PanelState = { documentKind: 'level', materialType: null }
const MATERIAL: PanelState = { documentKind: 'material', materialType: 'material' }

/** What a menu bar offers: its menus' ids, and every row's action or command. */
const offered = (menus: MenuDef[]) => ({
  menus: menus.map(menu => menu.id),
  rows: menus
    .flatMap(menuRows)
    .map(row => (row.type === 'action' ? row.action : entryLabelKey(row))),
})

const ran: string[] = []

beforeAll(() => {
  registerAllActions()
  onAction(event => ran.push(event.name))
})

beforeEach(() => {
  ran.length = 0
})

describe('the menu bar, by the tab in front', () => {
  it('offers the Actor menu and Snap to floor on the level, neither on a material', () => {
    const level = offered(shownMenus(LEVEL))
    const material = offered(shownMenus(MATERIAL))

    expect(level.menus).toContain('actor')
    expect(level.rows).toContain('viewport.snapToFloor')
    expect(material.menus).not.toContain('actor')
    expect(material.rows).not.toContain('viewport.snapToFloor')
    // The rows every tab has stay: Undo and Copy act on the material itself.
    expect(material.rows).toEqual(expect.arrayContaining(['level.undo', 'level.copy']))
  })

  it('offers a sky’s exports with a sky in front, no other tab', () => {
    const exports = (state: PanelState) =>
      offered(shownMenus(state)).rows.filter(row => row === 'skybox.export').length

    expect(exports({ documentKind: 'skybox', materialType: null })).toBe(5)
    expect(exports(LEVEL)).toBe(0)
    expect(exports(MATERIAL)).toBe(0)
  })

  it('leaves no rule at an end or beside another where rows went', () => {
    for (const menu of [...shownMenus(LEVEL), ...shownMenus(MATERIAL)]) {
      const types = menu.entries.map(entry => entry.type)
      expect(types[0], menu.id).not.toBe('separator')
      expect(types.at(-1), menu.id).not.toBe('separator')
      expect(types.join(' '), menu.id).not.toContain('separator separator')
    }
  })

  it('runs no level key over a material, and says nothing of it', () => {
    useFrontDocument.setState({ id: documentId('material', 'Materials/Rock.mtlx') })

    expect(runCommand('scene.snapToFloor')).toBe(false)
    expect(runCommand('scene.group')).toBe(false)
    expect(runCommand('scene.viewTop')).toBe(false)
    expect(ran).toEqual([])
  })
})
