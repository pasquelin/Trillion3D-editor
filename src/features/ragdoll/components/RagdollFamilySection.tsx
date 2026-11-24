import type { TFunction } from 'i18next'
import { memo, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LinesOnSight } from '@/components/LinesOnSight'
import { FavouriteScopeContext } from '@/components/PropertyClipboard'
import { PropertyFilter } from '@/components/propertyFilter'
import { PropertySection } from '@/components/PropertySection'
import { ResetButton } from '@/components/ResetButton'
import type { FieldSchema } from '@/engine/engineSchema'
import { mixedKeys } from '@/features/details/detailsTargets'
import {
  childScope,
  fieldHint,
  fieldLabel,
  fieldWords,
  type FieldWords,
} from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { sameOrder } from '@shared/collections'
import {
  changedCount,
  groupsChanged,
  shownGroups,
  valuesUnder,
  type FamilyValues,
  type GroupSearch,
} from '../ragdollFamilies'

/** `model.setRagdoll`'s input, written on every model edited together; the same at every render. */
export type Write = (input: Record<string, unknown>) => void

/** What a family's section reads and writes: the anchor's ragdoll, the others edited with it. */
export type FamilyHost = {
  ragdoll: FamilyValues
  /** The ragdolls of the models edited with it: where they disagree, « Multiple Values ». */
  peers: readonly FamilyValues[]
  write: Write
}

/** The tuning's place in the engine's schema, and so its words' and its rows' handles. */
const TUNING = 'ragdoll.tuning'
const TUNING_WORDS = fieldWords(TUNING)

/**
 * How a family of groups names them (`FamilyGroups`): a group's title and sentence, and where a
 * group's values find their words. The same object while what it names is: the groups' memo reads
 * it.
 */
export type GroupNaming = {
  title: (t: TFunction, group: string) => string
  description: (t: TFunction, group: string, schema: FieldSchema) => string | undefined
  words: (group: string) => FieldWords
}

/** The tuning's groups, named by the engine's words: a group's values under `<group>Fields`. */
const TUNING_NAMING: GroupNaming = {
  title: (t, group) => fieldLabel(t, group, TUNING_WORDS),
  description: (t, group, schema) => fieldHint(t, group, schema, TUNING_WORDS),
  words: group => fieldWords(childScope(TUNING, group)),
}

/**
 * Whether any of the models edited together holds a value of the family — one the engine no
 * longer lists included, which the game would refuse —: its reset then acts, and takes it away.
 */
const anyHeld = (families: readonly FamilyValues[]) =>
  families.some(one => Object.keys(one).length > 0)

/**
 * What a family's section reads of the models edited together, `name` under the anchor's `holder`
 * and under each of `peers`: the anchor's values, where they disagree, how many of `counted` they
 * set, and whether any holds one.
 */
export const familyState = (
  holder: FamilyValues,
  peers: readonly FamilyValues[],
  name: string,
  counted: Readonly<Record<string, FieldSchema>>,
) => {
  const values = valuesUnder(holder, name)
  const all = [values, ...peers.map(peer => valuesUnder(peer, name))]
  return { values, mixed: mixedKeys(all), changed: changedCount(counted, all), held: anyHeld(all) }
}

/**
 * A family of values the engine takes as a patch on a live ragdoll — `reflexes`, `damping` — as the
 * engine lists them (`RAGDOLL_SCHEMA.<name>`), each at its default until set; a field the engine
 * adds is drawn with no word of the editor's.
 */
export function RagdollFamily({
  name,
  title,
  description,
  fields,
  ragdoll,
  peers,
  write,
}: FamilyHost & {
  name: string
  title: string
  description: string
  fields: Record<string, FieldSchema>
}) {
  return (
    <FamilySection
      name={name}
      write={write}
      title={title}
      description={description}
      scId={`ragdoll.${name}`}
      fields={fields}
      words={fieldWords(`ragdoll.${name}`)}
      {...familyState(ragdoll, peers, name, fields)}
    />
  )
}

/**
 * The tuning (`RAGDOLL_SCHEMA.tuning`): the values fitting each behaviour to the body, a folded
 * section per group of the engine's, each value at its default until set — a character's, or a
 * ragdoll asset's, which `description` says. Folded, nothing below is mounted; a search of the
 * Details draws only what it finds (`shownGroups`), its rows mounted as they near the screen
 * (`LinesOnSight`).
 */
