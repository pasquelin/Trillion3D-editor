// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { useDialogStore } from '@/features/shell/dialogStore'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { ModuleOffNote } from './ModuleOffNote'

beforeEach(() => useDialogStore.setState({ stack: [] }))

describe('the page of a module switched off', () => {
  // A settings page asked for by name while its module is off: a person is lost nowhere.
  it('says which module keeps it off, and opens the Modules window a click away', async () => {
    render(<ModuleOffNote name="physics" />)

    expect(screen.getByText(/Ceci appartient au module Physique/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir Modules' }))

    expect(useDialogStore.getState().stack.map(item => item.kind)).toEqual(['modules'])
  })

  // A module the engine adds tomorrow, with no word of the editor's yet: named by its own.
  it('names a module the editor has no word for by the engine’s name', () => {
    render(<ModuleOffNote name="weather" />)

    expect(screen.getByText(/Ceci appartient au module weather/)).toBeInTheDocument()
  })
})
