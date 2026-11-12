import { z } from 'zod'
import { checkValues, requireEngineSchema, type EngineObjectClass } from '@/engine/engineSchema'
import { sameValues } from '@/helpers/objects'
import { Component, ComponentType } from '@/model/level'
import { withoutNulls } from '@shared/collections'

/**
 * The components whose props are the settings of an engine object, by its class: drawn from its
 * fields (`objects.<class>`), and checked by them when an action writes them.
 */
export const COMPONENT_OBJECTS: Partial<Record<ComponentType, EngineObjectClass>> = {
  streamingSource: 'streamingSource',
}

/** What an action is asked to write of a component: its type and the props it gives. */
type Asked = { type: ComponentType; props: Record<string, unknown> }

/**
 * A component's props as stored: an engine object's null is its setting's default, taken out; a
 * script's null is a value of its own, kept.
 */
export const storedProps = (type: ComponentType, props: Record<string, unknown>) =>
  COMPONENT_OBJECTS[type] ? withoutNulls(props) : props

// Loose: a component's switch goes through as given; its id names the one it changes.
const PatchComponents = z.array(
  Component.pick({ type: true, props: true }).extend({ id: z.string().optional() }).loose(),
)

/** The props of `after` that differ from `before`'s: what a change of a component has to check. */
export const changedProps = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(after).filter(([name, value]) => !sameValues(before[name], value)),
  )

/**
 * An actor's patch (`level.addActor`, `level.updateActor`) with the components it gives as they
 * are stored (`storedProps`), and what of them to check: of an engine object's, the props one
 * changes of the component of the same id each actor it is written on holds (`held`, one list per
 * actor), all of one an actor lacks — a setting every one of them holds as it was is not refused
 * for being one the engine has dropped since. A list that is no components is left to the patch's
 * own check.
 */
export function askedPatch(
  patch: Record<string, unknown>,
  held: () => readonly (readonly Component[])[] = () => [],
): { patch: Record<string, unknown>; asked: Asked[] } {
  // Most patches give none: a scrub goes by here at every move.
  if (patch.components === undefined) return { patch, asked: [] }
  const given = PatchComponents.safeParse(patch.components).data
  if (!given) return { patch, asked: [] }
  const components = given.map(one => ({ ...one, props: storedProps(one.type, one.props) }))
  const actors = held()
  return {
    patch: { ...patch, components },
    asked: components.flatMap(one => {
      if (!COMPONENT_OBJECTS[one.type]) return []
      const found = actors.map(list => list.find(it => it.id === one.id && it.type === one.type))
      const before = found.filter(it => it !== undefined)
      // Whole where an actor it is written on lacks it.
      if (!found.length || before.length < found.length)
        return [{ type: one.type, props: one.props }]
      const changed = Object.entries(one.props).filter(([name, value]) =>
        before.some(it => !sameValues(it.props[name], value)),
      )
      return [{ type: one.type, props: Object.fromEntries(changed) }]
    }),
  }
}

/**
 * Refuses a setting of an engine-object component (`COMPONENT_OBJECTS`) the engine's schema does
 * not take — a misspelt or out-of-range one refused as written, not when the game starts. `asked`
 * holds stored props (`storedProps`): no null. Synchronous, as the edit after it: one with no value
 * to check — a switch, a reset, a source added bare — never waits; one with a value is refused
 * while the schema is not in yet (`requireEngineSchema`), which only an agent's first calls meet,
 * the panels drawing these rows once it is.
 */
export function checkComponents(asked: readonly Asked[]): void {
  for (const { type, props } of asked) {
    const object = COMPONENT_OBJECTS[type]
    if (object && Object.keys(props).length)
      checkValues(props, requireEngineSchema().objects[object], `${type} setting`)
  }
}
