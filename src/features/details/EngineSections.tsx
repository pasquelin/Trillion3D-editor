import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionClipboard } from '@/components/PropertyClipboard'
import { PropertySection } from '@/components/PropertySection'
import { SearchField } from '@/components/SearchField'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import type { Actor } from '@/model/level'
import { FieldTarget } from '@/model/sequence'
import { fieldKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import { fieldWords } from '@/features/settings/fieldWords'
import { clipboardFieldOf, SchemaForm } from '@/features/settings/SchemaForm'
import { fromShown, markedValues, NONE, simpleOf } from '@/features/settings/schemaControl'
import { foldForSearch } from '@shared/text'
import {
  CATEGORIES,
  CLASS_OF,
  OPEN_CATEGORIES,
  placedFields,
  unplacedFields,
  type Place,
  type PlacedFields,
} from './engineCategories'
import { useWorldFacts } from './engineWorld'
import { needSentence } from './fieldNeeds'
import type { EngineTarget } from '@/model/engineFields'
import { changesOf, mixedKeys, useDetailsTargets, useEngineWrite } from './detailsTargets'
import { withEngineDefaults } from './engineDefaults'

/** Engine rows by target, named and explained as the engine's fields are (`engineFields.*`). */
function Rows({
  actor,
  groups,
  scId,
  filter,
}: {
  actor: Actor
  groups: PlacedFields[]
  scId: string
  filter?: string
}) {
  const schema = useEngineSchema()
  const { actors } = useDetailsTargets(actor)
  return (
    <>
      {groups.map(({ target, fields, blocked }) => (
        <TargetRows
          key={target}
          actor={actor}
          actors={actors}
          target={target}
          scId={scId}
          filter={filter}
          fields={schema ? withEngineDefaults(schema, actor, target, fields) : fields}
          blocked={blocked}
        />
      ))}
    </>
  )
}

function TargetRows({
  actor,
  actors,
  target,
  scId,
  filter,
  fields,
  blocked,
}: {
  actor: Actor
  actors: readonly Actor[]
  target: EngineTarget
  scId: string
  filter?: string
  fields: ReturnType<typeof withEngineDefaults>
  blocked: PlacedFields['blocked']
}) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  // Held across renders: `SchemaForm` is memoised, and a new set each time would redraw it whole.
  // Compared as the rows show them: `high` on one and 64 on another are one value.
  const mixed = useMemo(
    () => mixedKeys(actors.map(one => markedValues(fields, one.engine?.[target] ?? NO_VALUES))),
    [actors, target, fields],
  )
  const said = useMemo(
    () =>
      schema && blocked
        ? Object.fromEntries(
            Object.entries(blocked).map(([name, need]) => [name, needSentence(t, need, schema)]),
          )
        : undefined,
    [schema, blocked, t],
  )
  const write = useEngineWrite(actor, target)
  const values: Record<string, unknown> = actor.engine?.[target] ?? NO_VALUES
  // The writers read the render's values when called, and keep their identity for the memo.
  const latest = useLatest({ write, values })
  // The form hands back the field's whole value: what moved in it is what each target takes, a
  // nested object's other keys staying what each actor had. A field's « none » is set whole, the
  // null kept as the engine's none, where an edit's null is a reset.
  const onChange = useCallback(
    (field: string, value: unknown) =>
      value === NONE
        ? latest.current.write.set({ [field]: null })
        : latest.current.write.edit({ [field]: changesOf(latest.current.values[field], value) }),
    [latest],
  )
  const onPaste = useCallback(
    (field: string, value: unknown) => latest.current.write.set({ [field]: value }),
    [latest],
  )
  // A field track keys an actor's node, material or light: each row of theirs its key.
  const keyed = FieldTarget.options.find(one => one === target)
  return (
    <SchemaForm
      fields={fields}
      values={values}
      filter={filter}
      scId={`${scId}.${target}`}
      words={fieldWords(`objects.${CLASS_OF[target]}`)}
      mixed={mixed}
      blocked={said}
      actionFor={keyed && fieldKeys[keyed]}
      onChange={onChange}
      onPaste={onPaste}
    />
  )
}

