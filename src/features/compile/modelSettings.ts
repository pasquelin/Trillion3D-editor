import { useEffect } from 'react'
import { z } from 'zod'
import { create } from 'zustand'
import { MODEL_SETTINGS_FILE } from '@/model/compiledModel'
import { JsonValue } from '@/model/level'
import { editJsonFile, readJsonFile } from '@/project/jsonFile'
import {
  fileRevision,
  holdsOpenProject,
  onFileChange,
  onProjectChange,
  projectFs,
  readStart,
  throwIfProjectChanged,
  useProjectStore,
} from '@/stores/project'
import { joinPath, normalizePath, type FileSystem } from '@/vfs/types'
import { isAtOrUnder } from '@shared/domain/folder'
import { messageOf } from '@shared/guards'
import { oddObjectSettings, withObjectSettings, type Options } from './hlodModel'
import { checkOptionNames, projectDefaults } from './options'

/**
 * A model's own compile settings, its streaming and HLOD layer settings for that one model:
 * `.compile.json` in the model's folder (`Models/Robot/.compile.json`).
 *
 * In the folder, because the folder IS the model (`model/compiledModel.ts`): moved, renamed,
 * duplicated or thrown away, it carries its settings with it, and a compile writes only `native/`
 * beside them. Dotted, because the browser and agents' listings leave the editor's dotted files
 * out, as `.project.json`. Not in `.project.json`: that one would keep settings for a folder
 * gone, and every model's edits would rewrite the project's manifest.
 */

export const COMPILE_FILE = MODEL_SETTINGS_FILE

/**
 * By node name, what a file written before the compiler read `hlodInclude` and `hlodInstance` in
 * `objectSettings` had the copy of a glTF source carry in its nodes' extras: read as rules.
 */
const OldMarks = z.record(
  z.string(),
  z.object({ hlodInclude: z.boolean().optional(), hlodInstance: z.boolean().optional() }),
)

const ModelSettingsFile = z.object({
  /** The project path of the source the model is compiled from: what Recompile sends. */
  source: z.string().optional(),
  /** The options this model sets, each replacing the project's whole option; null leaves it out. */
  options: z.record(z.string(), JsonValue).default({}),
  marks: OldMarks.optional(),
})

export type ModelSettings = { source?: string; options: Options }

const EMPTY: ModelSettings = { options: {} }

/** The model's own options once its old marks are rules on their node's name, as an edit of its
 *  objects writes them (`changeOptions`). */
function withMarksAsRules(own: Options, marks: z.infer<typeof OldMarks>): Options {
  const before = effectiveOptions({ options: own })
  // Rules of a form it does not read take no mark: the file still reads, to be put right.
  if (oddObjectSettings(before.objectSettings)) return own
  let after = before
  for (const [node, mark] of Object.entries(marks))
    after = withObjectSettings(
      after,
      { node },
      {
        includeInHlod: mark.hlodInclude,
        keepAsInstance: mark.hlodInstance,
      },
    )
  return ownOptionsAfter(own, before, after, projectDefaults())
}

type Loaded = { settings: ModelSettings; revision: number; error: string | null }

/**
 * The settings read so far in the open project, by model folder: what the windows draw and the
 * actions answer. Emptied when another project opens: templates share their models' folders
 * (`Models/Hero`), and the next project's would show the last one's.
 */
const useModelSettingsStore = create<{ byModel: Record<string, Loaded> }>(() => ({ byModel: {} }))

onProjectChange(() => useModelSettingsStore.setState({ byModel: {} }))

const fileOf = (model: string) => joinPath(model, COMPILE_FILE)

/**
 * Where the settings are read and written: the open project's files unless `fs` is the guard of
 * the project a compile was asked in (`writableWhileOpen`). The store keeps what is read or written
 * in the open one only.
 */
type InFiles = { fs?: FileSystem }

/** The model's settings, read from its folder; none written yet reads as empty. */
export async function readModelSettings(
  model: string,
  { fs = projectFs() }: InFiles = {},
): Promise<ModelSettings> {
  const folder = normalizePath(model)
  const path = fileOf(folder)
  const read = readStart(path, fs)
  let loaded: Loaded = { settings: EMPTY, revision: read.revision, error: null }
  try {
    loaded = { ...loaded, settings: settingsOf(await readJsonFile(path, { fs })) }
  } catch (error) {
    // The guard refusing: its project is gone, which says nothing of the file.
    throwIfProjectChanged(error)
    loaded = { ...loaded, error: `${path} does not read: ${messageOf(error)}` }
  }
  // A change told since has a read or a write of its own, holding what the file holds now: this
  // one, ending after it, would put older settings back.
  if (read.sameProject() && read.unchanged())
    useModelSettingsStore.setState(state => ({ byModel: { ...state.byModel, [folder]: loaded } }))
  if (loaded.error) throw new Error(loaded.error)
  return loaded.settings
}

