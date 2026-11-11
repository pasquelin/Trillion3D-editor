// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act as react, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { treesShow, useTreeFolds } from '@/stores/treeFolds'
import { i18n } from '@/i18n/i18n'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialDocuments } from '../materialDocuments'
import { MaterialPaletteActions, MaterialPalettePanel } from './MaterialPalettePanel'

const PATH = 'Materials/Rust.mtlx'

vi.mock('@/features/shell/documents', async original => ({
  ...(await original<typeof import('@/features/shell/documents')>()),
  useFrontPath: () => PATH,
}))
vi.mock('@/engine/materialNodes', () => ({
  useMaterialNodeTable: () => ({}),
}))
vi.mock('@/model/materialNodeTable', async original => ({
  ...(await original<typeof import('@/model/materialNodeTable')>()),
  paletteKinds: () => ['scalarParameter', 'vectorParameter', 'add'],
}))

/** The node rows, not the category list's own options. */
const rows = () => [...document.querySelectorAll('button[role="option"]')]
const rowsNamed = (name: RegExp) => rows().filter(row => name.test(row.textContent ?? ''))

/** The Palette folds as Details does; the texts are French, from the bundle. */
describe('the Palette panel', () => {
  beforeEach(() => {
    // jsdom lays nothing out, and has no way to bring a row into sight.
    Element.prototype.scrollIntoView = vi.fn()
    materialDocuments.useEntries.setState(state => ({
      entries: {
        ...state.entries,
        [PATH]: { ...state.entries[PATH], value: newMaterial() } as (typeof state.entries)[string],
      },
    }))
  })

  it('folds a family under its heading, and the arrows leave its rows out', async () => {
    render(<MaterialPalettePanel />)
    expect(rowsNamed(/Paramètre scalaire/)).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: /Paramètres/ }))
    expect(rowsNamed(/Paramètre scalaire/)).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: /Basique/ }))
    expect(rowsNamed(/Paramètre scalaire/)).toHaveLength(0)
    expect(rowsNamed(/Addition/)).toHaveLength(1)
  })

  it('obeys the title row: every family folds, then every family opens', () => {
    render(<MaterialPalettePanel />)
    expect(treesShow(useTreeFolds.getState(), 'palette')).toBe('open')
    react(() => useTreeFolds.getState().ask('palette'))
    expect(rows()).toHaveLength(0)
    expect(treesShow(useTreeFolds.getState(), 'palette')).toBe('folded')
    react(() => useTreeFolds.getState().ask('palette'))
    // Basic repeats the three of them, under their families.
    expect(rows()).toHaveLength(6)
  })

  // Greyed over an instance, its fold button said the material was still opening.
  it('says, with its fold button, that an instance has no graph to take nodes from', () => {
    materialDocuments.useEntries.setState(state => ({
      entries: {
        ...state.entries,
        [PATH]: {
          ...state.entries[PATH],
          value: newInstance('Materials/Iron.mtlx'),
        } as (typeof state.entries)[string],
      },
    }))
    render(
      <>
        <MaterialPaletteActions />
        <MaterialPalettePanel />
      </>,
    )
    const why = i18n.t('material.paletteNeeds.instance')
    expect(screen.getByText(why)).not.toBeNull()
    const fold = screen.getByRole('button', { name: i18n.t('inspector.unfoldAll') })
    expect(fold.getAttribute('aria-disabled')).toBe('true')
    expect(fold.getAttribute('data-tooltip-content')).toContain(why)
  })

  it('opens a folded family while a search runs: what it finds is never hidden', async () => {
    render(<MaterialPalettePanel />)
    await userEvent.click(screen.getByRole('button', { name: /Paramètres/ }))
    await userEvent.click(screen.getByRole('button', { name: /Basique/ }))
    await userEvent.type(screen.getByRole('searchbox'), 'scalaire')
    // Found once, though Basic and Parameters both hold it.
    expect(rowsNamed(/Paramètre scalaire/)).toHaveLength(1)
  })
})
