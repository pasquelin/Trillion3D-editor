import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import type { FieldSchema } from '@/engine/engineSchema'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { ActorOf } from '@/model/level'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, usePatch } from './detailsTargets'

/**
 * A pawn's parts in Details, as the reference editor lays its Spring Arm and Capsule components:
 * the whole form, category by category. A row the engine carries is drawn from its schema
 * (`engine.schema` objects=character: its default, its bounds) and written on the part under the
 * engine's name; a row of the reference form the engine has no field for yet is shown greyed, at
 * the reference's value, its tooltip saying so (docs/fr/ecarts-moteur.md). Those greyed rows are
 * the only hand-listed values here: each turns live, read from the schema, the day the engine
 * names a field so.
 */

/** A row of a part's form: an engine character field, or a value the editor holds itself. */
type Row = {
  /** The engine's character field, by name; or the editor's own row (`own`). */
  name: string
  /** The reference form's value, shown greyed while the engine has no such field. */
  lacking?: FieldValue
  spec?: PropertySpec
  /** A choice the reference offers, its words under `details.<part>.choices.<name>.` */
  choices?: readonly string[]
}

type Category = { id: string; rows: readonly Row[] }

/** Metres: the step a length takes in the form. */
const METRES: PropertySpec = { control: 'number', min: 0, step: 0.05 }
const OFFSET: PropertySpec = { control: 'vector3', step: 0.05 }

/** The pro editor's camera lag speed, the engine's own word for a soft lag (`characterArm.ts`). */
const LAG_ON = 10

const ARM_CATEGORIES: readonly Category[] = [
  {
    id: 'camera',
    rows: [
      { name: 'armLength', spec: METRES },
      { name: 'armOffset', spec: OFFSET },
      { name: 'armTargetOffset', lacking: [0, 0, 0], spec: OFFSET },
    ],
  },
  {
    id: 'collision',
    rows: [
      { name: 'armCollision' },
      { name: 'armProbeRadius', spec: { control: 'number', min: 0, step: 0.01 } },
      { name: 'armProbeChannel', lacking: 'camera', choices: ['camera', 'visibility'] },
      // What the arm does against a post: the engine shortens it; a camera that stops as a ball
      // against it, the arm keeping its length, it has not yet.
      { name: 'armObstacle', lacking: 'shorten', choices: ['shorten', 'block'] },
    ],
  },
  {
    id: 'cameraSettings',
    rows: [
      // The engine's arm always turns with the look: on, and not to be turned off yet.
      { name: 'armFollowsLook', lacking: true },
      { name: 'inheritPitch' },
      { name: 'armInheritYaw', lacking: true },
      { name: 'armInheritRoll', lacking: false },
    ],
  },
  {
    id: 'lag',
    rows: [
      { name: 'armLag' },
      { name: 'armLagSpeed', spec: { control: 'number', min: 0, step: 0.5 } },
      { name: 'armLagMaxDistance', spec: METRES },
      { name: 'armRotationLag', lacking: false },
      { name: 'armRotationLagSpeed', lacking: 10, spec: { control: 'number', min: 0, step: 0.5 } },
      { name: 'armLagSubstepping', lacking: true },
      {
        name: 'armLagMaxTimeStep',
        lacking: 1 / 60,
        spec: { control: 'number', min: 0, step: 0.001 },
      },
      { name: 'armDrawLagMarkers', lacking: false },
    ],
  },
]

const CAPSULE_CATEGORIES: readonly Category[] = [
  {
    id: 'shape',
    rows: [
      { name: 'capsuleHeight', spec: { control: 'number', min: 0.1, step: 0.01 } },
      { name: 'capsuleRadius', spec: { control: 'number', min: 0.05, step: 0.01 } },
    ],
  },
]

const ENGINE_LACKS = 'details.needs.say.engineLacks'
const LAG_FIRST = 'details.needs.say.lagFirst'

type Part = ActorOf<'springArm'> | ActorOf<'bodyCapsule'>

/** The rows of `category` for one part, each read from the part, the schema, or the reference. */
function rowsOf(
  part: Part,
  category: Category,
  schema: Record<string, FieldSchema>,
  words: string,
): PropertyField[] {
  const own = part.character ?? {}
  const lagged = (numberOf(own.armLagSpeed) ?? 0) > 0
  return category.rows.map((row): PropertyField => {
    const choice: PropertySpec | undefined = row.choices && {
      control: 'choice',
      options: row.choices,
      labelPrefix: `${words}.choices.${row.name}.`,
    }
    if (row.name === 'inheritPitch')
      return { name: row.name, value: part.kind !== 'springArm' || part.inheritPitch !== false }
    if (row.name === 'armLag') return { name: row.name, value: lagged }
    const field = schema[row.name]
    if (!field)
      return {
        name: row.name,
        value: row.lacking ?? false,
        spec: choice ?? row.spec,
        blocked: ENGINE_LACKS,
      }
    const value = asFieldValue(own[row.name]) ?? asFieldValue(field.default)
    const waits = row.name.startsWith('armLag') && !lagged
    return {
      name: row.name,
      value: value ?? 0,
      fallback: asFieldValue(field.default),
      spec: choice ?? row.spec,
      ...(waits && { blocked: LAG_FIRST }),
    }
  })
}

const numberOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

function asFieldValue(value: unknown): FieldValue | undefined {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return value
  if (Array.isArray(value) && value.length === 3 && value.every(one => typeof one === 'number')) {
    const [x, y, z] = value
    return [x, y, z]
  }
  return undefined
}

/** One category of a part's form, as a section of its own. */
function PartCategory({
  part,
  category,
  words,
}: {
  part: Part
  category: Category
  words: 'details.springArm' | 'details.bodyCapsule'
}) {
  const { t } = useTranslation()
  const schema = useEngineSchema()?.objects.character
  const patch = usePatch(part)
  const fields = useCommonFields(part, one => (schema ? rowsOf(one, category, schema, words) : []))
  // Until the schema is read, no row can tell what the engine carries from what it lacks.
  if (!schema) return null
  return (
    <DescriptorSection
      title={t(`${words}.categories.${category.id}`)}
      scId={`${part.kind}.${category.id}`}
      fields={fields}
      labelPrefix={`${words}.fields.`}
      hintPrefix={`${words}.hints.`}
      onChange={(name, value) => {
        if (name === 'inheritPitch')
          return patch({ inheritPitch: value === true ? undefined : false })
        if (name === 'armLag')
          return patch({ character: { armLagSpeed: value === true ? LAG_ON : 0 } })
        patch({ character: { [name]: value } })
      }}
    />
  )
}

/** Details › the spring arm: its whole form, the camera hanging at its socket. */
export function SpringArmSections({ actor }: { actor: ActorOf<'springArm'> }) {
  return ARM_CATEGORIES.map(category => (
    <PartCategory key={category.id} part={actor} category={category} words="details.springArm" />
  ))
}

/** Details › the pawn's capsule: the body the physics holds. */
export function BodyCapsuleSections({ actor }: { actor: ActorOf<'bodyCapsule'> }) {
  return CAPSULE_CATEGORIES.map(category => (
    <PartCategory key={category.id} part={actor} category={category} words="details.bodyCapsule" />
  ))
}
