// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { runCommand } from './commandRunner'
import { documentId, useFrontDocument } from './documents'
import {
  entryLabelKey,
  entryShown,
  menuRows,
  MENUS,
  shownMenus,
  type MenuDef,
  type MenuEntry,
  type MenuRowEntry,
} from './menus'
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

describe('a menu row of a module the project switched off', () => {
  // `weather` stands for any module: a row or a submenu says its own, and is gone while it is off.
  const row: MenuEntry = {
    type: 'command',
    command: 'modules',
    label: 'menus.items.modules',
    module: 'weather',
  }
  const submenu: MenuEntry = {
    type: 'submenu',
    label: 'menu.newFile',
    icon: '',
    module: 'weather',
    entries: [{ type: 'command', command: 'modules', label: 'menus.items.modules' }],
  }
  const off: PanelState = { ...LEVEL, modules: { weather: false } }

  it('is not shown, nor is its submenu, and both come back with the module', () => {
    expect(entryShown(row, off)).toBe(false)
    expect(entryShown(submenu, off)).toBe(false)
    expect(entryShown(row, LEVEL)).toBe(true)
    expect(entryShown(submenu, { ...LEVEL, modules: { weather: true } })).toBe(true)
  })

  // The shortcuts read the rows `menuRows` gives: a submenu's row carries its module.
  it('runs no key of a submenu’s row while its module is off', () => {
    const [carried] = menuRows({ id: 'test', label: 'menus.file', entries: [submenu] })

    expect(carried && entryShown(carried, off)).toBe(false)
  })
})

describe('the menu rows of the sky and the statistics', () => {
  const SKY_TAB: PanelState = { documentKind: 'skybox', materialType: null }
  /** The row of the menu bar labelled `label`, its submenu's module carried. */
  const rowOf = (label: string): MenuRowEntry => {
    const found = MENUS.flatMap(menuRows).find(row => entryLabelKey(row) === label)
    if (!found) throw new Error(`no row ${label}`)
    return found
  }

  // Each where it is offered: the overlay and the fog over a scene, a sky's export over a sky.
  it.each([
    ['menus.items.stats', LEVEL, { stats: false }],
    ['menus.showFlags.fog', LEVEL, { sky: false }],
    ['documents.kinds.skybox', LEVEL, { sky: false }],
    ['skybox.exportHdr', SKY_TAB, { sky: false }],
  ])('%s is gone while its module is off, and back with it', (label, state, modules) => {
    const row = rowOf(label)

    expect(entryShown(row, { ...state, modules })).toBe(false)
    expect(entryShown(row, state)).toBe(true)
  })
})

describe('the menu rows of the particles', () => {
  const PARTICLES_OFF: PanelState = { ...LEVEL, modules: { particles: false } }

  // Place › Particle Effect, File › New file › Particle system: both gone, the heading with them.
  it.each(['details.kinds.particleEffect', 'documents.kinds.particleSystem'])(
    '%s is gone while the particles are off, and back with them',
    label => {
      const row = MENUS.flatMap(menuRows).find(one => entryLabelKey(one) === label)

      expect(row && entryShown(row, PARTICLES_OFF)).toBe(false)
      expect(row && entryShown(row, LEVEL)).toBe(true)
    },
  )

  it('leaves no Effects heading over nothing in the Place menu', () => {
    const EFFECTS_OFF: PanelState = {
      ...LEVEL,
      modules: {
        particles: false,
        fog: false,
        planarReflections: false,
        cubeCaptures: false,
        water: false,
      },
    }
    const labels = shownMenus(EFFECTS_OFF).flatMap(menu =>
      menu.entries.flatMap(entry => ('label' in entry && entry.label ? [entry.label] : [])),
    )

    expect(labels).not.toContain('menus.items.effects')
    expect(shownMenus(LEVEL).flatMap(menu => menu.entries)).toContainEqual({
      type: 'heading',
      label: 'menus.items.effects',
    })
  })
})

describe('the menu rows of the animation', () => {
  const STILL: PanelState = { ...LEVEL, modules: { animation: false } }

  // Place › Sequence Player, File › New file › its two documents, Window › Realtime: all gone.
  it.each([
    'details.kinds.sequencePlayer',
    'documents.kinds.levelSequence',
    'documents.kinds.animationGraph',
    'menus.items.realtime',
  ])('%s is gone while the animation is off, and back with it', label => {
    const row = MENUS.flatMap(menuRows).find(one => entryLabelKey(one) === label)

    expect(row && entryShown(row, STILL)).toBe(false)
    expect(row && entryShown(row, LEVEL)).toBe(true)
  })

  // A camera rail and a crane hold their camera still without it: the heading stays over them.
  it('keeps the camera rail, the crane and their heading in the Place menu', () => {
    const labels = shownMenus(STILL).flatMap(menu =>
      menu.entries.flatMap(entry => ('label' in entry && entry.label ? [entry.label] : [])),
    )

    expect(labels).toEqual(
      expect.arrayContaining(['menus.items.cinematic', 'details.kinds.cameraRail']),
    )
    expect(labels).not.toContain('details.kinds.sequencePlayer')
  })
})
