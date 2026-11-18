import { describe, expect, it } from 'vitest'
import type { UiElement } from '@shared/domain/ui'
import { newUiElement } from '@shared/domain/uiDocument'
import { uiFromTemplate } from '@shared/domain/uiTemplates'
import { uiDocumentSchema } from '@shared/domain/uiSchema'
import { guiFileText, readGuiText } from './guiFiles'
import { clickRefused, elementNamed, modulesOfCopies, patchKey, patchedElement } from './guiPatch'

/** An interface's file, which its text is read as. */
const PAUSE = 'GUI/Pause.ui.json'

let counter = 0
const newId = () => `made-${(counter += 1)}`

describe('an edit laid over an element', () => {
  it('merges nested fields and keeps the rest of the element', () => {
    const text = newUiElement('text', () => 't')
    const next = patchedElement(text, { text: { size: 40 }, place: { offset: { x: 5 } } }, newId)

    expect(next.type === 'text' && next.text.size).toBe(40)
    expect(next.type === 'text' && next.text.value).toBe('')
    expect(next.place.offset).toEqual({ x: 5, y: 0 })
  })

  it('reads the shorthands an agent writes in the file’s own shape', () => {
    const button = newUiElement('button', () => 'b')
    const next = patchedElement(
      button,
      {
        text: 'Play',
        place: { size: { width: 320, height: '50%' }, margin: 4 },
        style: { background: '#112233', padding: 8 },
      },
      newId,
    )

    expect(next.type === 'button' && next.text.value).toBe('Play')
    expect(next.place.size.width).toEqual({ mode: 'fixed', length: { unit: 'px', value: 320 } })
    expect(next.place.size.height).toEqual({
      mode: 'fixed',
      length: { unit: 'percent', value: 50 },
    })
    expect(next.place.margin).toEqual({ top: 4, right: 4, bottom: 4, left: 4 })
    expect(next.style.background).toEqual({ kind: 'color', color: '#112233' })
    expect(next.style.padding.left).toBe(8)
  })

  /** What the element IS is not an edit's to change: its id, type and subtree stay. */
  it('holds the id, the type and the children whatever the patch says', () => {
    const panel = {
      ...newUiElement('panel', () => 'p'),
      children: [newUiElement('text', () => 'c')],
    }
    const next = patchedElement(
      panel,
      { id: 'other', type: 'text', children: [], name: 'Box' },
      newId,
    )

    expect(next.id).toBe('p')
    expect(next.type).toBe('panel')
    expect('children' in next && next.children.map(child => child.id)).toEqual(['c'])
    expect(next.name).toBe('Box')
  })

  it('drops what the format refuses, as a file read would', () => {
    const next = patchedElement(
      newUiElement('text', () => 't'),
      { style: { opacity: 7 } },
      newId,
    )

    expect(next.style.opacity).toBe(1)
  })

  /** One ⌘Z per field: the offset scrubbed, then the anchor changed, are two steps. */
  it('names its history step after the fields it writes', () => {
    expect(patchKey({ place: { offset: { x: 1 } } })).toBe('place.offset.x')
    expect(patchKey({ place: { anchor: 'top' }, name: 'A' })).toBe('name,place.anchor')
  })

  it('finds an element by id first, by name after', () => {
    const document = uiFromTemplate('hud', newId, 'Controls')

    expect(elementNamed(document.root, 'Score')?.type).toBe('text')
    expect(elementNamed(document.root, document.root.id)?.type).toBe('screen')
    expect(elementNamed(document.root, 'Nothing')).toBeNull()
  })
})

