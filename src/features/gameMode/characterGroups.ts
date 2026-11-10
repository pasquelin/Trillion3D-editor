import type { FieldSchema } from '@/engine/engineSchema'
import { isPartField } from '@/model/pawnParts'

/** A group of the character's fields, as the Game mode panel folds them. */
type CharacterGroupId =
  'walking' | 'jumping' | 'body' | 'view' | 'crouching' | 'swimming' | 'simulation' | 'other'

type CharacterGroup = {
  id: CharacterGroupId
  /** Open on sight: what a game is tuned by first. */
  open: boolean
  fields: readonly string[]
}

/**
 * The engine's character fields (`engine.schema` objects=character) in the groups they are drawn
 * in, after the reference editor's character movement categories. The schema says the fields,
 * their defaults and bounds; this table only where each one goes.
 */
const GROUPS: readonly CharacterGroup[] = [
  {
    id: 'walking',
    open: true,
    fields: [
      'walkSpeed',
      'maxAcceleration',
      'groundFriction',
      'brakingDecelerationWalking',
      'brakingFrictionFactor',
      'minAnalogWalkSpeed',
      'stepHeight',
      'maxSlope',
    ],
  },
  {
    id: 'jumping',
    open: true,
    fields: [
      'jumpSpeed',
      'jumpMaxCount',
      'jumpMaxHoldTime',
      'applyGravityWhileJumping',
      'dontFallBelowJumpZVelocityDuringJump',
      'airControl',
      'airControlBoostMultiplier',
      'airControlBoostVelocityThreshold',
      'gravityScale',
      'brakingDecelerationFalling',
      'fallingLateralFriction',
      'terminalVelocity',
    ],
  },
  {
    id: 'body',
    open: false,
    fields: ['eyeHeight', 'mass', 'pushStrength'],
  },
  {
    id: 'view',
    open: true,
    fields: ['lookSpeed', 'minPitch', 'maxPitch', 'headBob', 'landingDip'],
  },
  {
    id: 'crouching',
    open: false,
    fields: ['canCrouch', 'crouchedHeight', 'crouchedSpeed', 'crouchKeepsBase'],
  },
  {
    id: 'swimming',
    open: false,
    fields: [
      'canSwim',
      'swimSpeed',
      'swimBraking',
      'buoyancy',
      'fluidFriction',
      'flying',
      'flySpeed',
      'flyBraking',
    ],
  },
  {
    id: 'simulation',
    open: false,
    fields: [
      'brakingSubStepTime',
      'maxSimulationTimeStep',
      'maxSimulationIterations',
      'maxJumpApexAttemptsPerSimulation',
    ],
  },
]

/** Every field a group names, or no row draws: the arm's and the body's size are the pawn's parts'. */
const NAMED = new Set(GROUPS.flatMap(group => group.fields))

type DrawnGroup = {
  id: CharacterGroupId
  open: boolean
  fields: Record<string, FieldSchema>
}

/**
 * The groups drawn, each with its fields as the schema has them: every field of the schema once —
 * a field the engine adds that no group names lands in `other` —, those of the pawn's parts aside
 * (its spring arm's, its capsule's: `isPartField`), an empty group left out.
 */
export function characterGroupsOf(schema: Record<string, FieldSchema>): DrawnGroup[] {
  const pick = (fields: readonly string[]) =>
    Object.fromEntries(fields.flatMap(field => (schema[field] ? [[field, schema[field]]] : [])))
  const drawn: DrawnGroup[] = GROUPS.map(group => ({
    id: group.id,
    open: group.open,
    fields: pick(group.fields),
  }))
  const other: DrawnGroup = {
    id: 'other',
    open: false,
    fields: pick(Object.keys(schema).filter(field => !NAMED.has(field) && !isPartField(field))),
  }
  return [...drawn, other].filter(group => Object.keys(group.fields).length > 0)
}
