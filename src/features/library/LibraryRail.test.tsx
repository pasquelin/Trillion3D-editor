// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { LibraryRail } from './LibraryRail'

// The catalog holds no family of a single template: one is handed over to read the singular.
vi.mock('./libraryCatalog', async importOriginal => ({
  ...(await importOriginal<typeof import('./libraryCatalog')>()),
  familiesOf: () => [
    { id: 'fire', templates: ['torch'] },
    { id: 'smoke', templates: ['puff', 'plume'] },
  ],
}))

describe('the families of the library column', () => {
  it('says what a family shows, in the singular when it holds one template', () => {
    render(
      <LibraryRail
        kinds={['particleSystem']}
        kind="particleSystem"
        family={null}
        onPick={vi.fn()}
      />,
    )

    expect(screen.getByText('Feu').closest('button')).toHaveAttribute(
      'data-tooltip-content',
      'Montre le seul modèle de la famille Feu',
    )
    expect(screen.getByText('Fumée').closest('button')).toHaveAttribute(
      'data-tooltip-content',
      'Montre les 2 modèles de la famille Fumée',
    )
  })
})
