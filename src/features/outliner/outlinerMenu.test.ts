// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { i18n } from '@/i18n/i18n'
import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { outlinerMenuRows } from './outlinerMenu'

const crate: Actor = { ...createActor('mesh', { name: 'Crate' }), id: 'crate' }

const rows = (actor: Actor = crate, canUngroup = false, canPaste = false) =>
  outlinerMenuRows({
    actor,
    canUngroup,
    canFrame: true,
    canPaste,
    hasChildren: false,
    locked: false,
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
