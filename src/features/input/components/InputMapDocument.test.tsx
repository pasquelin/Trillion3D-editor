// @vitest-environment jsdom
// SPDX-License-Identifier: MIT
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { InputMap } from '@shared/domain/inputMap'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { INPUT_MAP_ACTIONS } from '../actions'
import { inputMapDocuments } from '../inputMapDocuments'
import { InputMapDocument } from './InputMapDocument'

/**
 * Ported from AI Desktop Studio's `InputMapDocument.test.tsx`. ADS reads and writes through its
 * desktop bridge and registers ⌘S with its shell; the editor's file is a project file in memory
 * here, and ⌘S is the `inputMap.save` action — the very call its key and an agent make.
 */

const PATH = 'Controls/character.input.json'
const STUDIO = 'Controls/studio.input.json'

const CHARACTER: InputMap = {
  version: 1,
  id: 'character',
  priority: 0,
  defaultActive: true,
  actions: [
    {
      id: 'jump',
      kind: 'button',
      bindings: [{ device: 'keyboard', code: 'Space' }],
    },
  ],
}

const holding = (files: Record<string, unknown>, fs?: (held: FileSystem) => FileSystem) => {
  const held = memoryFileSystem(
    Object.fromEntries(Object.entries(files).map(([path, value]) => [path, JSON.stringify(value)])),
  )
  useProjectStore.setState({ fs: fs ? fs(held) : held })
  return held
}

/** ⌘S, as the key runs it: the editor has no save button of its own. */
const save = async (path: string): Promise<boolean> => {
  let answered = false
  await act(async () => {
    answered = (await runAction('inputMap.save', { path })).ok
  })
  return answered
}

const onDisk = (fs: FileSystem, path = PATH) => readJson(fs, path)

beforeAll(() => {
  if (!actionNamed('inputMap.save')) registerActions(INPUT_MAP_ACTIONS)
})

beforeEach(() => {
  inputMapDocuments.forget(PATH)
  inputMapDocuments.forget(STUDIO)
})

describe('the input map editor', () => {
  it('loads a map into the simple visual view', async () => {
    holding({ [PATH]: CHARACTER })

    render(<InputMapDocument path={PATH} />)

    expect(await screen.findByText('jump')).toBeInTheDocument()
    expect(screen.getByText(/Space/)).toBeInTheDocument()
  })

  it('reports a read failure instead of leaving a rejected task behind', async () => {
    holding({})

    render(<InputMapDocument path={PATH} />)

    expect(
      await screen.findByText('Cette carte de contrôles n’a pas pu être lue.'),
    ).toBeInTheDocument()
  })

  it('validates and saves an edited JSON view', async () => {
    const fs = holding({ [PATH]: CHARACTER })
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')

    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    const source = screen.getByRole('textbox', { name: 'JSON de la carte' })
    fireEvent.change(source, {
      target: { value: JSON.stringify({ ...CHARACTER, priority: 20 }, null, 2) },
    })
    await save(PATH)

    expect(await onDisk(fs)).toEqual({ ...CHARACTER, priority: 20 })
  })

  it('keeps invalid JSON off disk and explains the refusal', async () => {
    const fs = holding({ [PATH]: CHARACTER })
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')

    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    const source = screen.getByRole('textbox', { name: 'JSON de la carte' })
    fireEvent.change(source, { target: { value: '{' } })
    await save(PATH)

    expect(
      await screen.findByText('Le JSON ne décrit pas une carte de contrôles valide.'),
    ).toBeInTheDocument()
    expect(await onDisk(fs)).toEqual(CHARACTER)
  })

  /**
   * 🛑 Both failures were caught under one message: a refused write read as « this text is not a
   * valid map » over a text that parsed perfectly, and pointed the author at the wrong thing.
   */
  it('says the disk refused, rather than blaming a text that parses', async () => {
    holding({ [PATH]: CHARACTER }, held => ({
      ...held,
      write: () => Promise.reject(new Error('disk full')),
    }))
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')

    expect(await save(PATH)).toBe(false)

    // The BAND, by its role: what a refusal is on this shell, whichever sentence it carries.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cette carte de contrôles n’a pas pu être écrite sur le disque.',
    )
  })

  it('keeps a valid JSON edit when switching back to the expert view before saving', async () => {
    const fs = holding({ [PATH]: CHARACTER })
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')
    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'JSON de la carte' }), {
      target: { value: JSON.stringify({ ...CHARACTER, priority: 42 }) },
    })

    await userEvent.click(screen.getByRole('tab', { name: 'Expert' }))
    await save(PATH)

    expect(await onDisk(fs)).toEqual({ ...CHARACTER, priority: 42 })
  })

  it('does not replace edits typed while an earlier save is pending', async () => {
    const pending: { finish: (() => void) | null } = { finish: null }
    holding({ [PATH]: CHARACTER }, held => ({
      ...held,
      write: (path, data) =>
        new Promise<void>(resolve => {
          pending.finish = () => void held.write(path, data).then(resolve)
        }),
    }))
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')
    await userEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    const source = screen.getByRole('textbox', { name: 'JSON de la carte' })
    fireEvent.change(source, { target: { value: JSON.stringify({ ...CHARACTER, priority: 20 }) } })
    const saving = runAction('inputMap.save', { path: PATH })
    await waitFor(() => expect(pending.finish).not.toBeNull())
    fireEvent.change(source, { target: { value: JSON.stringify({ ...CHARACTER, priority: 30 }) } })

    await act(async () => {
      pending.finish?.()
      await saving
    })

    expect(source).toHaveValue(JSON.stringify({ ...CHARACTER, priority: 30 }))
  })

  /** The editor's own: an agent's edit lands in the open tab, and ⌘Z takes it back. */
  it('shows an action’s edit in the open tab, and undoes it as one step', async () => {
    holding({ [PATH]: CHARACTER })
    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')

    await act(async () => {
      await runAction('inputMap.setAction', {
        path: PATH,
        id: 'dash',
        kind: 'button',
        bindings: [],
      })
    })
    expect(await screen.findByText('dash')).toBeInTheDocument()

    await act(async () => {
      await runAction('inputMap.undo', { path: PATH })
    })
    expect(screen.queryByText('dash')).not.toBeInTheDocument()
  })
})

describe('a context two files carry', () => {
  it('is named on saving, rather than waiting for a Play to drop every script', async () => {
    holding({ [PATH]: CHARACTER, [STUDIO]: CHARACTER })

    render(<InputMapDocument path={STUDIO} />)
    await screen.findByText('jump')
    await save(STUDIO)

    expect(await screen.findByRole('alert')).toHaveTextContent('character')
  })

  it('says nothing when the project holds one file per context', async () => {
    holding({ [PATH]: CHARACTER })

    render(<InputMapDocument path={PATH} />)
    await screen.findByText('jump')
    await save(PATH)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
