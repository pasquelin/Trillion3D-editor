import type { FieldSchema } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { isPartField } from '@/model/avatarParts'

/** A group of the character's fields, as the Game mode panel folds them. */
type CharacterGroupId =
  | 'walking'
  | 'jumping'
  | 'body'
  | 'weight'
  | 'view'
  | 'crouching'
  | 'swimming'
  | 'simulation'
  | 'other'

type CharacterGroup = {
  id: CharacterGroupId
  /** Open on sight: what a game is tuned by first. */
  open: boolean
  fields: readonly string[]
  /**
   * The engine module its fields act through (`projectModules.ts`): not drawn while the project
   * switches it off. The body moves by the physics alone: without it, the engine's resting body
   * stands where it was put, and none of these fields is read.
   */
  module?: string
}

/**
 * The engine's character fields (`engine.schema` objects=character) in the groups they are drawn
 * in, after the reference editor's character movement categories. The schema says the fields,
 * their defaults and bounds; this table only where each one goes.
 */
const GROUPS: readonly CharacterGroup[] = [
  {
    id: 'walking',
    module: 'physics',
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
    module: 'physics',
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
    fields: ['eyeHeight'],
  },
  {
    id: 'weight',
    module: 'physics',
    open: false,
    fields: ['mass', 'pushStrength'],
  },
  {
    id: 'view',
    open: true,
    fields: ['lookSpeed', 'minPitch', 'maxPitch', 'headBob', 'landingDip'],
  },
  {
    id: 'crouching',
    module: 'physics',
    open: false,
    fields: ['canCrouch', 'crouchedHeight', 'crouchedSpeed', 'crouchKeepsBase'],
  },
  {
    id: 'swimming',
    module: 'physics',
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
    module: 'physics',
    open: false,
    fields: [
      'brakingSubStepTime',
      'maxSimulationTimeStep',
      'maxSimulationIterations',
      'maxJumpApexAttemptsPerSimulation',
    ],
  },
]

/** Every field a group names, or no row draws: the arm's and the body's size are the avatar's parts'. */
const NAMED = new Set(GROUPS.flatMap(group => group.fields))

type DrawnGroup = {
  id: CharacterGroupId
  open: boolean
  fields: Record<string, FieldSchema>
}

/**
 * The groups drawn, each with its fields as the schema has them: every field of the schema once —
 * a field the engine adds that no group names lands in `other` —, those of the avatar's parts aside
 * (its arm camera's, its capsule's: `isPartField`), an empty group left out, and none of a module
 * the project switched off (`modules`).
 */
export function characterGroupsOf(
  schema: Record<string, FieldSchema>,
  modules: ProjectModules,
): DrawnGroup[] {
  const pick = (fields: readonly string[]) =>
    Object.fromEntries(fields.flatMap(field => (schema[field] ? [[field, schema[field]]] : [])))
  const drawn: DrawnGroup[] = GROUPS.filter(group => moduleOn(modules, group.module)).map(
    group => ({ id: group.id, open: group.open, fields: pick(group.fields) }),
  )
  const other: DrawnGroup = {
    id: 'other',
    open: false,
    fields: pick(Object.keys(schema).filter(field => !NAMED.has(field) && !isPartField(field))),
  }
  return [...drawn, other].filter(group => Object.keys(group.fields).length > 0)
}
