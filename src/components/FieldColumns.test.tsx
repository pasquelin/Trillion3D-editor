// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { mdiCarOutline, mdiFormDropdown } from '@mdi/js'
import { PICTURES } from '@shared/domain/asset'
import { i18n } from '@/i18n/i18n'
import components from '@/styles/index-components.css?raw'
import {
  fieldColumnsOf,
  fieldToolsOf,
  foldedToolsOf,
  reservesNothing,
} from '@/testing/fieldColumns-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { AssetField } from './AssetField/AssetField'
import { PropertySection } from './PropertySection'
import { ChoiceRow } from './rows'
import { SelectField } from './SelectField'
import { TextField } from './TextField'
import { FieldColumns } from './FieldColumns'
import {
  FIELD_COLUMNS_YIELD,
  FIELD_SECTION,
  FIELD_TOOLS,
  FIELD_TOOLS_FOLDED,
  FIELD_TOOLS_SPREAD,
} from './panelStyles'

/** The picture of each file, as `useThumbnail` answers it: here, none to fetch. */
vi.mock('@/features/content/useThumbnail', () => ({ useThumbnail: () => undefined }))

/** What `files.reveal` and `files.open` are asked, as an agent would run them. */
const acted = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: acted,
}))

const OPTIONS = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
]

/** A file field, a row that always wears a glyph: its picture's box. Read-only, it only shows. */
const File = ({ readOnly = false }: { readOnly?: boolean }) => (
  <AssetField
    label="Texture"
    value="Images/Brick.png"
    accepts={PICTURES}
    files={['Images/Brick.png']}
    onChange={readOnly ? undefined : vi.fn()}
  />
)

/** A plain list whose host gives no glyph, as every feature but the game mode draws one. */
const List = ({ label = 'Mode', glyph }: { label?: string; glyph?: string }) => (
  <SelectField
    label={label}
    value="a"
    options={OPTIONS}
    onChange={vi.fn()}
    glyphOf={glyph === undefined ? undefined : () => glyph}
  />
)

const list = (name = 'Mode') => screen.getByRole('combobox', { name })

/** The columns of a list that reserves them with the default glyph: quiet, and no tools' room. */
const DEFAULT = { glyph: mdiFormDropdown, quiet: true, tools: false }

describe('the lists of a section', () => {
  // Nothing passed by the feature: the file field beside it is what makes the list take the glyph's
  // column, so the two start on the same line. The list has no tools: it runs to the end of the
  // control zone, where the number fields end, and the file field keeps the room of its own.
  it('reserve the glyph, and no tools’ room, where a file field stands among them', () => {
    render(
      <PropertySection title="Scène">
        <List />
        <File />
      </PropertySection>,
    )

    expect(fieldColumnsOf(list())).toEqual(DEFAULT)
    expect(fieldColumnsOf(box())?.tools).toBe(true)
  })

  it('reserve them as well for a choice row, through the same list', () => {
    render(
      <PropertySection title="Scène">
        <File />
        <ChoiceRow
          label="Préréglage"
          value="balanced"
          options={['balanced', 'custom']}
          prefix="quality.preset_"
          scId="quality.presetValue"
          onChange={vi.fn()}
        />
      </PropertySection>,
    )

    expect(fieldColumnsOf(list('Préréglage'))).toEqual(DEFAULT)
  })

  // A section with no glyph is as it was: the list spans the control, nothing kept beside it.
  it('reserve nothing where no row wears a glyph', () => {
    render(
      <PropertySection title="Rendu">
        <List />
        <TextField label="Nom" value="" onChange={vi.fn()} />
      </PropertySection>,
    )

    expect(fieldColumnsOf(list())).toBeNull()
    expect(reservesNothing(list())).toBe(true)
  })

  it('wear their host’s glyph over the default one', () => {
    render(
      <PropertySection title="Joueur">
        <List label="Avatar" glyph={mdiCarOutline} />
        <List />
        <File />
      </PropertySection>,
    )

    expect(fieldColumnsOf(list('Avatar'))).toEqual({
      glyph: mdiCarOutline,
      quiet: false,
      tools: false,
    })
    expect(fieldColumnsOf(list())).toEqual(DEFAULT)
  })

  // A host's glyph is one the section lines up on too, as a file field's picture.
  it('reserve them beside a list wearing its host’s glyph', () => {
    render(
      <PropertySection title="Joueur">
        <List label="Avatar" glyph={mdiCarOutline} />
        <List />
      </PropertySection>,
    )

    expect(fieldColumnsOf(list())).toEqual(DEFAULT)
  })

  // Each section is a run of its own: its heading stands between them, and a folded one mounts
  // no row, so an inner glyph steering the rows above would move them as it unfolds.
  it('take nothing from a section nested in theirs, nor give it anything', () => {
    render(
      <PropertySection title="Dehors">
        <List label="Dehors" />
        <PropertySection title="Dedans">
          <List label="Dedans" />
          <File />
        </PropertySection>
      </PropertySection>,
    )

    expect(reservesNothing(list('Dehors'))).toBe(true)
    expect(fieldColumnsOf(list('Dedans'))).toEqual(DEFAULT)
  })

  it('give a nested section nothing of their own glyphs', () => {
    render(
      <PropertySection title="Dehors">
        <File />
        <List label="Dehors" />
        <PropertySection title="Dedans">
          <List label="Dedans" />
        </PropertySection>
      </PropertySection>,
    )

    expect(fieldColumnsOf(list('Dehors'))).toEqual(DEFAULT)
    expect(reservesNothing(list('Dedans'))).toBe(true)
  })

  // A file row appearing or going — a mode picked shows it — moves the list's columns, never the
  // list itself: the control a keyboard stands on keeps its focus.
  it('follow a file field as it comes and goes, the list kept with its focus', () => {
    const section = (file: boolean) => (
      <PropertySection title="Scène">
        <List />
        {file && <File />}
      </PropertySection>
    )
    const view = render(section(false))
    const held = list()
    held.focus()

    view.rerender(section(true))
    expect(fieldColumnsOf(list())).toEqual(DEFAULT)
    expect(list()).toBe(held)
    expect(document.activeElement).toBe(held)

    view.rerender(section(false))
    expect(reservesNothing(list())).toBe(true)
    expect(document.activeElement).toBe(held)
  })

  // Out of any section — a bar, a dialog's own line — a list is as it was.
  it('reserve nothing out of a section', () => {
    render(
      <>
        <List />
        <File />
      </>,
    )

    expect(reservesNothing(list())).toBe(true)
  })
})

