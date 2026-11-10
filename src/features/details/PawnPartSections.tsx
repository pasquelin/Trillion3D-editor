import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { DescriptorRows } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import type { FieldSchema } from '@/engine/engineSchema'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { characterNumber, type ActorOf } from '@/model/level'
import { PART_TAKES } from '@/model/pawnParts'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { mixedKeys, useCommonFields, useDetailsTargets, usePatch } from './detailsTargets'

/**
 * A pawn's parts in Details, as the reference editor lays its Spring Arm and Capsule components:
 * the whole form, category by category. A row the engine carries is the engine's character field
 * (`engine.schema` objects=character), drawn from its schema as the game mode's are — its words,
 * its default, its bounds — and written on the part under the engine's name; an `arm…` or
 * `capsule…` field the engine adds and no category names lands in « Other ».
 */

/**
 * A row the engine has no field for, the only rows listed by hand here: the editor's own (no
 * `lacking`: whether the arm tilts, whether the camera lags), or one of the reference form shown
 * greyed at the reference's value, its tooltip saying so (docs/fr/ecarts-moteur.md) — drawn from
 * the schema the day the engine names a field so.
 */
type HeldRow = {
  name: string
  /** The reference form's value, shown greyed while the engine has no such field. */
  lacking?: FieldValue
  spec?: PropertySpec
  /** A choice the reference offers, its words under `details.<part>.choices.<name>.` */
  choices?: readonly string[]
}

/** A category's rows in order: an engine character field by name, or a row held by hand. */
type Category = { id: string; rows: readonly (string | HeldRow)[] }

const OFFSET: PropertySpec = { control: 'vector3', step: 0.05 }

/** The pro editor's camera lag speed, the engine's own word for a soft lag (`characterArm.ts`). */
const LAG_ON = 10

