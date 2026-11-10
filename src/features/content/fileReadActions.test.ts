import { beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { FILE_READ_ACTIONS } from './fileReadActions'

/** What the image editor is asked to open, standing in for it. */
const painted = vi.fn()

beforeAll(() => {
  registerActions([
    ...FILE_READ_ACTIONS.filter(action => ['files.open', 'files.reveal'].includes(action.name)),
    defineAction({
      name: 'image.open',
      title: 'actions.image.open',
      description: 'Opens a picture.',
      input: z.object({ path: z.string() }),
      risk: 'read',
      run: ({ path }) => {
        painted(path)
        return { path }
      },
    }),
  ])
})

describe('files.open', () => {
  // A picture inside a model is no file of the project: a field holding one opens it all the same.
  it('opens an image a model carries in the image editor, as image.open does', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ 'Models/Car.glb': 'glb' }) })

    const answer = await runAction('files.open', { path: 'Models/Car.glb#images/2.png' })

    expect(answer).toMatchObject({ ok: true, data: { opened: 'image' } })
    expect(painted).toHaveBeenCalledWith('Models/Car.glb#images/2.png')
  })
})

describe('files.reveal', () => {
  // The image is in the model's file, which is what the Content Browser can show.
  it('shows the model file an image it carries is in', async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ 'Models/Car.glb': 'glb' }) })

    const answer = await runAction('files.reveal', { path: 'Models/Car.glb#images/2.png' })

    expect(answer).toMatchObject({ ok: true, data: { path: 'Models/Car.glb' } })
  })
})
