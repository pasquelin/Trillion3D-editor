import type {
  FoliageBlockingVolume,
  FoliageInstances,
  FoliageType,
  FoliageVolume,
  GrassType,
  LevelFoliage,
} from './foliage'
import { sameSettings, type SharedSettings } from './foliageAsset'
import type { Level } from './level'

/**
 * The foliage's pure edits, as `worldEdits.ts` holds the terrains': each takes a level and gives
 * the next one, sharing every part it did not change. They refuse with a sentence an agent can act
 * on, never in silence.
 */

const NONE: LevelFoliage = Object.freeze({ types: Object.freeze([]), volumes: Object.freeze([]) })

export const foliageOf = (level: Level): LevelFoliage => level.foliage ?? NONE

function withFoliage(level: Level, foliage: LevelFoliage): Level {
  return { ...level, foliage }
}

/** The foliage's lists of things with an id, and what a refusal calls one of each. */
const NOUNS = {
  types: 'foliage type',
  volumes: 'procedural foliage volume',
  blockingVolumes: 'procedural foliage blocking volume',
  grass: 'grass type',
}
type ListKey = keyof typeof NOUNS
type ItemOf<K extends ListKey> = NonNullable<LevelFoliage[K]>[number]

function listOf<K extends ListKey>(level: Level, key: K): readonly ItemOf<K>[] {
  return foliageOf(level)[key] ?? []
}

function withList<K extends ListKey>(level: Level, key: K, list: readonly ItemOf<K>[]): Level {
  return withFoliage(level, { ...foliageOf(level), [key]: list })
}

function findIn<K extends ListKey>(level: Level, key: K, id: string): ItemOf<K> {
  const found = listOf(level, key).find(item => item.id === id)
  if (!found) throw new Error(`No ${NOUNS[key]} with id ${id}; call foliage.list`)
  return found
}

const addTo = <K extends ListKey>(level: Level, key: K, item: ItemOf<K>): Level =>
  withList(level, key, [...listOf(level, key), item])

/** One item changed; refused when there is none with that id. */
function mapIn<K extends ListKey>(
  level: Level,
  key: K,
  id: string,
  change: (item: ItemOf<K>) => ItemOf<K>,
): Level {
  findIn(level, key, id)
  return withList(
    level,
    key,
    listOf(level, key).map(item => (item.id === id ? change(item) : item)),
  )
}

function dropFrom<K extends ListKey>(level: Level, key: K, id: string): Level {
  findIn(level, key, id)
  return withList(
    level,
    key,
    listOf(level, key).filter(item => item.id !== id),
  )
}

export const foliageTypeOf = (level: Level, id: string): FoliageType => findIn(level, 'types', id)

export const foliageVolumeOf = (level: Level, id: string): FoliageVolume =>
  findIn(level, 'volumes', id)

export const addFoliageType = (level: Level, type: FoliageType): Level =>
  addTo(level, 'types', type)

/** What a locked type still lets change: whether it shows, its lock, its name. */
const FREE_WHEN_LOCKED = new Set(['enabled', 'locked', 'name'])

export function patchFoliageType(
  level: Level,
  id: string,
  patch: Partial<Omit<FoliageType, 'id' | 'instances'>>,
): Level {
  const held = foliageTypeOf(level, id)
  if (held.locked && !Object.keys(patch).every(key => FREE_WHEN_LOCKED.has(key)))
    throw new Error(`Foliage type ${held.name} is locked`)
  return mapIn(level, 'types', id, type => ({ ...type, ...patch }))
}

/**
 * Every type linked to the asset at `path` takes the settings its file holds, a lock
 * notwithstanding: the file is what the copies follow. The level comes back as it was when none
 * differs.
 */
export function adoptFoliageAsset(level: Level, path: string, settings: SharedSettings): Level {
  const foliage = foliageOf(level)
  let changed = false
  const types = foliage.types.map(type => {
    if (type.asset !== path || sameSettings(type, settings)) return type
    changed = true
    return { ...type, ...settings }
  })
  return changed ? withFoliage(level, { ...foliage, types }) : level
}

/** The instances a tool left: refused on a locked type, as every tool is. */
export function setFoliageInstances(level: Level, id: string, instances: FoliageInstances): Level {
  const held = foliageTypeOf(level, id)
  if (held.locked) throw new Error(`Foliage type ${held.name} is locked`)
  return mapIn(level, 'types', id, type => ({ ...type, instances }))
}

/** A type goes with its instances, and out of every volume that grew it. */
export function removeFoliageType(level: Level, id: string): Level {
  const next = dropFrom(level, 'types', id)
  return withList(
    next,
    'volumes',
    listOf(next, 'volumes').map(volume =>
      volume.types.includes(id)
        ? { ...volume, types: volume.types.filter(typeId => typeId !== id) }
        : volume,
    ),
  )
}

export const addFoliageVolume = (level: Level, volume: FoliageVolume): Level =>
  addTo(level, 'volumes', volume)

export const patchFoliageVolume = (
  level: Level,
  id: string,
  patch: Partial<Omit<FoliageVolume, 'id' | 'tag'>>,
): Level => mapIn(level, 'volumes', id, volume => ({ ...volume, ...patch }))

/** A volume goes, and the blocking volumes that named it block every volume again. */
export function removeFoliageVolume(level: Level, id: string): Level {
  const next = dropFrom(level, 'volumes', id)
  const blocking = foliageOf(next).blockingVolumes?.map(volume =>
    volume.volume === id ? { ...volume, volume: null } : volume,
  )
  return blocking ? withList(next, 'blockingVolumes', blocking) : next
}

export const foliageBlockingOf = (level: Level, id: string): FoliageBlockingVolume =>
  findIn(level, 'blockingVolumes', id)

export const addFoliageBlocking = (level: Level, volume: FoliageBlockingVolume): Level =>
  addTo(level, 'blockingVolumes', volume)

export const patchFoliageBlocking = (
  level: Level,
  id: string,
  patch: Partial<Omit<FoliageBlockingVolume, 'id'>>,
): Level => mapIn(level, 'blockingVolumes', id, volume => ({ ...volume, ...patch }))

export const removeFoliageBlocking = (level: Level, id: string): Level =>
  dropFrom(level, 'blockingVolumes', id)

/** A tag no volume of the level holds yet. */
export function nextVolumeTag(level: Level): number {
  return foliageOf(level).volumes.reduce((most, volume) => Math.max(most, volume.tag), 0) + 1
}

export const grassTypeOf = (level: Level, id: string): GrassType => findIn(level, 'grass', id)

export const addGrassType = (level: Level, grass: GrassType): Level => addTo(level, 'grass', grass)

export const patchGrassType = (
  level: Level,
  id: string,
  patch: Partial<Omit<GrassType, 'id'>>,
): Level => mapIn(level, 'grass', id, grass => ({ ...grass, ...patch }))

export const removeGrassType = (level: Level, id: string): Level => dropFrom(level, 'grass', id)
