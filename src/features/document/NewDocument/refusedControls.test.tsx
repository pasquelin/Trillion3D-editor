// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { BulkRenameDialog } from '@/features/content/BulkRenameDialog'
import { ProblemRow } from '@/features/code/Problems'
import { NewDocumentKinds } from './NewDocumentKinds'
import { NewDocumentStorageField } from './NewDocumentStorageField'

const tip = (element: Element) => element.getAttribute('data-tooltip-content')

describe('where a project is kept', () => {
  it('« Dans un dossier » says this browser cannot, and takes no choice', () => {
    const onChange = vi.fn()
    render(<NewDocumentStorageField value="opfs" onChange={onChange} />)
    const folder = document.querySelector('[data-sc$="newProject.storage.folder"]')
    if (!folder) throw new Error('No such radio')
    expect(folder).toHaveAttribute('aria-disabled', 'true')
    expect(folder).not.toHaveAttribute('disabled')
    const held = folder.closest('label')
    expect(held && tip(held)).toBe('Ce navigateur n’ouvre pas de dossier (Chrome ou Edge).')
    fireEvent.click(folder)
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('the kinds of a document, with no project', () => {
  it('say to open one', () => {
    const onSelect = vi.fn()
    render(
      <NewDocumentKinds
        creatables={['level']}
        selected="level"
        hasProject={false}
        onSelect={onSelect}
        onNewProject={vi.fn()}
      />,
    )
    const scene = screen.getByRole('button', { name: 'Scène' })
    expect(scene).toHaveAttribute('aria-disabled', 'true')
    expect(tip(scene)).toBe('Ouvrez d’abord un projet.')
    fireEvent.click(scene)
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('a bulk rename', () => {
  it('says no name changes, and renames nothing', () => {
    render(<BulkRenameDialog paths={['a.png', 'b.png']} onClose={vi.fn()} />)
    const confirm = screen.getByRole('button', { name: 'Renommer' })
    expect(confirm).toHaveAttribute('aria-disabled', 'true')
    expect(tip(confirm)).toBe('Aucun nom ne change.')
  })
})

describe('a problem with nowhere to go', () => {
  it('takes no press, and stays readable', () => {
    render(
      <ul>
        <ProblemRow
          scId="code.problem"
          tone="text-warning"
          text="Deux cartes se disputent une touche"
          place={null}
          hint={undefined}
          onOpen={null}
        />
      </ul>,
    )
    const row = screen.getByRole('button', { name: /Deux cartes/ })
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(row).not.toHaveAttribute('disabled')
    expect(row.className).not.toContain('opacity-40')
  })
})
