// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { TFunction } from 'i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS, folderForRole } from '@shared/domain/folderRole'
import { CREATABLES, kindFacts, type CreatableKind } from '@/features/document/creatable'
import { i18n } from '@/i18n/i18n'
import { TRASH } from '@/model/project'
import { emptyLevel } from '@/model/factory'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { ContentMenuRows, creationRows } from './ContentMenuRows'

/**
 * The Content Browser's « + » offers what the folder one stands in is for: read off each kind's
 * role in `creatable.ts`, so a kind added there appears in its folder with nothing changed here.
 */

const { createDocumentOfKind } = vi.hoisted(() => ({
  createDocumentOfKind: vi.fn((_kind: string, _folder: string | null) => Promise.resolve()),
}))
vi.mock('@/features/document/newDocument', () => ({ createDocumentOfKind }))

// `as`: the bundle's own function, which the rows read as any window's.
const t = i18n.t.bind(i18n) as unknown as TFunction

const keys = (folder: string) => creationRows(folder, t).map(row => row.key)
const madeIn = (folder: string): string[] =>
  keys(folder)
    .filter(key => key.startsWith('new-'))
    .map(key => key.slice('new-'.length))
const kindsOf = (kinds: readonly CreatableKind[]) => [...kinds]

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({ project: null, roles: { ...DEFAULT_ROLE_PATHS } })
})

describe('what the « + » makes', () => {
  it('is what the open folder’s role makes, between New folder and Import', () => {
    expect(keys('Effects')).toEqual(['newFolder', 'new-particleSystem', 'import'])
    expect(madeIn('Skyboxes')).toEqual(['skybox'])
  })

  // A sky is the sky module's backdrop: its folder makes nothing while the project switches it off.
  it('makes no sky while the project switches the sky off, its folder kept for Import', () => {
    useProjectStore.setState({ project: projectOfModules({ sky: false }) })

    expect(keys('Skyboxes')).toEqual(['newFolder', 'import'])
    expect(madeIn('')).toEqual(CREATABLES.filter(kind => kind !== 'skybox'))
  })

  it('in Images, a new image beside Import', () => {
    expect(keys('Images')).toEqual(['newFolder', 'new-texture', 'import'])
  })

  it.each(['Audio', 'Video', 'Terrain'])('in %s, nothing to make: only Import', folder => {
    expect(keys(folder)).toEqual(['newFolder', 'import'])
  })

  // Read off the kinds table: a kind added there is offered in its folder, with no line here.
  it.each(CREATABLES)('offers a %s in the folder of its role', kind => {
    const { role } = kindFacts(kind)
    const folder = folderForRole(role, useProjectStore.getState().roles)

    expect(madeIn(folder)).toContain(kind)
    expect(madeIn(folder)).toEqual(CREATABLES.filter(one => kindFacts(one).role === role))
  })

  it('offers every kind at the project’s root, and in a folder of no role', () => {
    expect(madeIn('')).toEqual(kindsOf(CREATABLES))
    expect(madeIn('Notes/Old')).toEqual(kindsOf(CREATABLES))
  })

  it('follows the role of the folder that holds a subfolder', () => {
    expect(madeIn('Effects/Fire/Sparks')).toEqual(['particleSystem'])
    expect(madeIn('Images/Icons')).toEqual(['texture'])
  })

  // The marker is what binds a role: its name on disk says nothing.
  it('reads the role where the project keeps it, not by the folder’s name', () => {
    useProjectStore.setState({ roles: { ...DEFAULT_ROLE_PATHS, effects: 'Art/FX' } })

    expect(madeIn('Art/FX')).toEqual(['particleSystem'])
    expect(madeIn('Art')).toEqual(kindsOf(CREATABLES))
    expect(madeIn('Effects')).toEqual(kindsOf(CREATABLES))
  })

  it('takes the deepest role when one role’s folder holds another’s', () => {
    useProjectStore.setState({ roles: { ...DEFAULT_ROLE_PATHS, effects: 'Scripts/FX' } })

    expect(madeIn('Scripts/FX/Sparks')).toEqual(['particleSystem'])
    expect(madeIn('Scripts/Other')).toEqual(['script'])
  })

  it('opens the window on that kind, in this folder', () => {
    const row = creationRows('Effects/Fire', t).find(one => one.key === 'new-particleSystem')

    row?.onSelect?.(() => undefined)

    expect(createDocumentOfKind).toHaveBeenCalledWith('particleSystem', 'Effects/Fire')
  })

  it('says each row as the window does, and explains it in other words', () => {
    for (const kind of CREATABLES) {
      const row = creationRows('', t).find(one => one.key === `new-${kind}`)
      expect(row?.label).toBe(t(`documents.newByKind.${kind}`))
      expect(JSON.stringify(row?.tip)).not.toContain(`"${row?.label ?? ''}"`)
      expect(row?.tip).toBeTruthy()
    }
  })

  // One entry point: the « + » of the Collections row, and its menu, make a collection.
  it('makes files and folders only, never a collection', () => {
    for (const folder of ['', 'Effects', 'Images'])
      expect(keys(folder), folder).not.toContain('newCollection')
  })

  it('greys what would be made in the trash', () => {
    const rows = creationRows(TRASH, t)

    expect(rows.find(one => one.key === 'new-level')?.disabled).toBe(true)
    expect(rows.find(one => one.key === 'import')?.disabled).toBe(true)
  })
})

