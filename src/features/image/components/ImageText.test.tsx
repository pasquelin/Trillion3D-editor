// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { render } from '@/testing/library-fixtures'
import { groupLayer, IDENTITY, pixelLayer, textLayer } from '@/engines/canvas/canvasState'
import { useCanvasViews } from '@/stores/canvasViews'
import { control, PICTURE, resetPictures, showPicture } from './imagePanels-fixtures'
import { ImageText } from './ImageText'

/** The caption typed into: what its field is laid over is where the engine draws it. */
describe('the field a caption is typed in', () => {
  beforeEach(() => {
    resetPictures()
    useCanvasViews.getState().setViewport(PICTURE, { x: 10, y: 20, scale: 2 })
  })

  const caption = textLayer('words', 'Bonjour', { x: 30, y: 40 })

  it('lies over the caption, the view’s pan and zoom applied', () => {
    showPicture([pixelLayer('bg', 'Fond'), caption], 'words')
    render(<ImageText path={PICTURE} layer={caption} label="Texte" onDone={() => {}} />)

    expect(control('canvas.text').style).toMatchObject({ left: '70px', top: '100px' })
  })

  // A caption in a moved group is drawn where the group put it, and typed there too.
  it('follows the group the caption hangs in', () => {
    const group = { ...groupLayer('g', 'Groupe', [caption]), transform: { ...IDENTITY, x: 200 } }
    showPicture([pixelLayer('bg', 'Fond'), group], 'words')
    render(<ImageText path={PICTURE} layer={caption} label="Texte" onDone={() => {}} />)

    expect(control('canvas.text').style).toMatchObject({ left: '470px', top: '100px' })
  })
})
