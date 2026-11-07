import { useEffect, useState } from 'react'
import type { FieldSchema } from '@/engine/engineSchema'
import { loadEngine, type Engine } from '@/engine/loadEngine'
import { cachedOn } from '@/engines/core/cachedOn'
import type { Actor, ActorOf } from '@/model/level'
import { lightOf } from '@/runtime/build'
import { materialRecipe, type MaterialParameterValue } from '@/runtime/materialParams'
import type { EngineTarget } from '@/model/engineFields'

/**
 * What each engine field holds on the object the editor makes for an actor, before Details sets
 * anything: what a row shows until a value is typed. The schema carries few defaults (the engine
 * declares none for most fields, `docs/fr/ecarts-moteur.md` › Valeurs par défaut), and a row
 * reading « off » where the engine is on would be a control that lies.
 */

let engineNow: Engine | null = null

/** The engine, once loaded for this page; null until then. */
function useEngine(): Engine | null {
  const [engine, setEngine] = useState(engineNow)
  useEffect(() => {
    if (engine) return
    let live = true
    loadEngine()
      .then(loaded => {
        engineNow = loaded
        if (live) setEngine(loaded)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [engine])
  return engine
}

/** A fresh object, and what gives it back to the engine. */
type Probe = { object: object; release: () => void }

/** The one value of a material's recipe a drawn row reads (the others are the studio's rows). */
function materialRead(actor: ActorOf<'mesh'>) {
  const { member, parameters } = materialRecipe(actor.material, actor.shape === 'plane')
  const read: Record<string, MaterialParameterValue> = { side: parameters.side ?? 'front' }
  return { member, read }
}

/**
 * What a target's fresh object differs by: the light's type, the material's kind and the faces it
 * draws. Never a colour, an intensity or an angle, which a scrub changes at every step and which
 * only the studio's own rows read. The object rows read a mesh no field of the actor reaches.
 */
function probeKey(actor: Actor, target: EngineTarget): string | null {
  if (target === 'light' && actor.kind === 'light') return `light:${actor.light}`
  if (actor.kind !== 'mesh') return null
  if (target === 'object') return 'object'
  if (target !== 'material') return null
  const { member, read } = materialRead(actor)
  return `material:${member}:${String(read.side)}`
}

/** The engine object a target's fields live on, as the editor would make it for `actor`. */
function freshObject(engine: Engine, actor: Actor, target: EngineTarget): Probe | null {
  if (target === 'light' && actor.kind === 'light') {
    const light = lightOf(engine, actor)
    // Its aim is a node of its own, not one below it.
    return { object: light, release: () => [light.target, light].forEach(node => node.destroy()) }
  }
  if (actor.kind !== 'mesh') return null
  if (target === 'object') {
    const geometry = engine.geometry.box(1, 1, 1)
    const material = engine.material.meshStandard()
    const mesh = engine.object.mesh(geometry, material)
    // Unset, the engine reads a mesh no skin or morph deforms — every shape here — as static.
    mesh.mobility ??= 'static'
    const release = () => {
      mesh.destroy()
      geometry.dispose()
      material.dispose()
    }
    return { object: mesh, release }
  }
  if (target !== 'material') return null
  const { member, read } = materialRead(actor)
  const material = engine.material[member](read)
  return { object: material, release: () => material.dispose() }
}

/**
 * The fresh objects made, by `probeKey`, and how many panels draw each: shared by every panel
 * and actor of that kind, given back once the last one lets it go.
 */
const probes = new Map<string, Probe | null>()
const holders = new Map<string, number>()

function probeFor(engine: Engine, actor: Actor, target: EngineTarget): object | null {
  const key = probeKey(actor, target)
  if (key === null) return null
  if (!probes.has(key)) probes.set(key, freshObject(engine, actor, target))
  return probes.get(key)?.object ?? null
}

/** Holds `key`'s fresh object while the panel is drawn. */
function useHeldProbe(key: string | null) {
  useEffect(() => {
    if (key === null) return
    holders.set(key, (holders.get(key) ?? 0) + 1)
    return () => {
      const left = (holders.get(key) ?? 1) - 1
      if (left > 0) return void holders.set(key, left)
      holders.delete(key)
      probes.get(key)?.release()
      probes.delete(key)
    }
  }, [key])
}

/** A field's value as a row draws it: a number, a word, a flag, a colour as `#rrggbb`. */
function plain(value: unknown): string | number | boolean | undefined {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return value
  if (value && typeof value === 'object' && 'getHexString' in value) {
    const hex = value.getHexString
    return typeof hex === 'function' ? `#${String(hex.call(value))}` : undefined
  }
  return undefined
}

/** A `@defaultValue` the declarations spell as a plain number or flag (`defaultText`). */
function declared(schema: FieldSchema): number | boolean | undefined {
  const text = schema.defaultText?.trim()
  if (text === 'true' || text === 'false') return text === 'true'
  const number = text ? Number(text) : Number.NaN
  return Number.isFinite(number) ? number : undefined
}

/**
 * `fields` with a default where the schema has none: the value a fresh object holds, else the one
 * its declaration spells out (a body has no object before the game makes it).
 */
export function withFreshDefaults(
  fields: Record<string, FieldSchema>,
  fresh: object | null,
): Record<string, FieldSchema> {
  // The same answer object for the same question: a memoised form fed a new one redraws whole.
  const byFresh = cachedOn(defaulted, fields, () => new WeakMap())
  return cachedOn(byFresh, fresh ?? NO_FRESH, () => freshDefaulted(fields, fresh))
}

const defaulted = new WeakMap<object, WeakMap<object, Record<string, FieldSchema>>>()
/** The key of « no fresh object »: a body has none before the game makes it. */
const NO_FRESH = {}

function freshDefaulted(
  fields: Record<string, FieldSchema>,
  fresh: object | null,
): Record<string, FieldSchema> {
  // An engine object exposes its parameters as fields, read by name.
  const record = (fresh ?? {}) as Record<string, unknown>
  let changed = false
  const next = Object.entries(fields).map(([name, schema]): [string, FieldSchema] => {
    if (schema.default !== undefined) return [name, schema]
    const value = plain(record[name]) ?? declared(schema)
    if (value === undefined) return [name, schema]
    changed = true
    return [name, { ...schema, default: value }]
  })
  return changed ? Object.fromEntries(next) : fields
}

/** The fresh object of each target for `actor`, made once per kind of light and material. */
export function useFreshObjects(actor: Actor): (target: EngineTarget) => object | null {
  const engine = useEngine()
  const object = probeKey(actor, 'object')
  const material = probeKey(actor, 'material')
  const light = probeKey(actor, 'light')
  useHeldProbe(object)
  useHeldProbe(material)
  useHeldProbe(light)
  // Called while its section draws, never handed down: nothing to keep stable.
  return target => (engine ? probeFor(engine, actor, target) : null)
}
