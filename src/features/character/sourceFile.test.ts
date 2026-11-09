import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineAction, RefusalForPerson, registerActions } from '@/core/actions/registry'
import type { PageBlock } from '@/features/compile/compileRoute'
import { BLOCKED } from '@/features/compile/compileUi'
import { failedSaveLine, saveDocument } from '@/features/shell/Document/closeTab'
import { i18n } from '@/i18n/i18n'
import { parseContainer } from '@/runtime/gltfContainer'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { z } from 'zod'
import { materialEdits, saveMaterials, useMaterialEdits } from './materialEdits'
import { useProfileEdits } from './profileEdits'
import { keptOriginalIn, modelFolderOfManifest } from '@/model/compiledModel'
import { restoreOriginal } from './sourceFile'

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

/** The line a person reads of a save that failed. */
const failedLine = (saving: Awaited<ReturnType<typeof saveDocument>>): string | null =>
  saving.saved ? null : failedSaveLine(saving.failure)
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
    // What ⌘S runs in a character's tab, as far as its materials go.
    defineAction({
      name: 'character.save',
      title: 'actions.character.save',
      description: 'Saves.',
      input: z.object({ model: z.string() }),
      risk: 'files',
      run: ({ model }) => saveMaterials(model),
    }),
  ])
})

