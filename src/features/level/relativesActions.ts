import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { reparent } from '@/model/edits'
import { actorById, isWithin } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { childrenOfAll, sameKindAs } from '@/model/relatives'
import { AXES, CHANNELS, movementLocked } from '@/model/axisLocks'
import {
  actorsAsked,
  editLevel,
  holdAxis,
  noLevel,
  requireLevel,
  selectActors,
  useLevelStore,
} from '@/stores/level'

/** Selection by relation, and Attach: the selection read through the hierarchy. */

/** What Attach would move under `parent`: what is not there already. */
export const attachMoves = (level: Level, ids: readonly string[], parent: string): string[] =>
  ids.filter(id => id !== parent && actorById(level, id)?.parentId !== parent)

export const RELATIVES_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.lockMovement',
    title: 'actions.level.lockMovement',
    description:
      "Lock movement, through AI Desktop Studio's padlocks: holds every axis of the position, rotation and scale of actors (ids, default the selection), so neither the handles, the Details nor level.setTransform can move them; locked false lets them go, absent toggles. Session state, like each padlock (level.holdAxis): no document, no undo. Returns { locked }.",
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      locked: z.boolean().optional(),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids, locked }) => {
      const chosen = actorsAsked(ids, 'lock')
      const next = locked ?? !movementLocked(chosen, useLevelStore.getState().lockedAxes)
      for (const actorId of chosen)
        for (const channel of CHANNELS)
          for (const axis of AXES) holdAxis({ actorId, channel, axis }, next)
      return { locked: next }
    },
  }),
  defineAction({
    name: 'level.selectChildren',
    title: 'actions.level.selectChildren',
    description:
      'Selects what hangs under actors (ids, default the selection), in place of them: their immediate children, or with recursive every descendant (the Outliner’s Select children, Select all descendants). Changes no document. Returns the selection.',
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      recursive: z.boolean().optional().describe('Every level below, not only the first'),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids, recursive }) => {
      const found = childrenOfAll(
        requireLevel(),
        actorsAsked(ids, 'look under'),
        recursive ?? false,
      )
      if (found.length === 0) throw new Error('Nothing hangs under these actors')
      selectActors(found)
      return { selection: useLevelStore.getState().selection }
    },
  }),
  defineAction({
    name: 'level.selectSameKind',
    title: 'actions.level.selectSameKind',
    description:
      'Selects every actor of the scene of the same kind as actors (ids, default the selection) — a mesh of the same shape, a light of the same type. Changes no document. Returns the selection.',
    input: z.object({ ids: z.array(z.string()).min(1).optional() }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ ids }) => {
      selectActors(sameKindAs(requireLevel(), actorsAsked(ids, 'match')))
      return { selection: useLevelStore.getState().selection }
    },
  }),
  defineAction({
    name: 'level.attach',
    title: 'actions.level.attach',
    description:
      'Attach actors (Alt+B): hangs actors (ids, default the selection but its last actor) under a parent (parentId, default the last selected actor), keeping their own numbers, as dropping them on its row in the Outliner does. An actor cannot go under itself or its children. One undo step.',
    input: z.object({
      ids: z.array(z.string()).min(1).optional(),
      parentId: z.string().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ ids, parentId }) => {
      const selection = useLevelStore.getState().selection
      const parent = parentId ?? selection.at(-1)
      const level = requireLevel()
      if (!parent || !actorById(level, parent))
        throw new Error('Give parentId or select a parent last')
      const moving = attachMoves(level, ids ?? selection.slice(0, -1), parent)
      if (moving.length === 0)
        throw new Error('Nothing to attach: select the actors, then the parent')
      if (moving.some(id => isWithin(level, parent, id)))
        throw new Error('An actor cannot be attached under itself or its own children')
      editLevel(`attach:${moving.join(',')}`, current => reparent(current, moving, parent))
      return { ids: moving, parentId: parent }
    },
  }),
]
