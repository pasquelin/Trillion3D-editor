// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiFileOutline } from '@mdi/js'
import { fireEvent, render } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { EntryCard } from './EntryCard'

const card = (props: Partial<Parameters<typeof EntryCard>[0]> = {}) => {
  const onPickUp = vi.fn()
  const { container } = render(
    <EntryCard
      name="facade.jpg"
      icon={mdiFileOutline}
      kind="file"
      open={false}
      dragIds={['Images/facade.jpg']}
      pickable
      accepts={false}
      onDropInto={vi.fn()}
      onPickUp={onPickUp}
      onRelease={vi.fn()}
      {...props}
    />,
  )

  const tile = container.querySelector('[draggable]')
  if (!(tile instanceof HTMLElement)) throw new Error('no tile')
  return { tile, onPickUp }
}

describe('EntryCard', () => {
  /**
   * The gesture starts on the `<img>`, never on the card: a picture is natively draggable, so
   * `draggable={false}` on the card does not stop it and the handler has to read `pickable`
   * itself. What the studio keeps for itself was draggable by its preview.
   */
  it('refuses a drag started on the picture of a card that may not be picked up', () => {
    const { tile, onPickUp } = card({ pickable: false, preview: 'ai-desktop-studio://thumb/x' })
    const picture = tile.querySelector('img')

    fireEvent.dragStart(picture!, { dataTransfer: dragTransfer() })

    expect(onPickUp).not.toHaveBeenCalled()
  })

  it('carries a drag started on the picture of a card that may', () => {
    const { tile, onPickUp } = card({ preview: 'ai-desktop-studio://thumb/x' })

    fireEvent.dragStart(tile.querySelector('img')!, { dataTransfer: dragTransfer() })

    expect(onPickUp).toHaveBeenCalledWith(['Images/facade.jpg'])
  })

  /**
   * One tile has to say both what the entry is and what it holds: neither the framed square the
   * grid drew before, nor a silhouette that hides the picture.
   */
  it('cuts the thumbnail of a file to the document silhouette', () => {
    const { tile } = card({ preview: 'ai-desktop-studio://thumb/x' })

    expect(tile.querySelector('img')?.className).toContain('document-cutout')
  })

  /**
   * A material's sphere, a model: shot alone on a transparent ground, the silhouette clipped the
   * sphere and drew the file shape back around it. The author asked for the sphere alone.
   */
  it('shows a picture of its subject alone uncut', () => {
    const { tile } = card({ name: 'Rust.mtlx', clear: true, preview: '/@project/p1/thumb.png' })

    expect(tile.querySelector('img')?.className).not.toContain('document-cutout')
  })

  it('draws the shape of its kind while that picture is drawn, and when it fails', () => {
    const waiting = card({ clear: true }).tile
    expect(waiting.querySelector('img')).toBeNull()
    expect(waiting.querySelector('svg')).not.toBeNull()

    const { tile } = card({ clear: true, preview: '/@project/p1/thumb.png' })
    // One retry for a picture the editor serves, then the shape.
    fireEvent.error(tile.querySelector('img')!)
    fireEvent.error(tile.querySelector('img')!)

    expect(tile.querySelector('img')).toBeNull()
    expect(tile.querySelector('svg')).not.toBeNull()
  })

  it('refuses a drag while the name is being typed', () => {
    const { tile, onPickUp } = card({ onRename: vi.fn() })

    fireEvent.dragStart(tile, { dataTransfer: dragTransfer() })

    expect(onPickUp).not.toHaveBeenCalled()
  })
})
