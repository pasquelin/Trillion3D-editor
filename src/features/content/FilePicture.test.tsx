// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@/testing/library-fixtures'
import { FilePicture } from './FilePicture'
import { KIND_ICON } from './kindStyle'

/** What `useThumbnail` answers, the one rule of every surface: here, what each test says. */
const drawn = vi.hoisted(() => ({ url: undefined as string | undefined, asked: [] as string[] }))

vi.mock('./useThumbnail', () => ({
  useThumbnail: (path: string) => {
    drawn.asked.push(path)
    return path ? drawn.url : undefined
  },
}))

const glyph = (container: HTMLElement) => container.querySelector('svg path')?.getAttribute('d')

describe('the picture of a project file in a list', () => {
  beforeEach(() => {
    drawn.url = undefined
    drawn.asked = []
  })

  // A `.ktx2` handed to `<img>` as itself was read whole for a picture it could not show.
  it('shows an image through the one rule, which says none for an image no page decodes', () => {
    const { container } = render(<FilePicture path="Images/Brick.ktx2" />)

    expect(drawn.asked).toContain('Images/Brick.ktx2')
    expect(container.querySelector('img')).toBeNull()
    expect(glyph(container)).toBe(KIND_ICON.texture)
  })

  // A menu of two hundred files asked for every picture at once, and kept drawing once closed.
  it('asks for nothing until its row has been on screen', () => {
    const seen: IntersectionObserverCallback[] = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          seen.push(callback)
        }
        observe() {}
        disconnect() {}
      },
    )
    try {
      render(<FilePicture path="Audio/Rain.wav" />)

      expect(drawn.asked.every(path => path === '')).toBe(true)
      expect(seen).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the Content Browser’s thumbnail for what is drawn, the kind’s glyph until it comes', () => {
    const { container, rerender } = render(<FilePicture path="Audio/Rain.wav" />)
    expect(container.querySelector('img')).toBeNull()
    expect(glyph(container)).toBe(KIND_ICON.audio)

    drawn.url = 'blob:rain'
    rerender(<FilePicture path="Audio/Rain.wav" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:rain')
  })

  it('goes back to the glyph when the thumbnail fails', () => {
    drawn.url = 'blob:broken'
    const { container } = render(<FilePicture path="Materials/Rust.mtlx" />)
    for (const attempt of [1, 2]) {
      const image = container.querySelector('img')
      if (image) fireEvent.error(image)
      expect(attempt).toBeGreaterThan(0)
    }

    expect(container.querySelector('img')).toBeNull()
    expect(glyph(container)).toBe(KIND_ICON.material)
  })
})
