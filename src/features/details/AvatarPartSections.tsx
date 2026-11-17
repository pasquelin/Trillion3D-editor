import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { useProjectModules } from '@/engine/openProjectModules'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import type { ActorOf } from '@/model/level'
import { PART_TAKES } from '@/model/avatarParts'
import { mixedKeys, useDetailsTargets, usePatch } from './detailsTargets'
import { boundedFields } from './engineFieldBounds'
import { needSentence } from './fieldNeeds'

/**
 * An avatar's parts in Details, as the reference editor lays its Arm Camera and Capsule components:
 * the whole form, category by category, each row the engine's character field (`engine.schema`
 * objects=character), drawn from its schema as the game mode's are — its words, its default, its
 * bounds — and written on the part under the engine's name; an `arm…` or `capsule…` field the
 * engine adds and no category names lands in « Other ».
 */

/**
 * A category's rows in order, engine character fields by name, and the engine module they act
 * through (`projectModules.ts`): not drawn while the project switches it off.
 */
type Category = { id: string; rows: readonly string[]; module?: string }

const ARM_CATEGORIES: readonly Category[] = [
  { id: 'camera', rows: ['armLength', 'armOffset', 'armTargetOffset'] },
  // The arm's sweep against the world is a query of the physics: none without it.
  {
    id: 'collision',
    rows: ['armCollision', 'armProbeRadius', 'armProbeChannel'],
    module: 'physics',
  },
  {
    id: 'cameraSettings',
    rows: ['armFollowsLook', 'armInheritPitch', 'armInheritYaw', 'armInheritRoll'],
  },
  {
    id: 'lag',
    rows: [
      'armLag',
      'armLagSpeed',
      'armLagMaxDistance',
      'armRotationLag',
      'armRotationLagSpeed',
      'armLagSubstepping',
      'armLagMaxTimeStep',
      'armDrawLagMarkers',
    ],
  },
]

const CAPSULE_CATEGORIES: readonly Category[] = [
  { id: 'shape', rows: ['capsuleHeight', 'capsuleRadius'] },
]

const LAGS = ['armLag', 'armRotationLag']

/**
 * The rows that wait on switches, as the reference greys them: each on its needs in turn, a need
 * met by any of its switches on — a lag's settings on that lag, the sub-step's length on the
 * sub-steps too.
 */
const WAITS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  armLagSpeed: [['armLag']],
  armLagMaxDistance: [['armLag']],
  armRotationLagSpeed: [['armRotationLag']],
  armLagSubstepping: [LAGS],
  armLagMaxTimeStep: [LAGS, ['armLagSubstepping']],
  // The engine marks where a lag holds the arm's origin: its turn's lag draws none.
  armDrawLagMarkers: [['armLag']],
}

/** Where the engine's words for the character's fields are, the game mode's own. */
const CHARACTER = 'objects.character'
const CHARACTER_WORDS = fieldWords(CHARACTER)

type Part = ActorOf<'armCamera'> | ActorOf<'bodyCapsule'>
type Words = 'details.armCamera' | 'details.bodyCapsule'

/** A category as drawn: the engine's fields of its rows the schema names, in order. */
type Drawn = { id: string; fields: Record<string, FieldSchema> }

/**
 * The part's categories, and « Other » holding the engine fields of its own none of them names;
 * none of a module the project switched off.
 */
function categoriesOf(
  part: Part['kind'],
  schema: Record<string, FieldSchema>,
  modules: ProjectModules,
): Drawn[] {
  const named = part === 'armCamera' ? ARM_CATEGORIES : CAPSULE_CATEGORIES
  const listed = new Set(named.flatMap(category => category.rows))
  const other = Object.keys(schema).filter(field => PART_TAKES[part](field) && !listed.has(field))
  const all: readonly Category[] = other.length ? [...named, { id: 'other', rows: other }] : named
  return all
    .filter(category => moduleOn(modules, category.module))
    .map(({ id, rows }) => ({
      id,
      fields: Object.fromEntries(rows.flatMap(row => (schema[row] ? [[row, schema[row]]] : []))),
    }))
}

const NO_VALUES: Record<string, unknown> = {}

/** One category of a part's form, as a section of its own, as every part edited together holds it. */
function PartCategory({
  part,
  category: { id, fields },
  engine,
  words,
}: {
  part: Part
  category: Drawn
  engine: EngineSchema
  words: Words
}) {
  const { t } = useTranslation()
  const patch = usePatch(part)
  const { actors } = useDetailsTargets(part)
  // Held across renders: `SchemaForm` is memoised, and a new set each time would redraw it whole.
  const mixed = useMemo(
    () =>
      mixedKeys(
        actors.map(one =>
          one.kind === 'armCamera' || one.kind === 'bodyCapsule'
            ? (one.character ?? NO_VALUES)
            : NO_VALUES,
        ),
      ),
    [actors],
  )
  const values = part.character ?? NO_VALUES
  // A row waiting on a switch says which to turn on first; one left unset is the engine's default.
  const blocked = useMemo(() => {
    const on = (field: string) =>
      (values[field] ?? engine.objects.character[field]?.default) === true
    const said = (need: readonly string[]) =>
      needSentence(
        t,
        { turn: 'on', names: need.map(field => ({ field, scope: CHARACTER })) },
        engine,
      )
    const waiting = Object.keys(fields).flatMap((name): [string, string][] => {
      const unmet = WAITS[name]?.find(need => !need.some(on))
      return unmet ? [[name, said(unmet)]] : []
    })
    return waiting.length ? Object.fromEntries(waiting) : undefined
  }, [fields, values, engine, t])
  // The writer keeps its identity for the memoised form, the patch read when called.
  const latest = useLatest(patch)
  const write = useCallback(
    (name: string, value: unknown) => latest.current({ character: { [name]: value } }),
    [latest],
  )
  const scId = `${part.kind}.${id}`
  return (
    <PropertySection title={t(`${words}.categories.${id}`)} scId={scId}>
      <SchemaForm
        fields={fields}
        values={values}
        scId={scId}
        words={CHARACTER_WORDS}
        mixed={mixed}
        blocked={blocked}
        onChange={write}
      />
    </PropertySection>
  )
}

/** A part's categories, once the schema is read. */
function PartSections({ part, words }: { part: Part; words: Words }) {
  const engine = useEngineSchema()
  const modules = useProjectModules()
  const schema = engine?.objects.character
  const categories = useMemo(
    () => (schema ? categoriesOf(part.kind, boundedFields(CHARACTER, schema), modules) : []),
    [part.kind, schema, modules],
  )
  if (!engine) return null
  return categories.map(category => (
    <PartCategory key={category.id} part={part} category={category} engine={engine} words={words} />
  ))
}

/** Details › the arm camera: its whole form, the camera hanging at its socket. */
export function ArmCameraSections({ actor }: { actor: ActorOf<'armCamera'> }) {
  return <PartSections part={actor} words="details.armCamera" />
}

/** Details › the avatar's capsule: the body the physics holds. */
export function BodyCapsuleSections({ actor }: { actor: ActorOf<'bodyCapsule'> }) {
  return <PartSections part={actor} words="details.bodyCapsule" />
}