export function RagdollTuningSection({
  groups,
  description,
  ...host
}: FamilyHost & { groups: Record<string, FieldSchema>; description?: string }) {
  const { t } = useTranslation()
  return (
    <GroupsFrame
      name="tuning"
      title={t('ragdoll.actor.tuning')}
      description={description ?? t('ragdoll.actor.tuningDescription')}
      counted={groups}
      {...host}
    >
      {inner => <FamilyGroups groups={groups} naming={TUNING_NAMING} {...inner} />}
    </GroupsFrame>
  )
}

/** What a family of groups hands its groups: the anchor's groups, the others', and the write of a
 *  group's patch under the family — the same function while `write` is, for the groups' memos. */
export type GroupsHost = {
  /** Where its rows' handles start: a group's is `<scId>.<group>`, which its rows' and their
   *  favourites' extend (`PropertyClipboard`). */
  scId: string
  held: FamilyValues
  /** The families of the models edited with it, listed anew at each render above. */
  peers: readonly FamilyValues[]
  write: Write
}

/**
 * A family of groups — the tuning, the parts — under `name` of the ragdoll, its handle
 * `ragdoll.<name>` as a family's (`RagdollFamily`): folded, counting what
 * the models edited together set of `counted` and taking it all back; its groups (`children`)
 * mounted once it is opened.
 */
export function GroupsFrame({
  name,
  title,
  description,
  counted,
  ragdoll,
  peers,
  write,
  children,
}: FamilyHost & {
  name: string
  title: string
  description: string
  counted: Readonly<Record<string, FieldSchema>>
  children: (host: GroupsHost) => ReactNode
}) {
  const scId = `ragdoll.${name}`
  const held = valuesUnder(ragdoll, name)
  const theirs = peers.map(peer => valuesUnder(peer, name))
  const all = [held, ...theirs]
  const writeGroup = useCallback<Write>(input => write({ [name]: input }), [name, write])
  return (
    <FamilyFrame
      title={title}
      description={description}
      scId={scId}
      defaultOpen={false}
      changed={groupsChanged(counted, all)}
      onReset={anyHeld(all) ? () => write({ [name]: null }) : undefined}
    >
      {children({ scId, held, peers: theirs, write: writeGroup })}
    </FamilyFrame>
  )
}

type FamilyGroupsProps = GroupsHost & {
  groups: Record<string, FieldSchema>
  naming: GroupNaming
}

/**
 * Its props as they were, the peers' families one by one: the section above lists them anew at
 * each of its renders — each step of a drag on another of the model's fields —, each the same
 * object while it is not edited.
 */
const sameGroupsProps = (before: FamilyGroupsProps, after: FamilyGroupsProps) =>
  before.groups === after.groups &&
  before.naming === after.naming &&
  before.scId === after.scId &&
  before.held === after.held &&
  before.write === after.write &&
  sameOrder(before.peers, after.peers)

/**
 * The groups a search draws, each with the values it draws. Under a title that answered it
 * (« Réglages fins », « Ragdoll »), no word is left to answer and every value is drawn, as a title
 * keeps its rows: the groups read as with no search, folded (`foldedUnderAnswer`), none of their
 * rows mounted until one is opened. A title starting or stopping to answer mounts them afresh
 * (`PropertyMatch`), so each takes its fold anew.
 */
