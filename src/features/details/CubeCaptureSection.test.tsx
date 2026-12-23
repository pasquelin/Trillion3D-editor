// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { setViewportStatus } from '@/engine/viewportRegistry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { VIEW_ACTIONS } from '@/features/viewport/viewActions'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import { parseLevel, type Actor, type ActorOf, type JsonValue } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { cubeCaptureFields, CubeCaptureSection } from './CubeCaptureSection'

function capture(fields: Partial<ActorOf<'cubeCapture'>> = {}): ActorOf<'cubeCapture'> {
  const actor = createActor('cubeCapture')
  if (actor.kind !== 'cubeCapture') throw new Error('not a cube capture')
  return { ...actor, id: 'room', ...fields }
}

const captures = () =>
  (useLevelStore.getState().level?.actors ?? []).filter(one => one.kind === 'cubeCapture')

const open = (actors: Actor[], engine?: Record<string, JsonValue>) => {
  const level = emptyLevel('Main')
  const settings = engine ? { ...level.settings, engine: { values: engine } } : level.settings
  openLevel('Scenes/Main.scene.json', { ...level, settings, actors })
}

/** The view in front, which captures every capture but `hidden`. */
function viewIn(hidden: string[] = []) {
  const captureReflections = vi.fn((ids: readonly string[]) =>
    ids.filter(id => !hidden.includes(id)),
  )
  const view = { captureReflections, onRenderSize: () => () => undefined }
  // `as`: the members of the view the action reads.
  setViewportStatus('ready', view as unknown as Viewport)
  return captureReflections
}

beforeAll(async () => {
  await serveEngineSchema()
  registerActions([...LEVEL_ACTIONS, ...VIEW_ACTIONS])
})

beforeEach(() => useProjectStore.setState({ fs: memoryFileSystem(), project: null }))

afterEach(() => {
  setViewportStatus('closed')
  closeLevel()
})

describe('the rows of a Cube Capture', () => {
  const waiting = (fields: Partial<ActorOf<'cubeCapture'>>, off?: string) =>
    cubeCaptureFields(capture(fields), off).flatMap(row => (row.blocked ? [row.name] : []))

  it('grey what the other shape reads', () => {
    expect(waiting({ shape: 'box' })).toEqual(['influenceRadius'])
    expect(waiting({ shape: 'sphere' })).toEqual(['boxTransitionDistance'])
  })

  it('keep the brightness alone while it is 0, and nothing while the engine captures none', () => {
    const others = ['shape', 'influenceRadius', 'boxTransitionDistance', 'captureOffset']
    expect(waiting({ brightness: 0 })).toEqual(others)
    expect(waiting({}, 'details.cubeCapture.needs.captures')).toHaveLength(others.length + 1)
  })
})

describe('the Capture button', () => {
  const button = () => screen.getByRole('button', { name: 'Capturer' })

  it('captures the actor shown', async () => {
    const captured = viewIn()
    open([capture()])
    render(<CubeCaptureSection actor={capture()} />)
    fireEvent.click(button())
    await waitFor(() => expect(captured).toHaveBeenCalledWith(['room']))
  })

  it('waits on an actor that shows and gives light', () => {
    open([capture()])
    render(<CubeCaptureSection actor={capture({ visible: false })} />)
    expect(button().getAttribute('aria-disabled')).toBe('true')
  })

  it('waits on the engine’s own switch', async () => {
    open([capture()], { cubeCaptures: false })
    render(<CubeCaptureSection actor={capture()} />)
    await waitFor(() => expect(button().getAttribute('aria-disabled')).toBe('true'))
  })
})

describe('viewport.captureReflections', () => {
  it('captures every capture of the scene, and says which are hidden', async () => {
    viewIn(['den'])
    open([capture(), capture({ id: 'den' })])
    const before = useLevelStore.getState().level
    expect(await runAction('viewport.captureReflections', {}, 'mcp')).toEqual({
      ok: true,
      data: { captured: ['room'], hidden: ['den'] },
    })
    expect(useLevelStore.getState().level).toBe(before)
  })

  it('refuses, with the reason, what captures nothing', async () => {
    const captured = viewIn()
    const refused = async (input: object) => {
      const answer = await runAction('viewport.captureReflections', input, 'mcp')
      return answer.ok ? null : answer.error
    }
    open([{ ...meshActor('box', 'Box'), id: 'box' }])
    expect(await refused({})).toMatch(/no Cube Capture/)
    expect(await refused({ ids: ['box'] })).toMatch(/not a Cube Capture/)
    open([capture()], { cubeCaptures: false })
    expect(await refused({})).toMatch(/cubeCaptures is off/)
    expect(captured).not.toHaveBeenCalled()
  })
})

describe('a Cube Capture in a scene, by the actions an agent runs', () => {
  it('is placed, edited, copied, undone and saved', async () => {
    open([])
    await runAction('level.addActor', { kind: 'cubeCapture' }, 'mcp')
    const [placed] = captures()
    expect(placed).toMatchObject({ shape: 'box' })

    const patch = { shape: 'sphere', influenceRadius: 8, captureOffset: [0, 1, 0] }
    await runAction('level.updateActor', { id: placed?.id, patch }, 'mcp')
    await runAction('level.duplicate', { ids: [placed?.id] }, 'mcp')
    expect(captures()).toHaveLength(2)
    expect(captures()[1]).toMatchObject(patch)

    const { level } = useLevelStore.getState()
    const saved = parseLevel(JSON.parse(JSON.stringify(level)))
    expect(saved.ok && saved.level.actors).toEqual(level?.actors)

    await runAction('level.undo', {}, 'mcp')
    await runAction('level.undo', {}, 'mcp')
    expect(captures()).toHaveLength(1)
    expect(captures()[0]?.shape).toBe('box')
  })

  it('is refused while the project switches the cube captures off', async () => {
    useProjectStore.setState({ project: projectOfModules({ cubeCaptures: false }) })
    open([])
    const added = await runAction('level.addActor', { kind: 'cubeCapture' }, 'mcp')
    expect(added.ok).toBe(false)
    expect(captures()).toHaveLength(0)
  })
})