describe("a model's edits, written into its source", () => {
  const fs = memoryFileSystem()

  beforeEach(async () => {
    rebuilt.mockReset()
    refusal = null
    useMaterialEdits.setState({ entries: {} })
    useProfileEdits.setState({ entries: {} })
    useProjectStore.setState({ fs })
    await fs.write(SOURCE, glbFile())
    await fs.remove('Models/Crate/.original.glb').catch(() => undefined)
    await fs.write(
      'Models/Crate/.compile.json',
      new TextEncoder().encode(JSON.stringify({ source: SOURCE, options: {} })),
    )
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(
      MODEL,
      [
        {
          id: '0',
          name: 'Wood',
          inSource: true,
          baseColor: [1, 1, 1],
          opacity: 1,
          metalness: 0,
          roughness: 1,
          emissive: [0, 0, 0],
          alphaMode: 'opaque',
          alphaCutoff: 0.5,
          tiling: [1, 1],
          side: 'front',
        },
      ],
      () => {},
    )
    materialEdits.change(MODEL, '0', { roughness: 0.25 })
  })

  it('reach the file, its buffer untouched, and recompile the model', async () => {
    await saveMaterials(MODEL)

    const { json, bin } = parseContainer(await fs.read(SOURCE))
    expect(JSON.stringify(json)).toContain('"roughnessFactor":0.25')
    expect([...(bin ?? [])]).toEqual(BUFFER)
    expect(rebuilt).toHaveBeenCalledWith('Models/Crate')
    expect(materialEdits.isDirty(MODEL)).toBe(false)
  })

  it('write nothing when the model cannot be compiled', async () => {
    refusal = 'No compiler here'
    const before = await fs.read(SOURCE)

    await expect(saveMaterials(MODEL)).rejects.toThrow(/Nothing written: No compiler here/)
    await expect(restoreOriginal(SOURCE, [MODEL])).rejects.toThrow(
      /Nothing written: No compiler here/,
    )

    expect(await fs.read(SOURCE)).toEqual(before)
    expect(await hasOriginal(MODEL)).toBe(false)
    expect(materialEdits.isDirty(MODEL)).toBe(true)
  })

  it('take turns: two saves at once leave the file with the last value', async () => {
    const first = saveMaterials(MODEL)
    materialEdits.change(MODEL, '0', { roughness: 0.5 })
    const second = saveMaterials(MODEL)
    await Promise.all([first, second])

    const { json } = parseContainer(await fs.read(SOURCE))
    expect(JSON.stringify(json)).toContain('"roughnessFactor":0.5')
    expect(materialEdits.isDirty(MODEL)).toBe(false)
  })

  it('do not write or recompile again when a queued save finds nothing left', async () => {
    await Promise.all([saveMaterials(MODEL), saveMaterials(MODEL)])

    expect(rebuilt).toHaveBeenCalledTimes(1)
  })

  it('stay unsaved when the recompile is refused, so the next save asks again', async () => {
    rebuilt.mockImplementationOnce(() => {
      throw new Error('no compiler here')
    })

    await expect(saveMaterials(MODEL)).rejects.toThrow(/not recompiled/)
    expect(materialEdits.isDirty(MODEL)).toBe(true)

    await saveMaterials(MODEL)
    expect(rebuilt).toHaveBeenCalledTimes(2)
    expect(materialEdits.isDirty(MODEL)).toBe(false)
  })

  // Written into the source already, the others compile all the same: an agent waits on them.
  it('name the jobs the other models started when its own recompile is refused', async () => {
    await fs.write('Levels/CrateHi/.compile.json', JSON.stringify({ source: SOURCE }))
    await fs.write('Levels/CrateHi/native/full/manifest.json', '{}')
    rebuilt.mockImplementation((model: string) => {
      if (model === 'Models/Crate') throw new Error('no compiler here')
      return { id: 'job-hi' }
    })

    await expect(saveMaterials(MODEL)).rejects.toThrow(
      /not recompiled.*Levels\/CrateHi\/native\/full\/manifest\.json \(job job-hi\).*compile\.wait/,
    )
    expect(rebuilt.mock.calls.map(([model]) => model).sort()).toEqual([
      'Levels/CrateHi',
      'Models/Crate',
    ])
    expect(materialEdits.isDirty(MODEL)).toBe(true)
    await fs.remove('Levels/CrateHi')
  })

  // ⌘S in the character tab: the person reads it in their language, not the agent's sentence.
  // A French person reads French: why in their words, never the agent's English sentence.
  it('tell a person whose ⌘S found its own model not recompiled, in their words, with why', async () => {
    const was = i18n.language
    await i18n.changeLanguage('fr')
    rebuilt.mockImplementation(() => {
      throw new Error('no compiler here')
    })

    const line = failedLine(await saveDocument('character', MODEL, 'menu'))
    page.block = 'notIsolated'
    const blocked = failedLine(await saveDocument('character', MODEL, 'menu'))
    page.block = null

    expect(line).toContain(i18n.t('character.material.notRecompiled', { model: MODEL }))
    expect(line).toContain(i18n.t('character.material.compileNotStarted'))
    expect(line).not.toMatch(/Source written|no compiler here|compile\.wait/)
    // No other model made from that source: none said to compile.
    expect(line).not.toContain(i18n.t('character.material.othersRecompiled'))
    // A page that cannot compile says why, as the Compilation window does.
    expect(blocked).toContain(i18n.t(BLOCKED.notIsolated))
    await i18n.changeLanguage(was)
  })

  it('tell a person the lines the compile’s refusal gave them, when it did', async () => {
    rebuilt.mockImplementation(() => {
      throw new RefusalForPerson('agent words', ['la ligne de la personne'])
    })

    const line = failedLine(await saveDocument('character', MODEL, 'menu'))

    expect(line).toContain('la ligne de la personne')
    expect(line).not.toMatch(/agent words/)
  })

  it('tell the person the other models compile again, when one does', async () => {
    await fs.write('Levels/CrateHi/.compile.json', JSON.stringify({ source: SOURCE }))
    await fs.write('Levels/CrateHi/native/full/manifest.json', '{}')
    rebuilt.mockImplementation((model: string) => {
      if (model === 'Models/Crate') throw new Error('no compiler here')
      return { id: 'job-hi' }
    })

    const line = failedLine(await saveDocument('character', MODEL, 'menu'))

    expect(line).toContain(i18n.t('character.material.othersRecompiled'))
    await fs.remove('Levels/CrateHi')
  })

  it('write nothing when the source no longer holds the material', async () => {
    const first = await fs.read(SOURCE)
    await fs.write(SOURCE, glbFile('Renamed'))

    await expect(saveMaterials(MODEL)).rejects.toThrow(/no longer holds one Wood/)

    expect(await hasOriginal(MODEL)).toBe(false)
    expect([...(await fs.read(SOURCE))]).not.toEqual([...first])
    expect(materialEdits.isDirty(MODEL)).toBe(true)
  })

  it('keep the file as it first was, once, and put it back on demand', async () => {
    const first = await fs.read(SOURCE)
    await saveMaterials(MODEL)
    materialEdits.change(MODEL, '0', { roughness: 0.5 })
    await saveMaterials(MODEL)
    expect(await hasOriginal(MODEL)).toBe(true)

    await restoreOriginal(SOURCE, [MODEL])

    expect([...(await fs.read(SOURCE))]).toEqual([...first])
    expect(await hasOriginal(MODEL)).toBe(false)
    await expect(restoreOriginal(SOURCE, [MODEL])).rejects.toThrow(/nothing to go back to/)
  })
})