export const FamilyGroups = memo(function FamilyGroups({
  groups,
  naming,
  scId,
  held,
  peers,
  write,
}: FamilyGroupsProps) {
  const { t } = useTranslation()
  const filter = useContext(PropertyFilter)
  const favourites = useContext(FavouriteScopeContext)
  // The stars, only in their own view: a star on any row works no group out again.
  const marks = filter?.favourites ? favourites : null
  // Worded once per search, not at each edit: some 70 titles and sentences.
  const shown = useMemo(() => {
    const asked: GroupSearch | null = filter && {
      words: filter.words,
      groupLabel: group => naming.title(t, group),
      fieldLabel: (group, field) => fieldLabel(t, field, naming.words(group)),
      ...(filter.favourites && {
        favourite: (group: string, field: string) =>
          marks?.has(`${scId}.${group}.${field}`) === true,
      }),
    }
    return Object.entries(shownGroups(groups, asked)).map(([group, fields]) => ({
      group,
      fields,
      title: naming.title(t, group),
      description: naming.description(t, group, groups[group]),
    }))
  }, [groups, naming, scId, filter, marks, t])
  // Made again only when what they draw or hold changes: a render for a star hands React the same
  // groups, which it leaves as they are.
  return useMemo(
    () =>
      shown.map(({ group, fields, title, description }) => (
        <FamilySection
          key={group}
          name={group}
          write={write}
          title={title}
          description={description}
          scId={`${scId}.${group}`}
          fields={fields}
          words={naming.words(group)}
          // Counted on the group's whole, not on what a search draws of it.
          {...familyState(held, peers, group, groups[group]?.properties ?? fields)}
          defaultOpen={false}
          foldedUnderAnswer
          onSight
        />
      )),
    [shown, groups, naming, scId, held, peers, write],
  )
}, sameGroupsProps)

/**
 * A family's section — `reflexes`, `damping`, a group of the tuning or of the parts —: its values
 * in the shared form, in the frame of every family. `write` takes the patch of what holds it,
 * `{ [name]: … }`.
 */
const FamilySection = memo(function FamilySection({
  name,
  write,
  title,
  description,
  scId,
  fields,
  words,
  values,
  mixed,
  changed,
  held,
  defaultOpen = true,
  foldedUnderAnswer,
  onSight = false,
}: {
  name: string
  write: Write
  title: string
  description?: string
  scId: string
  fields: Record<string, FieldSchema>
  words: FieldWords
  values: FamilyValues
  mixed: ReadonlySet<string>
  /** How many of its values the models edited together set (`changedCount`). */
  changed: number
  /** Whether one of them holds a value of it (`anyHeld`): its reset acts. */
  held: boolean
  defaultOpen?: boolean
  foldedUnderAnswer?: boolean
  /** `fields` are exactly the rows it draws (a group's, `shownGroups`): mounted as they
   *  near the screen, their room kept till then. */
  onSight?: boolean
}) {
  // The form below is memoised: its handlers keep their identity while `write` does.
  const onChange = useCallback(
    (field: string, value: unknown) => write({ [name]: { [field]: value } }),
    [name, write],
  )
  const onReset = useCallback(() => write({ [name]: null }), [name, write])
  const form = (
    <SchemaForm
      fields={fields}
      values={values}
      onChange={onChange}
      scId={scId}
      words={words}
      mixed={mixed}
    />
  )
  return (
    <FamilyFrame
      title={title}
      description={description}
      scId={scId}
      defaultOpen={defaultOpen}
      foldedUnderAnswer={foldedUnderAnswer}
      changed={changed}
      onReset={held ? onReset : undefined}
    >
      {onSight ? <LinesOnSight count={Object.keys(fields).length}>{form}</LinesOnSight> : form}
    </FamilyFrame>
  )
})

/**
 * A family's frame: its section, how many values the models edited together set read on its title
 * folded or not, and the button taking them all back, named by the section for a screen reader —
 * greyed, `onReset` absent, while none of them holds one. A click is its own undo step, as a row's
 * reset.
 */
export function FamilyFrame({
  title,
  description,
  scId,
  defaultOpen,
  foldedUnderAnswer,
  changed,
  onReset,
  children,
}: {
  title: string
  description?: string
  scId: string
  defaultOpen: boolean
  foldedUnderAnswer?: boolean
  changed: number
  onReset?: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={title}
      description={description}
      scId={scId}
      defaultOpen={defaultOpen}
      foldedUnderAnswer={foldedUnderAnswer}
      aside={changed ? t('ragdoll.actor.changed', { count: changed }) : undefined}
      actions={
        <ResetButton
          label={t('ragdoll.actor.resetFamily', { name: title })}
          description={t('ragdoll.actor.resetFamilyHint', { name: title })}
          tooltip={TIP_BOTTOM}
          onReset={onReset}
        />
      }
    >
      {children}
    </PropertySection>
  )
}
