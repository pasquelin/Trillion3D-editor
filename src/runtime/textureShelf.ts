import type { Material, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { textureKey } from './materialGraph'

/**
 * The editor's one shelf of textures, for every world it draws in: the viewport, the play session,
 * the material preview, the thumbnails, the node previews. The engine hands every world that names
 * no device its one device (`shareWorldDevice`), so a texture worn in two of them is sent and held
 * once — and its `dispose` takes it from ALL of them. Each holder therefore counts: a texture is
 * disposed only when the last one lets go. (A world given a device of its own would hold its own
 * copy; the editor opens none.)
 *
 * A material gives its claim back through `disposeMaterial`, which every editor path that frees a
 * material it built from the shelf calls (the engine's Material has no dispose event or hook: its
 * `dispose` only forgets its wearers, and assigning on it would go through its proxy and be
 * copied by `clone()`). A `FinalizationRegistry` backs this up for a material dropped without it.
 * It cannot give back a material still drawn: a mesh holds its material by the same object
 * (`_material`, `sdk-core/src/world/object/mesh.ts`), and a mesh in a scene is held by the world,
 * so a drawn material is reachable and not collected; the world's own tables describe surfaces by
 * rank (`sdk-browser/src/scene/host/prepared/materials.ts`), never holding the Material. It runs
 * late, once the collector gets to it, which is why the editor's own paths do not rely on it.
 *
 * The engine's clone shares the textures, and would draw them after the original's release: a
 * copy holds no claim of its own, so a path that copies binds its copy (`bindCopy`) — the one that
 * does, a mesh's own copy of its material file while a play writes it (`ownMaterialFile`).
 */
type Entry = {
  key: string
  /** The image and colour space, whatever its revision: what a newer URL of it replaces. */
  picture: string
  /** Whether it was read: a failed one is kept by no one. */
  loaded: boolean
  loading: Promise<Texture>
  /** How many claims name it. */
  holders: number
}

/** What one holder — a built material, a preview — has taken off the shelf. */
export type TextureClaim = Set<Entry>

/** The textures read, by picture and URL: one engine to a page, so one shelf. */
const shelf = new Map<string, Entry>()

/** The claim of each material built from the shelf, given back when the material is disposed. */
const claims = new WeakMap<Material, TextureClaim>()

/**
 * `path` read at `url` (the URL carries the picture's revision, so a picture written since is
 * another texture) and added to `claim`: read once for every holder, whichever world it draws in.
 */
export function claimTexture(
  engine: Engine,
  claim: TextureClaim,
  path: string,
  url: string,
  linear: boolean,
): Promise<Texture> {
  const picture = textureKey(path, linear)
  const key = `${picture}@${url}`
  let entry = shelf.get(key)
  if (!entry) {
    const made: Entry = {
      key,
      picture,
      loaded: false,
      holders: 0,
      loading: engine.loader.texture(url).then(texture => {
        texture.wrapS = 'repeat'
        texture.wrapT = 'repeat'
        if (linear) texture.colorSpace = 'linear'
        made.loaded = true
        return texture
      }),
    }
    // A picture that failed is asked again the next time, not kept as a failure.
    made.loading.catch(() => {
      if (shelf.get(key) === made) shelf.delete(key)
    })
    shelf.set(key, made)
    entry = made
  }
  if (!claim.has(entry)) {
    claim.add(entry)
    entry.holders += 1
  }
  return entry.loading
}

/** A long-lived holder's textures, one revision of each picture: a newer URL replaces the older. */
export type TextureKeep = Map<string, Entry>

/** Adds what `from` holds to `kept`, and lets go of the older revision of each picture it holds. */
export function keepTextures(kept: TextureKeep, from: TextureClaim): void {
  for (const entry of from) {
    // A picture that did not load leaves the revision held as it is.
    if (!entry.loaded) continue
    const held = kept.get(entry.picture)
    if (held === entry) continue
    kept.set(entry.picture, entry)
    entry.holders += 1
    if (held) letGo(held)
  }
}

/** Lets go of everything `kept` holds. */
export function releaseKept(kept: TextureKeep): void {
  const all = [...kept.values()]
  kept.clear()
  for (const entry of all) letGo(entry)
}

function letGo(entry: Entry): void {
  entry.holders -= 1
  if (entry.holders > 0) return
  if (shelf.get(entry.key) === entry) shelf.delete(entry.key)
  void entry.loading.then(
    texture => texture.dispose(),
    () => {},
  )
}

/** A claim given back: each texture no one else holds is disposed. */
export function releaseClaim(claim: TextureClaim): void {
  for (const entry of claim) letGo(entry)
  claim.clear()
}

/**
 * The backstop: a collected material gives its claim back. The claim holds no reference to the
 * material, and is its own unregister token.
 */
const forgotten = new FinalizationRegistry<TextureClaim>(releaseClaim)

/** Makes `material` the holder of `claim`, until `disposeMaterial` (or its collection). */
export function bindClaim(material: Material, claim: TextureClaim): void {
  claims.set(material, claim)
  forgotten.register(material, claim, claim)
}

/** Makes `copy`, the engine's copy of `material` (`clone`), which draws the same textures, a
 *  holder of them too: they stay until both are disposed, whichever goes first. */
export function bindCopy(material: Material, copy: Material): void {
  const claim = claims.get(material)
  if (!claim) return
  const held: TextureClaim = new Set(claim)
  for (const entry of held) entry.holders += 1
  bindClaim(copy, held)
}

/** Disposes a material the shelf's textures were read for, and gives them back. A clone of it
 *  holds none but what `bindCopy` gave it: only this material's own claim is released, once. */
export function disposeMaterial(material: Material): void {
  material.dispose()
  const claim = claims.get(material)
  claims.delete(material)
  if (!claim) return
  forgotten.unregister(claim)
  releaseClaim(claim)
}