const NO_VALUES: Record<string, unknown> = {}

/** The engine rows a studio section draws after its own (`engineCategories.ts`). */
export function EngineFields({ actor, place }: { actor: Actor; place: Place }) {
  const schema = useEngineSchema()
  // Actors of different kinds share no engine class: none of their rows is drawn; nor for a
  // sequence's own actor, whose template no engine field is written on.
  const { sameKind, spawn } = useDetailsTargets(actor)
  const world = useWorldFacts(schema)
  if (!schema || !world || !sameKind || spawn) return null
  return (
    <Rows
      actor={actor}
      groups={placedFields(schema, actor, place, world)}
      scId={`details.${place}`}
    />
  )
}

/** The categories the studio has no section for, each drawn when the actor has rows in it. */
export function EngineCategorySections({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const world = useWorldFacts(schema)
  if (!schema || !world) return null
  return (
    <>
      {CATEGORIES.map(category => {
        const groups = placedFields(schema, actor, category, world)
        if (!groups.length) return null
        const section = (
          <PropertySection
            key={category}
            title={t(`details.categories.${category}`)}
            description={t(`details.categoryHints.${category}`)}
            scId={`details.${category}`}
            defaultOpen={OPEN_CATEGORIES.has(category)}
          >
            <Rows actor={actor} groups={groups} scId={`details.${category}`} />
          </PropertySection>
        )
        const [only] = groups
        // Pasted whole in one write, so one undo step: a category spanning two engine objects
        // would take two, and offers no section paste.
        return groups.length === 1 && only ? (
          <CategoryClipboard key={category} actor={actor} group={only}>
            {section}
          </CategoryClipboard>
        ) : (
          section
        )
      })}
    </>
  )
}

/** An engine category's Copy / Paste of its section: its fields, as the rows show them. */
function CategoryClipboard({
  actor,
  group,
  children,
}: {
  actor: Actor
  group: PlacedFields
  children: ReactNode
}) {
  const write = useEngineWrite(actor, group.target)
  const values: Record<string, unknown> = actor.engine?.[group.target] ?? {}
  // A pasted section writes what it can: a row that waits takes no value, this way or another.
  const fields = Object.entries(group.fields)
    .filter(([name]) => !group.blocked?.[name])
    .map(([name, schema]) => clipboardFieldOf(name, schema, values[name]))
  return (
    <SectionClipboard
      // Copied as the rows show them (`clipboardFieldOf`): an angle taken back in radians.
      onPatch={patch =>
        write.set(
          Object.fromEntries(
            Object.entries(patch).map(([name, value]) => {
              const schema = group.fields[name]
              return [name, schema ? fromShown(simpleOf(schema), value) : value]
            }),
          ),
        )
      }
      fields={fields}
    >
      {children}
    </SectionClipboard>
  )
}

/**
 * The engine fields of the selected actor no section places, by the engine's own names and
 * meanings: what a newer engine adds is one click away until Details gives it its category.
 */
export function EngineSections({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const world = useWorldFacts(schema)
  const [query, setQuery] = useState('')
  if (!schema || !world) return null
  const groups = unplacedFields(schema, actor, world)
  if (groups.length === 0) return null
  const filter = foldForSearch(query.trim()) || undefined

  return (
    <PropertySection
      title={t('details.engine')}
      description={t('details.engineHint')}
      scId="details.engine"
      defaultOpen={false}
    >
      <div className="px-3 py-1">
        <SearchField
          label={t('details.engineSearch')}
          value={query}
          onChange={setQuery}
          scId="details.engine.search"
        />
      </div>
      {groups.map(group => (
        <PropertySection
          key={group.target}
          title={t(`details.engineTargets.${group.target}`)}
          scId={`details.engine.${group.target}`}
          defaultOpen={filter !== undefined}
        >
          <Rows actor={actor} groups={[group]} scId="details.engine" filter={filter} />
        </PropertySection>
      ))}
    </PropertySection>
  )
}
