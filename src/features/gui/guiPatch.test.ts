import { describe, expect, it } from 'vitest'
import { newUiElement } from '@shared/domain/uiDocument'
import { uiFromTemplate } from '@shared/domain/uiTemplates'
import { uiDocumentSchema } from '@shared/domain/uiSchema'
import { guiFileText, readGuiText } from './guiFiles'
import { elementNamed, patchKey, patchedElement } from './guiPatch'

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
    const read = readGuiText(guiFileText(document, { documentId: 'doc-1' }))

    expect(read.trouble).toBeNull()
    expect(read.state.document).toEqual(document)
    expect(read.stamp.documentId).toBe('doc-1')
    expect(uiDocumentSchema.safeParse(JSON.parse(guiFileText(document, {}))).success).toBe(true)
  })

  it('says when a file is damaged or too new, rather than opening it blank', () => {
    expect(readGuiText('{ not json').trouble).toBe('unreadable')
    expect(readGuiText(JSON.stringify({ version: 99, root: { type: 'screen' } })).trouble).toBe(
      'too-new',
    )
  })
})
