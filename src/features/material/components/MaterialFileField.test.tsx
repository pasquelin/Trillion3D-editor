// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { newFunction, newInstance, newMaterial, type MaterialAsset } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { materialDocuments } from '../materialDocuments'
import { CALLABLE, WEARABLE } from '../useMaterialTypes'
import { MaterialFileField } from './MaterialFileField'

/**
 * The material slot of Details offers only what its action takes: a `functionCall` calls a
 * function, and an instance derives from a material or an instance, never from a function. The
 * texts are French, from the bundle.
 */

const RUST = 'Matières/Rouille.mtlx'
const RUST_INSTANCE = 'Matières/Rouille_Inst.mtlx'
const NOISE = 'Fonctions/Bruit.mtlx'

const file = (path: string, asset: MaterialAsset): Record<string, string> => ({
  [path]: materialText(asset, path),
})

function project(withFunction = true): void {
  // What another suite held stays held: a path read here must be read from these files.
  for (const path of Object.keys(materialDocuments.useEntries.getState().entries))
    materialDocuments.forget(path)
  useProjectStore.setState({
    fs: memoryFileSystem({
      ...file(RUST, newMaterial()),
      ...file(RUST_INSTANCE, newInstance(RUST)),
      ...(withFunction ? file(NOISE, newFunction()) : {}),
    }),
  })
}

const field = (takes: typeof CALLABLE) =>
  render(
    <MaterialFileField
      label="Fonction à appeler"
      hint="Le fichier que ce nœud calcule"
      value={null}
      takes={takes}
      onChange={vi.fn()}
    />,
  )

beforeEach(() => project())

/** The field's list opened, each file beside its picture. */
async function opened() {
  fireEvent.click(screen.getByRole('combobox', { name: 'Fonction à appeler' }))
  await waitFor(() => expect(screen.getByRole('searchbox')).toBeInTheDocument())
}

describe('the material slot of Details', () => {
  it('offers only functions to a function call', async () => {
    field(CALLABLE)
    await opened()

    const row = await screen.findByRole('menuitemradio', { name: 'Bruit.mtlx' })
    expect(row.querySelector('[data-menu-picture]')).not.toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: 'Rouille.mtlx' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('menuitemradio', { name: 'Rouille_Inst.mtlx' }),
    ).not.toBeInTheDocument()
  })

  it('offers no function as a parent', async () => {
    field(WEARABLE)
    await opened()

    expect(await screen.findByRole('menuitemradio', { name: 'Rouille.mtlx' })).toBeInTheDocument()
    expect(
      await screen.findByRole('menuitemradio', { name: 'Rouille_Inst.mtlx' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('menuitemradio', { name: 'Bruit.mtlx' })).not.toBeInTheDocument()
  })

  // A tab closed on « Don’t save » lets its file go: a slot showing it reads it again.
  it('reads again a file let go unsaved, and still offers it', async () => {
    field(CALLABLE)
    await waitFor(() => expect(materialDocuments.entryOf(NOISE)).not.toBeNull())

    materialDocuments.forget(NOISE)

    await waitFor(() => expect(materialDocuments.entryOf(NOISE)).not.toBeNull())
    await opened()
    expect(await screen.findByRole('menuitemradio', { name: 'Bruit.mtlx' })).toBeInTheDocument()
  })

  it('says how to make a function when the project has none', async () => {
    project(false)
    field(CALLABLE)

    expect(await screen.findByText(/Nouveau… › Matière › Fonction/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Fonction à appeler' })).toHaveTextContent(
      'Aucune fonction',
    )
    await opened()
    expect(screen.queryByRole('menuitemradio', { name: 'Rouille.mtlx' })).not.toBeInTheDocument()
  })
})