/** The rule of a block of the stylesheet that `head` opens, up to its closing brace. */
function block(css: string, head: string): string {
  const from = css.indexOf(head)
  if (from < 0) return ''
  let depth = 0
  for (let at = css.indexOf('{', from); at < css.length; at++) {
    if (css[at] === '{') depth++
    else if (css[at] === '}' && --depth === 0) return css.slice(from, at + 1)
  }
  return ''
}

/** The declarations a rule of `css` gives `selector`, spaces squeezed. */
const rule = (css: string, selector: string) => block(css, `${selector} {`).replace(/\s+/g, ' ')

const box = () => screen.getByRole('combobox', { name: 'Texture' })

describe('a section too narrow for three tools', () => {
  // The section's body is the width the stylesheet asks: every row of it reads the same one.
  it('is a body its rows’ tools are counted by', () => {
    render(
      <PropertySection title="Scène">
        <File />
      </PropertySection>,
    )

    expect(box().closest(`.${FIELD_SECTION}`)).not.toBeNull()
    expect(rule(components, `.${FIELD_SECTION}`)).toContain(
      'container: field-section / inline-size;',
    )
  })

  // Under 419px of row (388px compact), one tool's room and the folded set; never above.
  it.each([
    ['normal', 'width < 419px', ":root:not([data-density='compact'])"],
    ['compact', 'width < 388px', ":root[data-density='compact']"],
  ])('keeps one tool’s room and folds the file’s tools, in %s density', (_, width, root) => {
    const narrow = block(components, `@container field-section (${width})`)

    expect(rule(narrow, `${root} .field-tools`)).toContain('--sc-field-tool-count: 1;')
    expect(rule(narrow, `${root} .field-tools-spread`)).toContain('display: none;')
    expect(rule(narrow, `${root} .field-tools-folded`)).toContain('display: contents;')
  })

  // The room is counted where it stands, or the narrow count would never reach it.
  it('counts the tools’ room on the room itself', () => {
    expect(FIELD_TOOLS.split(' ')).toContain('field-tools')
    expect(rule(components, '.field-tools')).toContain(
      '--sc-field-tools: calc( var(--sc-control) * var(--sc-field-tool-count)',
    )
    expect(block(components, ':root {')).not.toContain('--sc-field-tools:')
  })

  // Wide, nothing changed: the buttons shown, the « ⋯ » out of sight and of the tab order.
  it('shows the three buttons above it, the folded set out of sight', () => {
    render(
      <PropertySection title="Scène">
        <File />
      </PropertySection>,
    )

    expect(fieldToolsOf(box()).map(one => one.getAttribute('aria-label'))).toEqual([
      'Utiliser la sélection',
      'Montrer dans le Navigateur de contenu',
      'Ouvrir',
    ])
    expect(FIELD_TOOLS_SPREAD.split(' ')).toContain('contents')
    expect(rule(components, `.${FIELD_TOOLS_FOLDED}`)).toContain('display: none;')
  })

  it('folds a file field’s ← 🔍 ↗ into one « ⋯ »', () => {
    render(
      <PropertySection title="Scène">
        <File />
      </PropertySection>,
    )
    const folded = foldedToolsOf(box())

    expect(folded).toHaveLength(1)
    expect(folded[0]).toHaveAttribute('aria-label', i18n.t('collection.overflow'))
    expect(folded[0]?.getAttribute('data-tooltip-content')).toContain(
      i18n.t('assets.field.toolsHint'),
    )
  })

  // The same commands, each its own name, tip and greyed reason, and each runs.
  it('lists the three commands in its menu, and runs them', () => {
    render(
      <PropertySection title="Scène">
        <File />
      </PropertySection>,
    )
    fireEvent.click(foldedToolsOf(box())[0] as HTMLButtonElement)
    const rows = screen.getAllByRole('menuitem')

    expect(rows.map(row => row.textContent)).toEqual([
      'Utiliser la sélection',
      'Montrer dans le Navigateur de contenu',
      'Ouvrir',
    ])
    // Nothing picked in the Content Browser: ← listed, greyed, saying what to do first.
    expect(rows[0]).toHaveAttribute('aria-disabled', 'true')
    expect(rows[0]?.getAttribute('data-tooltip-content')).toContain(
      i18n.t('assets.field.takeNothing'),
    )
    fireEvent.click(rows[2] as HTMLElement)
    expect(acted).toHaveBeenCalledWith('files.open', { path: 'Images/Brick.png' }, 'ui')
    fireEvent.click(foldedToolsOf(box())[0] as HTMLButtonElement)
    fireEvent.click(screen.getAllByRole('menuitem')[1] as HTMLElement)
    expect(acted).toHaveBeenCalledWith('files.reveal', { path: 'Images/Brick.png' }, 'ui')
  })

  it('lists ← greyed on a field that only shows, with its reason', () => {
    render(
      <PropertySection title="Scène">
        <File readOnly />
      </PropertySection>,
    )
    fireEvent.click(foldedToolsOf(box())[0] as HTMLButtonElement)
    const take = screen.getAllByRole('menuitem')[0]

    expect(take).toHaveAttribute('aria-disabled', 'true')
    expect(take?.getAttribute('data-tooltip-content')).toContain(
      i18n.t('assets.field.takeReadOnly'),
    )
  })

  // The room the narrow count shrinks is the file field's alone: a plain list keeps none there,
  // as above, and runs to the end of the control zone.
  it('keeps the room on the file field alone, none on a plain list', () => {
    render(
      <PropertySection title="Scène">
        <List />
        <File />
      </PropertySection>,
    )

    expect(list().closest('[data-field-columns]')?.querySelector('[data-field-tools]')).toBeNull()
    expect(
      box().closest('[data-field-columns]')?.querySelector('[data-field-tools]')?.className,
    ).toBe(FIELD_TOOLS)
  })
})

