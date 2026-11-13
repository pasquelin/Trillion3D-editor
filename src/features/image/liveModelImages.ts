import type { LoadedModel } from 'trillion3d'
import { watchModels } from '@/runtime/modelLoadHook'
import { allWarned, orElse } from '@shared/promises'
import { projectPathOf } from '@/vfs/types'

/**
 * The images of compiled models shown live, as the image editor paints them: one picture per image
 * painted, shown in every copy of every model compiled from its file, in every world
 * (`LoadedModel.setImage`), for as long as its painter shows it — saved too: a compile's models
 * carry the same picture cooked, and only the painter knows when no compile still reads an older
 * one. The engine keeps a live picture for a model's record — its manifest loaded in one world —
 * while any copy of it is alive, on its scene or off it (the editor takes actors off, never
 * destroys them), one loaded later drawing it too: one call per record, and again on a load once
 * every copy was destroyed. The compile's far HLOD actors keep their own flattened images
 * (`ecarts-moteur.md`).
 */

/**
 * A picture shown live: the image `index` of the models of `manifests`, given as decoded
 * (unpremultiplied, as the engine reads it), held until the next one is in or it is let go.
 * `compiledFrom` lists the manifests now compiled from its model, asked when a model loads from a
 * path it does not know yet — one compiled since the last stroke —, once a path for each picture.
 */
type Shown = {
  manifests: ReadonlySet<string>
  index: number
  picture: ImageBitmap
  compiledFrom: () => Promise<readonly string[]>
  /** What `compiledFrom` answers, while it is asked: the models loaded meanwhile share it. */
  found: Promise<readonly string[]> | null
  /** The paths asked about since the picture shows: each read once, whatever loads it again. */
  asked: Set<string>
}

/** Each picture shown, by the key its painter names it by. */
const shown = new Map<string, Shown>()

/**
 * The models loaded from a manifest: weakly, a world closing lets go of its own; swept as they
 * double (`swept`, how many were held then) of those collected or destroyed, so a game spawning
 * a model per shot holds those still alive. A model of an older compile is let go by its own
 * destruction (a view reloading its actors): the editor's images keep their place across compiles
 * of one source, so one still drawn (a foliage cell read earlier) is shown the picture too.
 */
type Loaded = { refs: Set<WeakRef<LoadedModel>>; swept: number }

/** The models loaded, by their manifest's path. */
const loaded = new Map<string, Loaded>()

/** The scene each loaded model was put in, to let go of a world's models when it is disposed. */
const owners = new WeakMap<LoadedModel, object>()

/**
 * Whether `model`'s compile kept image `index`: one no material samples has none to show. Read off
 * its record, as the engine checks it — `metadata` copies the whole manifest at each read.
 */
const hasImage = (model: LoadedModel, index: number): boolean =>
  model.record.metadata.texturePreviews?.some(preview => preview.image === index) ?? false

/** The models of `path` kept but those `gone` says, which are forgotten; the path with them when
 *  none is left. */
function prune(path: string, models: Loaded, gone: (model: LoadedModel) => boolean): LoadedModel[] {
  const kept: LoadedModel[] = []
  for (const ref of models.refs) {
    const model = ref.deref()
    if (model && !gone(model)) kept.push(model)
    else models.refs.delete(ref)
  }
  models.swept = models.refs.size
  if (models.swept === 0) loaded.delete(path)
  return kept
}

/** The alive models of `manifest`, those collected or destroyed forgotten. */
const aliveOf = (manifest: string, models: Loaded): LoadedModel[] =>
  prune(manifest, models, model => !model._alive)

/**
 * One alive model of each record loaded from one of `manifests` that has image `index`: one on its
 * scene where the record has one, as the engine asks a frame of the scene a model hangs in.
 */
function recordsOf(manifests: ReadonlySet<string>, index: number): LoadedModel[] {
  const one = new Map<object, LoadedModel>()
  for (const manifest of manifests) {
    const models = loaded.get(manifest)
    for (const model of models ? aliveOf(manifest, models) : []) {
      const held = one.get(model.record)
      if (!held) {
        if (hasImage(model, index)) one.set(model.record, model)
      } else if (!held._link && model._link) one.set(model.record, model)
    }
  }
  return [...one.values()]
}

/**
 * Settles once each call is answered; one refused is said, the others shown: a world closing
 * meanwhile, a model replaced by a compile.
 */
