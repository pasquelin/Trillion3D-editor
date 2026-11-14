import { describe, expect, it, vi } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { isRecord } from '@shared/guards'
import { commandTitleKey } from '@shared/domain/command'
import { entryHelpKey, entryLabelKey, menuRows, MENUS } from './menus'

// What only a scene holds, one kind more than the model says: the Place menu follows its one list.
vi.mock('@/model/sequence', async importOriginal => {
  const model = await importOriginal<typeof import('@/model/sequence')>()
  return { ...model, isSceneOnly: (kind: string) => kind === 'camera' || model.isSceneOnly(kind) }
})

function text(language: 'fr' | 'en', key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (current, part) => (isRecord(current) ? current[part] : undefined),
      TRANSLATIONS[language],
    )
}

const ROWS = MENUS.flatMap(menuRows)

/**
 * The studio's menu rows require a tooltip that is not their label (`MenuRow.tip`,
 * `ContextMenuAction.tooltip`): a row that tips its own name says nothing.
 */
describe('menu rows', () => {
  it.each(ROWS.map(row => [entryLabelKey(row), row]))('%s explains what it does', (_, row) => {
    const key = entryHelpKey(row)

    expect(key).toBeDefined()
    for (const language of ['fr', 'en'] satisfies ('fr' | 'en')[]) {
      const help = text(language, key ?? '')
      expect(typeof help).toBe('string')
      expect(help).not.toBe(text(language, entryLabelKey(row)))
    }
  })

  // Named by its command, a row is renamed with it: a label beside the binding would drift.
  it('leaves the name of a command’s row to the command', () => {
    const restated = ROWS.filter(
      row => 'binding' in row && row.binding && row.label === commandTitleKey(row.binding),
    )
    expect(restated.map(entryLabelKey)).toEqual([])
  })
})

describe('the Actor menu', () => {
  // Place Actors offered the Sequence Player and the menu bar did not: two doors, one missing.
  it('places a Sequence Player, as Place Actors does', () => {
    const actor = MENUS.find(menu => menu.id === 'actor')
    const placed = (actor ? menuRows(actor) : []).flatMap(row =>
      row.type === 'action' && row.action === 'level.addActor' && isRecord(row.input)
        ? [row.input.kind]
        : [],
    )
    expect(placed).toContain('sequencePlayer')
  })
})

describe('the Place menu', () => {
  /** Whether its row adding a `kind` places on a sequence's stage too (`placementOf`). */
  const placesOnStage = (kind: string) => {
    const row = ROWS.find(
      one =>
        one.type === 'action' &&
        one.action === 'level.addActor' &&
        isRecord(one.input) &&
        one.input.kind === kind,
    )
    return row?.type === 'action' ? (row.places ?? false) : undefined
  }

  // A sequence carries what the model says it does (`isSceneOnly`): the menu keeps no list of its own.
  it('places on a stage what is no scene’s alone, by the model’s one list', () => {
    expect(placesOnStage('camera')).toBe(false)
    expect(placesOnStage('trigger')).toBe(false)
    expect(placesOnStage('light')).toBe(true)
    expect(placesOnStage('sequencePlayer')).toBe(false)
    // A camera rig and its camera: the sequence's own on its stage.
    expect(placesOnStage('cameraRail')).toBe(true)
    expect(placesOnStage('cameraCrane')).toBe(true)
  })
})