describe('a section too narrow for a list beside its glyph', () => {
  /** The glyph's box and the tools' room of a control's columns. */
  const partsOf = (control: Element) => {
    const columns = control.closest('[data-field-columns]')
    return [
      columns?.querySelector('[data-field-glyph]'),
      columns?.querySelector('[data-field-tools]'),
    ]
  }

  // Under 282px of row (268px compact), a plain list's default glyph gives way.
  it.each([
    ['normal', 'width < 282px', ":root:not([data-density='compact'])"],
    ['compact', 'width < 268px', ":root[data-density='compact']"],
  ])('lets a plain list span its control, in %s density', (_, width, root) => {
    const narrow = block(components, `@container field-section (${width})`)

    expect(rule(narrow, `${root} .${FIELD_COLUMNS_YIELD}`)).toContain('display: none;')
  })

  it('marks what a plain list gives way of, and nothing of a file field', () => {
    render(
      <PropertySection title="Scène">
        <List />
        <File />
      </PropertySection>,
    )

    // A list has no tools' room to give way (`keeps the room on the file field alone`).
    expect(partsOf(list())[0]).toHaveClass(FIELD_COLUMNS_YIELD)
    for (const part of partsOf(box())) expect(part).not.toHaveClass(FIELD_COLUMNS_YIELD)
  })

  // Its host's glyph says what it holds: the Game mode panel's lists keep theirs.
  it('keeps the columns of a list wearing its host’s glyph', () => {
    render(
      <PropertySection title="Joueur">
        <List label="Avatar" glyph={mdiCarOutline} />
        <File />
      </PropertySection>,
    )

    expect(partsOf(list('Avatar'))[0]).not.toHaveClass(FIELD_COLUMNS_YIELD)
  })
})

describe('the shared columns', () => {
  // Tools handed in are drawn, glyph or none: a shared part sets no trap.
  it('draw the tools’ room whenever tools are given', () => {
    render(
      <FieldColumns tools={<button type="button">Outil</button>}>
        <span>Liste</span>
      </FieldColumns>,
    )

    expect(
      screen.getByRole('button', { name: 'Outil' }).closest('[data-field-tools]'),
    ).not.toBeNull()
  })
})

describe('the « ⋯ » of a file field, right to left', () => {
  // ← points at the field, to the start of the line in either direction: its row as its button.
  it('mirrors ← in its menu as on its button, and only ←', () => {
    render(
      <PropertySection title="Scène">
        <File />
      </PropertySection>,
    )
    fireEvent.click(foldedToolsOf(box())[0] as HTMLButtonElement)
    const glyphs = screen
      .getAllByRole('menuitem')
      .map(row => row.querySelector('[data-menu-icon] svg')?.classList.contains('rtl:-scale-x-100'))

    expect(glyphs).toEqual([true, false, false])
    expect(fieldToolsOf(box())[0]).toHaveClass('rtl:-scale-x-100')
  })
})