const eachModel = <T>(items: readonly T[], call: (item: T) => Promise<void>): Promise<void> =>
  allWarned(items.map(call), 'a live model image was refused')

/**
 * Shows `picture` as image `index` of every model loaded from one of `manifests` — project paths —
 * (`key` the picture's own name, its painter's). The picture before it is closed once this one is
 * in. It keeps each manifest it was ever shown for, so a record it reached is reached again.
 */
export async function showModelImage(
  key: string,
  manifests: readonly string[],
  index: number,
  picture: ImageBitmap,
  compiledFrom: () => Promise<readonly string[]>,
): Promise<void> {
  const before = shown.get(key)
  const now: Shown = {
    manifests: new Set([...(before?.manifests ?? []), ...manifests]),
    index,
    picture,
    compiledFrom,
    found: null,
    asked: before?.asked ?? new Set(),
  }
  shown.set(key, now)
  await eachModel(recordsOf(now.manifests, index), model => model.setImage(index, picture))
  before?.picture.close()
}

/** The picture `key` shown no more: every model it reached reads its cooked image again. */
export async function endModelImage(key: string): Promise<void> {
  const held = shown.get(key)
  if (!held) return
  shown.delete(key)
  await eachModel(recordsOf(held.manifests, held.index), model => model.resetImage(held.index))
  held.picture.close()
}

/**
 * A model of a manifest path no picture lists, loaded: asks what is compiled from the picture's
 * model now, and shows the picture on it when the path is there — a model compiled after the last
 * stroke.
 */
/**
 * What is compiled from the picture's model now: one read for the models loaded together, another
 * for one loaded after it settled. A list that cannot be read reaches nothing.
 */
function compiledNow(at: Shown): Promise<readonly string[]> {
  const reading = (at.found ??= orElse(at.compiledFrom(), []))
  void reading.then(() => {
    if (at.found === reading) at.found = null
  })
  return reading
}

async function reachIfCompiled(key: string, at: Shown, path: string) {
  if (at.asked.has(path)) return
  at.asked.add(path)
  // A read under way began before this model loaded: a compile made since is not in it.
  const late = at.found !== null
  let found = await compiledNow(at)
  if (late && !found.includes(path)) found = await compiledNow(at)
  // The picture as it stands now — a stroke may have replaced it meanwhile —; let go, nothing.
  const now = shown.get(key)
  if (!now || !found.includes(path)) return
  // Listed from now on: the next models of what was compiled are shown without a read.
  if (!now.manifests.has(path)) now.manifests = new Set([...now.manifests, ...found])
  // One call per record of the path, as any stroke makes them.
  await eachModel(recordsOf(new Set([path]), now.index), model =>
    model.setImage(now.index, now.picture),
  )
}

/**
 * A model loaded from `manifest` into the scene `owner`: shown each picture painted for it, once
 * per record — when no other copy of its record is alive, its record having let go of what it
 * showed —, and asked of a picture that does not list its path yet.
 */
function modelLoaded(manifest: string, model: LoadedModel, owner: object): void {
  // A path out of the project names no model a picture is painted for.
  const path = projectPathOf(manifest)
  if (!path) return
  const models = loaded.get(path) ?? { refs: new Set(), swept: 0 }
  const wanted = [...shown.values()].filter(
    ({ manifests, index }) => manifests.has(path) && hasImage(model, index),
  )
  const worn =
    wanted.length > 0 && aliveOf(path, models).some(other => other.record === model.record)
  models.refs.add(new WeakRef(model))
  owners.set(model, owner)
  loaded.set(path, models)
  if (models.refs.size > 2 * models.swept + 16) aliveOf(path, models)
  if (wanted.length && !worn)
    void eachModel(wanted, ({ index, picture }) => model.setImage(index, picture))
  for (const [key, at] of shown) if (!at.manifests.has(path)) void reachIfCompiled(key, at, path)
}

/** The models of the world whose scene is `owner` forgotten: it was disposed. */
function worldClosed(owner: object): void {
  for (const [path, models] of loaded) prune(path, models, model => owners.get(model) === owner)
}

/** Starts following the models the runtime loads (`runtime/modelLoadHook`); the call it answers
 *  stops. */
export const followLoadedModels = (): (() => void) =>
  watchModels({ loaded: modelLoaded, closed: worldClosed })

/** The models loaded forgotten: another project's, its paths free to name others. */
export function forgetLoadedModels(): void {
  loaded.clear()
}