const ARM_CATEGORIES: readonly Category[] = [
  {
    id: 'camera',
    rows: ['armLength', 'armOffset', { name: 'armTargetOffset', lacking: [0, 0, 0], spec: OFFSET }],
  },
  {
    id: 'collision',
    rows: [
      'armCollision',
      'armProbeRadius',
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
      'armLagSpeed',
      'armLagMaxDistance',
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
  { id: 'shape', rows: ['capsuleHeight', 'capsuleRadius'] },
]

const ENGINE_LACKS = 'details.needs.say.engineLacks'
const LAG_FIRST = 'details.needs.say.lagFirst'

/** The engine's words for the character's fields, the game mode's own. */
const CHARACTER_WORDS = fieldWords('objects.character')

type Part = ActorOf<'springArm'> | ActorOf<'bodyCapsule'>
type Words = 'details.springArm' | 'details.bodyCapsule'

const nameOf = (row: string | HeldRow): string => (typeof row === 'string' ? row : row.name)

/** Whether the arm's camera lags, which the lag's other rows wait on. */
const lagged = (part: Part): boolean => (characterNumber(part.character, 'armLagSpeed') ?? 0) > 0

/** The part's categories, and « Other » holding the engine fields of its own none of them names. */
function categoriesOf(part: Part['kind'], schema: Record<string, FieldSchema>): Category[] {
  const named = part === 'springArm' ? ARM_CATEGORIES : CAPSULE_CATEGORIES
  const listed = new Set(named.flatMap(category => category.rows.map(nameOf)))
  const other = Object.keys(schema).filter(field => PART_TAKES[part](field) && !listed.has(field))
  return other.length ? [...named, { id: 'other', rows: other }] : [...named]
}

/** A run of rows drawn together: the engine's from its schema, or rows held by hand. */
type Run = { engine: Record<string, FieldSchema> } | { held: readonly HeldRow[] }

/**
 * A category as runs of rows in its order: a row is the engine's while the schema names it — a
 * row held by hand turning live the day it does —, an engine field the schema lacks left out.
 */
function runsOf(category: Category, schema: Record<string, FieldSchema>): Run[] {
  const runs: Run[] = []
  for (const row of category.rows) {
    const name = nameOf(row)
    const field = schema[name]
    const last = runs.at(-1)
    if (field) {
      if (last && 'engine' in last) last.engine[name] = field
      else runs.push({ engine: { [name]: field } })
    } else if (typeof row !== 'string') {
      if (last && 'held' in last) runs[runs.length - 1] = { held: [...last.held, row] }
      else runs.push({ held: [row] })
    }
  }
  return runs
}

/** The rows held by hand for one part: its own switches, and the reference's rows greyed. */
function heldFields(part: Part, rows: readonly HeldRow[], words: Words): PropertyField[] {
  return rows.map((row): PropertyField => {
    if (row.name === 'inheritPitch')
      return { name: row.name, value: part.kind !== 'springArm' || part.inheritPitch !== false }
    if (row.name === 'armLag') return { name: row.name, value: lagged(part) }
    const choice: PropertySpec | undefined = row.choices && {
      control: 'choice',
      options: row.choices,
      labelPrefix: `${words}.choices.${row.name}.`,
    }
    return {
      name: row.name,
      value: row.lacking ?? false,
      spec: choice ?? row.spec,
      blocked: ENGINE_LACKS,
    }
  })
}

const NO_VALUES: Record<string, unknown> = {}

/** The engine's rows of a run, as every part edited together holds them. */
function EngineRows({
  part,
  fields,
  scId,
  write,
}: {
  part: Part
  fields: Record<string, FieldSchema>
  scId: string
  write: (name: string, value: unknown) => void
}) {
  const { t } = useTranslation()
  const { actors } = useDetailsTargets(part)
  // Held across renders: `SchemaForm` is memoised, and a new set each time would redraw it whole.
  const mixed = useMemo(
    () =>
      mixedKeys(
        actors.map(one =>
          one.kind === 'springArm' || one.kind === 'bodyCapsule'
            ? (one.character ?? NO_VALUES)
            : NO_VALUES,
        ),
      ),
    [actors],
  )
  // The lag's speeds wait while the camera follows without lag: « Camera lag » first.
  const waiting = !lagged(part)
  const blocked = useMemo(
    () =>
      waiting
        ? Object.fromEntries(
            Object.keys(fields)
              .filter(name => name.startsWith('armLag'))
              .map(name => [name, t(LAG_FIRST)]),
          )
        : undefined,
    [fields, t, waiting],
  )
  return (
    <SchemaForm
      fields={fields}
      values={part.character ?? NO_VALUES}
      scId={scId}
      words={CHARACTER_WORDS}
      mixed={mixed}
      blocked={blocked}
      onChange={write}
    />
  )
}

/** One category of a part's form, as a section of its own. */
function PartCategory({
  part,
  category,
  schema,
  words,
}: {
  part: Part
  category: Category
  schema: Record<string, FieldSchema>
  words: Words
}) {
  const { t } = useTranslation()
  const patch = usePatch(part)
  const runs = useMemo(() => runsOf(category, schema), [category, schema])
  const held = useMemo(() => runs.flatMap(run => ('held' in run ? run.held : [])), [runs])
  const fields = useCommonFields(part, one => heldFields(one, held, words))
  // The writer keeps its identity for the memoised form, the patch read when called.
  const latest = useLatest(patch)
  const write = useCallback(
    (name: string, value: unknown) => latest.current({ character: { [name]: value } }),
    [latest],
  )
  const scId = `${part.kind}.${category.id}`
  return (
    <PropertySection title={t(`${words}.categories.${category.id}`)} scId={scId}>
      {runs.map((run, at) =>
        'engine' in run ? (
          <EngineRows key={at} part={part} fields={run.engine} scId={scId} write={write} />
        ) : (
          <DescriptorRows
            key={at}
            fields={fields.filter(field => run.held.some(row => row.name === field.name))}
            scId={scId}
            labelPrefix={`${words}.fields.`}
            hintPrefix={`${words}.hints.`}
            onChange={(name, value) => {
              if (name === 'inheritPitch')
                return patch({ inheritPitch: value === true ? undefined : false })
              if (name === 'armLag')
                return patch({ character: { armLagSpeed: value === true ? LAG_ON : 0 } })
              write(name, value)
            }}
          />
        ),
      )}
    </PropertySection>
  )
}

/** A part's categories, once the schema is read: until then no row can tell what the engine
 *  carries from what it lacks. */
function PartSections({ part, words }: { part: Part; words: Words }) {
  const schema = useEngineSchema()?.objects.character
  const categories = useMemo(
    () => (schema ? categoriesOf(part.kind, schema) : []),
    [part.kind, schema],
  )
  if (!schema) return null
  return categories.map(category => (
    <PartCategory key={category.id} part={part} category={category} schema={schema} words={words} />
  ))
}

/** Details › the spring arm: its whole form, the camera hanging at its socket. */
export function SpringArmSections({ actor }: { actor: ActorOf<'springArm'> }) {
  return <PartSections part={actor} words="details.springArm" />
}

/** Details › the pawn's capsule: the body the physics holds. */
export function BodyCapsuleSections({ actor }: { actor: ActorOf<'bodyCapsule'> }) {
  return <PartSections part={actor} words="details.bodyCapsule" />
}
