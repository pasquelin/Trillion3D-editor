// @vitest-environment jsdom
// SPDX-License-Identifier: MIT
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AnimationGraph } from '@shared/domain/animationGraph'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { ANIMATION_GRAPH_ACTIONS } from '../actions'
import { animationGraphDocuments } from '../animationGraphDocuments'
import { AnimationGraphDocument } from './AnimationGraphDocument'

/**
 * Ported from AI Desktop Studio's `AnimationGraphDocument.test.tsx`: the desktop bridge becomes a
 * project file in memory, and ⌘S the `animationGraph.save` action its key runs.
 */

const PATH = 'Animations/character.anim.json'
const CHARACTER = animationGraphPreset('character')
const JSON_LABEL = 'JSON du graphe d’animation'

const holding = (graph: unknown, fs?: (held: FileSystem) => FileSystem) => {
  const held = memoryFileSystem(graph === undefined ? {} : { [PATH]: JSON.stringify(graph) })
  useProjectStore.setState({ fs: fs ? fs(held) : held })
  return held
}

/** ⌘S, as the key runs it: the editor has no save button — a file view saves like a document. */
const save = async (): Promise<boolean> => {
  let answered = false
  await act(async () => {
    answered = (await runAction('animationGraph.save', { path: PATH })).ok
  })
  return answered
}

const onDisk = async (fs: FileSystem): Promise<AnimationGraph> => {
  // `as`: the file was written by the save under test, from a graph the parser accepted.
  return (await readJson(fs, PATH)) as AnimationGraph
}

const openJson = async (): Promise<HTMLElement> => {
  await userEvent.click(screen.getByRole('tab', { name: 'JSON' }))
  return screen.getByRole('textbox', { name: JSON_LABEL })
}

beforeAll(() => {
  if (!actionNamed('animationGraph.save')) registerActions(ANIMATION_GRAPH_ACTIONS)
})

beforeEach(() => animationGraphDocuments.forget(PATH))

describe('the animation graph editor', () => {
  /**
   * 🛑 The text was the WHOLE editor: a graph was read by scrolling JSON, where a control map of
   * the same project offered forms. Both wear one shell now, and both open on what the file does.
   */
  it('opens on what the graph plays, rather than on its text', async () => {
    holding(CHARACTER)

    render(<AnimationGraphDocument path={PATH} />)

    expect(await screen.findByText('idle')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: JSON_LABEL })).not.toBeInTheDocument()
  })

  it('reports a read failure instead of leaving an empty editor behind', async () => {
    holding(undefined)

    render(<AnimationGraphDocument path={PATH} />)

    expect(await screen.findByText('Ce graphe d’animation n’a pas pu être lu.')).toBeInTheDocument()
  })

  it('edits a state as a field, and writes the graph the forms hold', async () => {
    const fs = holding(CHARACTER)
    render(<AnimationGraphDocument path={PATH} />)
    await screen.findByText('idle')

    await userEvent.click(screen.getByRole('tab', { name: 'Expert' }))
    const speed = screen.getAllByRole('spinbutton', { name: 'Vitesse' })[0]
    if (!speed) throw new Error('no speed field drawn for the first state')
    await userEvent.clear(speed)
    await userEvent.type(speed, '2')
    await save()

    expect((await onDisk(fs)).layers[0]?.states[0]?.speed).toBe(2)
  })

  it('validates and saves an edited text', async () => {
    const fs = holding(CHARACTER)
    render(<AnimationGraphDocument path={PATH} />)
    await screen.findByText('idle')

    const source = await openJson()
    fireEvent.change(source, {
      target: { value: JSON.stringify({ ...CHARACTER, id: 'hero' }, null, 2) },
    })
    await save()

    expect(await onDisk(fs)).toEqual({ ...CHARACTER, id: 'hero' })
  })

  it('keeps a graph the runtime would refuse off disk, and explains the refusal', async () => {
    const fs = holding(CHARACTER)
    render(<AnimationGraphDocument path={PATH} />)
    await screen.findByText('idle')

    const source = await openJson()
    fireEvent.change(source, { target: { value: JSON.stringify({ ...CHARACTER, layers: [] }) } })
    await save()

    expect(
      await screen.findByText('Le JSON ne décrit pas un graphe d’animation valide.'),
    ).toBeInTheDocument()
    expect(await onDisk(fs)).toEqual(CHARACTER)
  })

  /** A file the disk would not take is not a file the author mistyped. */
  it('says the disk refused the write, rather than blaming what was typed', async () => {
    holding(CHARACTER, held => ({ ...held, write: () => Promise.reject(new Error('disk full')) }))
    render(<AnimationGraphDocument path={PATH} />)
    await screen.findByText('idle')

    expect(await save()).toBe(false)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce graphe d’animation n’a pas pu être écrit sur le disque.',
    )
  })

  it('does not replace edits typed while an earlier save is pending', async () => {
    const pending: { finish: (() => void) | null } = { finish: null }
    holding(CHARACTER, held => ({
      ...held,
      write: (path, data) =>
        new Promise<void>(resolve => {
          pending.finish = () => void held.write(path, data).then(resolve)
        }),
    }))
    render(<AnimationGraphDocument path={PATH} />)
    await screen.findByText('idle')
    const source = await openJson()
    fireEvent.change(source, { target: { value: JSON.stringify({ ...CHARACTER, id: 'hero' }) } })
    const saving = runAction('animationGraph.save', { path: PATH })
    await waitFor(() => expect(pending.finish).not.toBeNull())
    fireEvent.change(source, { target: { value: JSON.stringify({ ...CHARACTER, id: 'pilot' }) } })

    await act(async () => {
      pending.finish?.()
      await saving
    })

    expect(source).toHaveValue(JSON.stringify({ ...CHARACTER, id: 'pilot' }))
  })
})
