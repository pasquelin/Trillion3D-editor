// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { i18n } from '@/i18n/i18n'
import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import type { ActorFile } from './actorFileRows'
import { outlinerMenuRows } from './outlinerMenu'

const crate: Actor = { ...createActor('mesh', { name: 'Crate' }), id: 'crate' }

const rows = (
  actor: Actor = crate,
  canUngroup = false,
  canPaste = false,
  files: readonly ActorFile[] = [],
) =>
  outlinerMenuRows({
    actor,
    canUngroup,
    canFrame: true,
    canPaste,
    hasChildren: false,
    locked: false,
    files,
    t: i18n.t,
    onRename: vi.fn(),
  })

describe('what the Outliner offers to do with an actor', () => {
  it('offers the studio’s rows in its order, with the clipboard, selection and floor rows', () => {
    expect(rows().map(row => row.label)).toEqual([
      'Renommer l’objet',
      'Couper',
      'Copier',
      'Coller',
      'Dupliquer',
      'Grouper',
      'Dégrouper',
      'Sélectionner les enfants',
      'Sélectionner tous les descendants',
      'Sélectionner la même sorte',
      'Rechercher dans le navigateur de contenu',
      'Cadrer la sélection',
      'Isoler la sélection',
      'Poser au sol',
      'Piloter l’acteur',
      'Verrouiller le déplacement',
      'Masquer l’objet',
      'Supprimer',
    ])
  })

  it('opens the avatar a Player Start spawns from its first row, the rest left as every actor’s', () => {
    const start: Actor = { ...createActor('playerStart', { name: 'PlayerStart' }), id: 'start' }
    const avatar: ActorFile = { path: 'Avatars/Hero.avatar.json', kind: 'avatar', compiled: false }
    const offered = rows(start, false, false, [avatar])
    expect(offered[0]?.label).toBe('Ouvrir Hero')
    expect(offered.slice(1).map(row => row.key)).toEqual(rows().map(row => row.key))
  })

  it('opens each file an actor is made of from a row of its own, named as the browser names it', () => {
    const files: ActorFile[] = [
      { path: 'Models/Hero', kind: 'model', compiled: true },
      { path: 'Scripts/Path.ts', kind: 'script', compiled: false },
    ]
    const offered = rows(crate, false, false, files)
    expect(offered.slice(0, 2).map(row => row.label)).toEqual(['Ouvrir Hero', 'Ouvrir Path'])
    expect(Object.values(offered[1]?.tip ?? {}).join(' ')).toContain('Scripts/Path.ts')
    expect(offered.slice(2).map(row => row.key)).toEqual(rows().map(row => row.key))
  })

  it('greys Dégrouper without a group in the selection, rather than dropping it', () => {
    expect(rows().find(row => row.key === 'scene.ungroup')?.disabled).toBe(true)
    expect(rows(crate, true).find(row => row.key === 'scene.ungroup')?.disabled).toBe(false)
  })

  it('greys Coller while nothing is copied, and the children rows under a leaf', () => {
    expect(rows().find(row => row.key === 'scene.paste')?.disabled).toBe(true)
    expect(rows(crate, false, true).find(row => row.key === 'scene.paste')?.disabled).toBe(false)
    expect(rows().find(row => row.key === 'scene.selectChildren')?.disabled).toBe(true)
  })

  it('flips the eye row’s words for a hidden actor, and keeps the menu’s length', () => {
    const hidden = rows({ ...crate, visible: false })
    expect(hidden).toHaveLength(rows().length)
    expect(hidden.map(row => row.label)).toContain('Afficher l’objet')
  })

  it('shows each command’s key, and explains rather than repeats', () => {
    const group = rows().find(row => row.key === 'scene.group')
    // ⌘G here, Ctrl+G away from a Mac: the letter is what does not move.
    expect(group?.shortcut).toMatch(/G$/)
    expect(rows().find(row => row.key === 'rename')?.shortcut).toBe('F2')
    for (const row of rows()) expect(Object.values(row.tip).join(' ')).not.toBe(row.label)
  })
})
