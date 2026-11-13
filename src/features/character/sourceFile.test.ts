import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineAction, registerActions } from '@/core/actions/registry'
import type { PageBlock } from '@/features/compile/compileRoute'
import { parseContainer, withGltfJson } from '@/runtime/gltfContainer'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { z } from 'zod'
import { keptOriginalIn, modelFolderOfManifest } from '@/model/compiledModel'
import {
  editSource,
  inModelSourceTurn,
  inSourceTurn,
  restoreOriginal,
  rewriteSource,
} from './sourceFile'

const MODEL = 'Models/Crate/native/full/manifest.json'
const SOURCE = 'Models/Crate.glb'
/** Whether the model keeps its source as it first was: an edit was written into it. */
const hasOriginal = async (manifest: string): Promise<boolean> =>
  (await useProjectStore
    .getState()
    .fs?.stat(keptOriginalIn(modelFolderOfManifest(manifest), '.glb'))) != null
const BUFFER = [1, 2, 3, 4, 5, 6, 7, 8]

/** A `.glb` with one material and a buffer, whose bytes must come through a save unchanged. */
function glbFile(material = 'Wood'): Uint8Array {
  const pad = (text: string) => text + ' '.repeat((4 - (text.length % 4)) % 4)
  const json = new TextEncoder().encode(
    pad(JSON.stringify({ asset: { version: '2.0' }, materials: [{ name: material }] })),
  )
  const bytes = new Uint8Array(12 + 8 + json.length + 8 + BUFFER.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.length, true)
  view.setUint32(12, json.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(json, 20)
  view.setUint32(20 + json.length, BUFFER.length, true)
  view.setUint32(24 + json.length, 0x004e4942, true)
  bytes.set(BUFFER, 28 + json.length)
  return bytes
}

const rebuilt = vi.fn()

/** Why the page cannot compile now, as the test holds it. */
const page = vi.hoisted((): { block: PageBlock | null } => ({ block: null }))
// What reaches the bridge as it loads: the page's block alone, as the test holds it.
vi.mock('@/features/compile/compileAvailability', () => ({
  compileBlock: () => page.block,
  pageBlockNow: () => page.block,
}))

/** Why a compile cannot run now, when it cannot. */
let refusal: string | null = null

beforeAll(() => {
  registerActions([
    defineAction({
      name: 'compile.rebuild',
      title: 'actions.compile.rebuild',
      description: 'Recompiles.',
      input: z.object({ model: z.string() }),
      risk: 'files',
      unavailable: () => refusal,
      run: ({ model }) => rebuilt(model),
    }),
  ])
})

/** The source's material made as rough as `roughness`, as an edit of its tab writes it. */
const roughened = (roughness: number) =>
  inSourceTurn(SOURCE, () =>
    rewriteSource(SOURCE, MODEL, models =>
      editSource(SOURCE, models, bytes =>
        withGltfJson(bytes, json => ({
          ...json,
          materials: [{ name: 'Wood', pbrMetallicRoughness: { roughnessFactor: roughness } }],
        })),
      ),
    ),
  )

describe("a model's source, written by an edit", () => {
  const fs = memoryFileSystem()

  beforeEach(async () => {
    rebuilt.mockReset()
    refusal = null
    useProjectStore.setState({ fs })
    await fs.write(SOURCE, glbFile())
    await fs.remove('Models/Crate/.original.glb').catch(() => undefined)
    await fs.write(
      'Models/Crate/.compile.json',
      new TextEncoder().encode(JSON.stringify({ source: SOURCE, options: {} })),
    )
  })

  // The template's Hero: its folder holds its source and its cache, and no settings.
  it('finds the source a model folder holds without settings, as Recompile does', async () => {
    await fs.write('Models/Hero/Hero.glb', glbFile())
    await fs.write('Models/Hero/native/full/manifest.json', '{}')

    const source = await inModelSourceTurn('Models/Hero/native/full/manifest.json', async at => at)

    expect(source).toBe('Models/Hero/Hero.glb')
  })

  it('reaches the file, its buffer untouched, and recompiles the model', async () => {
    await roughened(0.25)

    const { json, bin } = parseContainer(await fs.read(SOURCE))
    expect(JSON.stringify(json)).toContain('"roughnessFactor":0.25')
    expect([...(bin ?? [])]).toEqual(BUFFER)
    expect(rebuilt).toHaveBeenCalledWith('Models/Crate')
  })

  it('writes nothing when the model cannot be compiled', async () => {
    refusal = 'No compiler here'
    const before = await fs.read(SOURCE)

    await expect(roughened(0.25)).rejects.toThrow(/Nothing written: No compiler here/)
    await expect(restoreOriginal(SOURCE, [MODEL])).rejects.toThrow(
      /Nothing written: No compiler here/,
    )

    expect(await fs.read(SOURCE)).toEqual(before)
    expect(await hasOriginal(MODEL)).toBe(false)
  })

  it('takes turns: two edits at once leave the file with the last value', async () => {
    await Promise.all([roughened(0.25), roughened(0.5)])

    expect(JSON.stringify(parseContainer(await fs.read(SOURCE)).json)).toContain(
      '"roughnessFactor":0.5',
    )
  })

  it('keeps the file as it first was, once, and puts it back on demand', async () => {
    const first = await fs.read(SOURCE)
    await roughened(0.25)
    await roughened(0.5)
    expect(await hasOriginal(MODEL)).toBe(true)

    await restoreOriginal(SOURCE, [MODEL])

    expect([...(await fs.read(SOURCE))]).toEqual([...first])
    expect(await hasOriginal(MODEL)).toBe(false)
    await expect(restoreOriginal(SOURCE, [MODEL])).rejects.toThrow(/nothing to go back to/)
  })
})
