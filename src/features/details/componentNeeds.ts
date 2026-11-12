import type { TFunction } from 'i18next'
import type { Component } from '@/model/level'
import { oscillatorOf } from '@/runtime/components'
import { SCRIPT_SOURCE } from '@/runtime/scriptProps'
import { needChange, needOn, needSentence, type Need } from './fieldNeeds'

/**
 * What a component's field waits on that the person can do first, as the runtime reads it: the
 * field stays in sight, greyed, its tooltip saying what to do. Pure, so the rule the panel draws is
 * the one a test reads. A sentence of the shared table, or one of this face's own.
 */
type ComponentWait = Need

export function componentWaitsOn(component: Component, key: string): ComponentWait | undefined {
  // `componentsOf` (`actors.ts`) hands the game the enabled components only.
  if (!component.enabled) return needOn('game.fields.enabled')
  // `oscillate`: start + offset × sin(…), so with no offset there is no swing for a period to time.
  if (
    component.type === 'oscillator' &&
    key === 'period' &&
    oscillatorOf(component).offset.every(axis => axis === 0)
  )
    return needChange('game.fields.offset')
  // `sourceSet.ts` (engine): with no grid listed, include and exclude both stream every grid.
  const grids = component.props.targetGrids
  if (
    component.type === 'streamingSource' &&
    key === 'targetBehavior' &&
    !(Array.isArray(grids) && grids.length > 0)
  )
    return { turn: 'change', names: [{ field: 'targetGrids', scope: 'objects.streamingSource' }] }
  // `attachScripts` (`sessionScripts.ts`) runs nothing for a component that names no file.
  const source = component.props[SCRIPT_SOURCE]
  if (
    component.type === 'script' &&
    key !== SCRIPT_SOURCE &&
    (typeof source !== 'string' || !source)
  )
    return { own: 'game.needs.script' }
  return undefined
}

/** The sentence a greyed field opens its tooltip on, or none while it takes changes. */
export function componentBlocked(t: TFunction, component: Component, key: string) {
  const wait = componentWaitsOn(component, key)
  return wait && needSentence(t, wait, null)
}
