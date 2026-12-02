// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { useViewportClips } from '@/features/animation/viewportClips'
import { DetailsTargetsContext } from '@/features/details/detailsTargets'
import { createActor } from '@/model/factory'
import { PLAY_RATE, type ActorOf, type ModelAnimation } from '@/model/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { ModelAnimationSection } from './ModelAnimationSection'

const HERO = 'Models/Hero/native/full/manifest.json'

function modelPlaying(animation: ModelAnimation): ActorOf<'model'> {
  const base = createActor('model', { name: 'Hero' })
  if (base.kind !== 'model') throw new Error('a model actor')
  return { ...base, source: HERO, animation }
}

const row = (id: string) => document.querySelector(`[data-sc="field:${id}"]`)
/** A slider wears its waiting state on what holds the handle, a field on itself. */
const greyed = (id: string) => row(id)?.closest('[aria-disabled="true"]') != null

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  useViewportClips.setState({ byActor: {} })
})

describe('Details › Animation, the rows of a clip', () => {
  it('gives a clip of known length a Start slider that ends with the clip', () => {
    const actor = modelPlaying({ mode: 'asset', clip: 'Walk' })
    useViewportClips.setState({ byActor: { [actor.id]: [{ name: 'Walk', duration: 1.5 }] } })

    render(<ModelAnimationSection actor={actor} />)

    expect(row('animation.start')?.getAttribute('role')).toBe('slider')
    expect(row('animation.start')?.getAttribute('aria-valuemax')).toBe('1.5')
  })

  // The panel only knows the length of a model's own clips: a motion file is read by the animator.
  it('leaves Start a number on a motion file, whose length the panel does not know', () => {
    render(
      <ModelAnimationSection actor={modelPlaying({ mode: 'asset', clip: 'Animations/Run.glb' })} />,
    )

    expect(row('animation.start')).not.toBeNull()
    expect(row('animation.start')?.getAttribute('role')).not.toBe('slider')
  })

  it('leaves Start a number on a clip of no length, which no slider can span', () => {
    const actor = modelPlaying({ mode: 'asset', clip: 'Pose' })
    useViewportClips.setState({ byActor: { [actor.id]: [{ name: 'Pose', duration: 0 }] } })

    render(<ModelAnimationSection actor={actor} />)

    expect(row('animation.start')?.getAttribute('role')).not.toBe('slider')
  })

  it('bounds the Speed slider by what the document accepts', () => {
    render(
      <ModelAnimationSection actor={modelPlaying({ mode: 'asset', clip: 'Animations/Run.glb' })} />,
    )

    expect(row('animation.playRate')?.getAttribute('role')).toBe('slider')
    expect(row('animation.playRate')?.getAttribute('aria-valuemin')).toBe(String(PLAY_RATE.min))
    expect(row('animation.playRate')?.getAttribute('aria-valuemax')).toBe(String(PLAY_RATE.max))
  })

  it('greys the playing rows while no clip is chosen, saying to choose one', () => {
    render(<ModelAnimationSection actor={modelPlaying({ mode: 'asset' })} />)

    expect(greyed('animation.clip')).toBe(false)
    for (const id of ['animation.loop', 'animation.playRate', 'animation.playing']) {
      expect(greyed(id), id).toBe(true)
    }
    expect(greyed('animation.start')).toBe(true)
    expect(row('animation.loop')?.getAttribute('data-tooltip-content')).toContain('« Clip »')
  })

  it('takes the playing rows back once a clip is chosen', () => {
    render(
      <ModelAnimationSection actor={modelPlaying({ mode: 'asset', clip: 'Animations/Run.glb' })} />,
    )

    for (const id of [
      'animation.loop',
      'animation.playRate',
      'animation.playing',
      'animation.start',
    ])
      expect(greyed(id), id).toBe(false)
  })
})

describe('Details › Animation, several models or none', () => {
  const noModel = (animation: ModelAnimation) => ({ ...modelPlaying(animation), source: '' })

  it('greys everything while the actor names no model, saying which row to set', () => {
    render(<ModelAnimationSection actor={noModel({ mode: 'asset', clip: 'Walk' })} />)

    for (const id of ['animation.mode', 'animation.clip', 'animation.loop', 'animation.start'])
      expect(greyed(id), id).toBe(true)
    expect(row('animation.mode')?.getAttribute('data-tooltip-content')).toContain('Modèle compilé')
    const open = screen.getByRole('button', { name: /Ouvrir ses mouvements/ })
    expect(open.getAttribute('aria-disabled')).toBe('true')
  })

  it('takes the rows back when one of the models edited together has a clip', () => {
    const anchor = modelPlaying({ mode: 'asset' })
    const peer = modelPlaying({ mode: 'asset', clip: 'Animations/Run.glb' })
    const targets = { ids: [peer.id, anchor.id], actors: [peer, anchor], sameKind: true }

    render(
      <DetailsTargetsContext.Provider value={targets}>
        <ModelAnimationSection actor={anchor} />
      </DetailsTargetsContext.Provider>,
    )

    expect(greyed('animation.loop')).toBe(false)
  })
})

describe('Details › Animation, a graph', () => {
  it('greys opening the graph while no graph is chosen, saying why', () => {
    render(<ModelAnimationSection actor={modelPlaying({ mode: 'graph' })} />)

    const open = screen.getByRole('button', { name: 'Ouvrir' })
    expect(open.getAttribute('aria-disabled')).toBe('true')
    expect(open.getAttribute('data-tooltip-content')).toContain('ne tient aucun fichier')
  })
})