/** What the file's JSON says; none written yet reads as empty. Throws what does not read. */
function settingsOf(raw: unknown): ModelSettings {
  if (raw === undefined) return EMPTY
  const { source, options, marks } = ModelSettingsFile.parse(raw)
  return {
    ...(source === undefined ? {} : { source }),
    options: marks ? withMarksAsRules(options, marks) : options,
  }
}

/**
 * The revision each settings file reaches once this tab's write in turn lands: told from inside
 * that write, before `written` holds it in the store, the change is not read back.
 */
const landing = new Map<string, number>()

/**
 * Reads, changes and writes the model's settings in one step, in turn with every other change of
 * the file (`editJsonFile`): started together — two quick edits, an agent's parallel calls, a
 * compile recording its source — the second write would drop the first. The store follows, so
 * every window does.
 */
export async function updateModelSettings(
  model: string,
  change: (settings: ModelSettings) => ModelSettings,
  { fs = projectFs() }: InFiles = {},
): Promise<ModelSettings> {
  const folder = normalizePath(model)
  const path = fileOf(folder)
  let next = EMPTY
  let lands = -1
  await editJsonFile(
    path,
    current => {
      let settings: ModelSettings
      try {
        settings = settingsOf(current)
      } catch (error) {
        throw new Error(`${path} does not read: ${messageOf(error)}`)
      }
      next = change(settings)
      lands = fileRevision(path) + 1
      landing.set(path, lands)
      return { ...(next.source ? { source: next.source } : {}), options: next.options }
    },
    {
      fs,
      written: () => {
        if (!holdsOpenProject(fs)) return
        useModelSettingsStore.setState(state => ({
          byModel: {
            ...state.byModel,
            [folder]: { settings: next, revision: fileRevision(path), error: null },
          },
        }))
      },
    },
  ).finally(() => {
    // Written or refused, it lands no more; a later write in turn has set its own.
    if (landing.get(path) === lands) landing.delete(path)
  })
  return next
}

/** What a job of this model starts from: the project's defaults, then the model's own options. */
export const effectiveOptions = (settings: ModelSettings): Options => ({
  ...projectDefaults(),
  ...settings.options,
})

const same = (one: JsonValue | undefined, other: JsonValue | undefined) =>
  JSON.stringify(one) === JSON.stringify(other)

/**
 * The model's own options once the options a job gets go from `before` to `after`: each option
 * that changed becomes the model's — given back to the project when it equals the project's,
 * left out for this model (null) when the project sets it and `after` does not. The others stay.
 */
export function ownOptionsAfter(
  own: Options,
  before: Options,
  after: Options,
  defaults: Options,
): Options {
  const next: Options = { ...own }
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[name], after[name])) continue
    if (name in after && !same(after[name], defaults[name])) next[name] = after[name]
    else if (!(name in after) && name in defaults) next[name] = null
    else delete next[name]
  }
  return next
}

/**
 * Applies `change` to the options a job of the model gets, and keeps what it changed as the
 * model's own: how an edit of its layers, grids or objects starts from the project's values.
 */
export function changeOptions(
  model: string,
  change: (effective: Options, settings: ModelSettings) => ModelSettings,
): Promise<ModelSettings> {
  return updateModelSettings(model, settings => {
    const before = effectiveOptions(settings)
    const next = change(before, settings)
    return {
      ...next,
      options: ownOptionsAfter(settings.options, before, next.options, projectDefaults()),
    }
  })
}

/**
 * Merges into the model's own options (a null value takes one back to the project's), or
 * replaces them all; the names are checked against the compiler's.
 */
export async function setModelOptions(
  model: string,
  options: Record<string, unknown>,
  replace: boolean,
): Promise<ModelSettings> {
  await checkOptionNames(options)
  const parsed = z.record(z.string(), JsonValue.nullable()).parse(options)
  return updateModelSettings(model, settings => {
    const own: Options = replace ? {} : { ...settings.options }
    for (const [name, value] of Object.entries(parsed)) {
      if (value === null) delete own[name]
      else own[name] = value
    }
    return { ...settings, options: own }
  })
}

/**
 * The model's settings, read on first sight and again whenever the editor changes its file — a
 * move or a restore included; a read error is kept in the store, where the window shows it.
 */
export function useModelSettings(model: string | null): Loaded | null {
  const folder = model === null ? null : normalizePath(model)
  const loaded = useModelSettingsStore(state => (folder === null ? null : state.byModel[folder]))
  const fs = useProjectStore(state => state.fs)
  useEffect(() => {
    if (folder === null || fs === null) return
    const path = fileOf(folder)
    const read = () => void readModelSettings(folder).catch(() => undefined)
    // Whether what is held is older than the file: none held, changed while no window listened, or
    // since — a removal, of the file or a folder above it, moves its revision too. A write of ours
    // lands in the store at the revision it reaches (`landing`).
    const behind = () => {
      const revision = fileRevision(path)
      return (
        landing.get(path) !== revision &&
        useModelSettingsStore.getState().byModel[folder]?.revision !== revision
      )
    }
    if (behind()) read()
    return onFileChange(change => {
      if (isAtOrUnder(path, change.path) && behind()) read()
    })
  }, [folder, fs])
  return loaded ?? null
}