describe('what a button does on click, edited', () => {
  const playing: Extract<UiElement, { type: 'button' }> = {
    ...newUiElement('button', () => 'b'),
    onClick: { kind: 'playSequence', sequence: 'Intro', loop: true, hideHud: true },
  }

  // A copy writes its clicks again: `gui.duplicateElements` refuses one of a module switched off.
  it('names the modules of the clicks a copy writes again, those held inside included', () => {
    const box = { ...newUiElement('panel', () => 'p'), children: [playing] }
    const door: UiElement = { ...newUiElement('button', () => 'd'), onClick: { kind: 'openScene' } }

    expect(modulesOfCopies([box])).toEqual(['animation'])
    expect(modulesOfCopies([door, newUiElement('text', () => 't')])).toEqual([undefined])
  })

  // Merged, a scene opened would keep the settings of the sequence it replaced.
  it('replaces the click whole, and null takes it off', () => {
    const travel = { scene: 'Scenes/House.scene.json' }
    const opening = patchedElement(playing, { onClick: { kind: 'openScene', travel } }, newId)
    expect(opening.type === 'button' && opening.onClick).toEqual({ kind: 'openScene', travel })

    const slower = patchedElement(
      playing,
      { onClick: { kind: 'playSequence', sequence: 'Intro' } },
      newId,
    )
    expect(slower.type === 'button' && slower.onClick).toEqual({
      kind: 'playSequence',
      sequence: 'Intro',
    })

    const none = patchedElement(playing, { onClick: null }, newId)
    expect(none.type === 'button' && 'onClick' in none).toBe(false)
  })

  // Refused, where level.updateActor takes the same null off a Sequence Player's end.
  it('takes a nested null off, as an edit of an actor does', () => {
    const scene = 'Scenes/House.scene.json'
    const ending = {
      onClick: { kind: 'playSequence', atEnd: 'openScene', endScene: { scene, start: null } },
    }
    expect(clickRefused('button', ending)).toBeNull()
    const ended = patchedElement(playing, ending, newId)
    expect(ended.type === 'button' && ended.onClick).toEqual({
      kind: 'playSequence',
      atEnd: 'openScene',
      endScene: { scene },
    })

    const opening = { onClick: { kind: 'openScene', travel: { scene, start: null } } }
    expect(clickRefused('button', opening)).toBeNull()
    const opened = patchedElement(playing, opening, newId)
    expect(opened.type === 'button' && opened.onClick).toEqual({
      kind: 'openScene',
      travel: { scene },
    })
  })

  it('keeps the click through an edit of another field', () => {
    const renamed = patchedElement(playing, { name: 'Start', text: 'Start' }, newId)
    expect(renamed.type === 'button' && renamed.onClick).toEqual(playing.onClick)
  })

  it('refuses one on what is not a button, a misspelt one, and takes null anywhere', () => {
    expect(clickRefused('text', { onClick: { kind: 'openScene' } })).toContain('only a button')
    expect(clickRefused('button', { onClick: { kind: 'playSequence', loops: true } })).toContain(
      'loops',
    )
    expect(clickRefused('button', { onClick: { kind: 'jump' } })).not.toBeNull()
    expect(clickRefused('button', { onClick: { kind: 'playSequence', playRate: 2 } })).toBeNull()
    expect(clickRefused('text', { onClick: null })).toBeNull()
    expect(clickRefused('text', { name: 'Score' })).toBeNull()
  })

  it('refuses a scene change misspelt deep in the click, and takes undefined as null', () => {
    const scene = 'Scenes/Maison.scene.json'
    expect(
      clickRefused('button', { onClick: { kind: 'openScene', travel: { scene, strat: 'Door' } } }),
    ).toContain('strat')
    expect(
      clickRefused('button', {
        onClick: { kind: 'playSequence', atEnd: 'openScene', endScene: { scene, strat: 'Door' } },
      }),
    ).toContain('strat')
    expect(clickRefused('button', { onClick: undefined })).toBeNull()
  })
})

describe('an interface on disk', () => {
  /** ADS lists a `.ui.json` by its studio block, which has to open the file. */
  it('writes the studio block first, then the schema and the document', () => {
    const text = guiFileText(uiFromTemplate('mainMenu', newId, 'Controls'), {})
    const keys = Object.keys(JSON.parse(text))

    expect(keys.slice(0, 3)).toEqual(['aidesktopstudio', '$schema', 'version'])
    expect(JSON.parse(text).aidesktopstudio.documentKind).toBe('gui')
    expect(text.endsWith('}\n')).toBe(true)
  })

  it('reads back what it writes, its id kept from one save to the next', () => {
    const document = uiFromTemplate('pause', newId, 'Controls')
    const read = readGuiText(guiFileText(document, { documentId: 'doc-1' }), PAUSE)

    expect(read.trouble).toBeNull()
    expect(read.state.document).toEqual(document)
    expect(read.stamp.documentId).toBe('doc-1')
    expect(uiDocumentSchema.safeParse(JSON.parse(guiFileText(document, {}))).success).toBe(true)
  })

  it('says when a file is damaged or too new, rather than opening it blank', () => {
    expect(readGuiText('{ not json', PAUSE).trouble).toBe('unreadable')
    const tooNew = JSON.stringify({ version: 99, root: { type: 'screen' } })
    expect(readGuiText(tooNew, PAUSE).trouble).toBe('too-new')
  })
})