describe('a folder’s context menu', () => {
  const rowsOn = (folder: string) => {
    render(
      <ContentMenuRows target={{ folder, entries: [], creates: true }} onClose={() => undefined} />,
    )
    return screen.getAllByRole('menuitem').map(row => row.textContent)
  }

  it('offers what the + offers there', () => {
    const rows = rowsOn('Effects')

    expect(rows).toContain(t('documents.newByKind.particleSystem'))
    expect(rows).not.toContain(t('documents.newByKind.level'))
  })

  it('offers a new image in a folder of pictures, and still imports', () => {
    const rows = rowsOn('Images')

    expect(rows).toContain(t('content.menu.import'))
    expect(rows).toContain(t('documents.newByKind.texture'))
    for (const kind of CREATABLES.filter(one => one !== 'texture'))
      expect(rows).not.toContain(t(`documents.newByKind.${kind}`))
  })
})

describe('what a greyed row of the Content Browser says', () => {
  const groups = (entries: readonly Record<string, unknown>[]) => {
    render(
      <ContentMenuRows
        target={{ folder: '', entries, creates: false, searched: false } as never} // what these rows read
        onClose={vi.fn()}
      />,
    )
  }
  const tipOf = (label: string) =>
    screen
      .getByRole('menuitem', { name: new RegExp(`^${label}`) })
      .getAttribute('data-tooltip-content')

  it('in the trash, says to restore first', () => {
    const rows = creationRows(TRASH, t)
    expect(rows.find(one => one.key === 'import')?.tip['data-tooltip-content']).toBe(
      'Pas dans la corbeille : choisissez d’abord un autre dossier.',
    )
  })

  it('wants a single file for what acts on one', () => {
    groups([
      { path: 'a.png', kind: 'file', asset: 'texture', name: 'a.png' },
      { path: 'b.png', kind: 'file', asset: 'texture', name: 'b.png' },
    ])
    expect(tipOf('Renommer(?! en masse)')).toBe('Sélectionnez un seul fichier.')
    expect(tipOf('Informations')).toBe('Sélectionnez un seul fichier.')
  })

  it('wants two files for a bulk rename', () => {
    groups([{ path: 'a.png', kind: 'file', asset: 'texture', name: 'a.png' }])
    expect(tipOf('Renommer en masse')).toBe('Sélectionnez au moins deux fichiers.')
  })

  // The Content Browser stands in an open project: the scene is what may be missing.
  it('says to open a scene, then that no actor uses it', () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    useLevelStore.setState({ level: null })
    groups([{ path: 'a.png', kind: 'file', asset: 'texture', name: 'a.png' }])
    expect(tipOf('Sélectionner les acteurs')).toBe('Ouvrez d’abord une scène.')
    useProjectStore.setState({ fs: null })
  })

  it('says no actor of the open scene uses it', () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    useLevelStore.setState({ level: emptyLevel('Scène') })
    groups([{ path: 'a.png', kind: 'file', asset: 'texture', name: 'a.png' }])
    expect(tipOf('Sélectionner les acteurs')).toBe('Aucun acteur de la scène ne l’utilise.')
    useLevelStore.setState({ level: null })
    useProjectStore.setState({ fs: null })
  })
})
