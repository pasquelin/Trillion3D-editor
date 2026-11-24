import { useMemo, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { QuietNote } from '@/components/QuietNote'
import type { FieldSchema } from '@/engine/engineSchema'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'
import { useViewportClips } from '@/features/animation/viewportClips'
import { partName, type BodyPart } from '@/features/physics/partName'
import { useRagdollAssetFile } from '@/features/physics/useRagdollAssetFile'
import { fieldWords } from '@/features/settings/fieldWords'
import type { ActorOf } from '@/model/level'
import { keyedParts, PARTS } from '@/model/ragdollAsset'
import { withoutKey } from '@shared/collections'
import { compiledParts, JOINT_POSE, jointlessKeys, orphanKeys } from '../ragdollBody'
import { valuesUnder } from '../ragdollFamilies'
import {
  FamilyGroups,
  GroupsFrame,
  type FamilyHost,
  type GroupNaming,
  type GroupsHost,
} from './RagdollFamilySection'

/** A part's controls find their words where the engine's schema lists them. */
const PART_WORDS = fieldWords('ragdoll.partControl')
const NO_PARTS: readonly BodyPart[] = []

/**
 * A ragdoll's parts, each a folded section of its own controls (`RAGDOLL_SCHEMA.partControl`: its
 * muscle, how much of its body is drawn, its own pose, its collision), named by its role, its side
 * and its bone as the ragdoll asset editor names it; each value at the engine's default until set,
 * on that part alone. Folded, nothing below is mounted, the parts not even read; a search draws
 * only what it finds, its rows mounted as they near the screen, as the tuning's.
 */
export function RagdollPartsSection({
  actor,
  fields,
  ...host
}: FamilyHost & { actor: ActorOf<'model'>; fields: Record<string, FieldSchema> }) {
  const { t } = useTranslation()
  // A part's controls as a group of the family: the same section for every part; the root's
  // without a pose, which no joint holds for it.
  const groups = useMemo(
    (): Groups => ({
      part: { type: 'object', properties: fields },
      root: { type: 'object', properties: withoutKey(fields, JOINT_POSE) },
    }),
    [fields],
  )
  // Counted before the parts are read: each part a model edited together holds a value of.
  const keys = new Set(
    [host.ragdoll, ...host.peers].flatMap(one => Object.keys(valuesUnder(one, PARTS))),
  )
  const counted = Object.fromEntries(
    [...keys].map((key): [string, FieldSchema] => [key, groups.part]),
  )
  return (
    <GroupsFrame
      name={PARTS}
      title={t('ragdoll.actor.parts')}
      description={t('ragdoll.actor.partsDescription')}
      counted={counted}
      {...host}
    >
      {inner =>
        actor.ragdollAsset ? (
          <AssetParts path={actor.ragdollAsset} groups={groups} {...inner} />
        ) : (
          <CompiledParts id={actor.id} groups={groups} {...inner} />
        )
      }
    </GroupsFrame>
  )
}

/** A part's section, and the root part's. */
type Groups = { part: FieldSchema; root: FieldSchema }

type PartsProps = GroupsHost & { groups: Groups }

/**
 * The parts of the ragdoll asset the actor names, as its tab holds it, unsaved edits included;
 * one that cannot be read says why, as its tab does.
 */
function AssetParts({ path, ...rest }: PartsProps & { path: string }) {
  const { t } = useTranslation()
  const file = useRagdollAssetFile(path)
  if (!file.value) return <QuietNote>{file.error ?? t('physics.document.loading')}</QuietNote>
  return <BodyParts parts={file.value.parts} empty={t('physics.details.empty')} {...rest} />
}

/**
 * Hears what may change the parts the view in front holds: another view in front, a model built
 * anew in its actor's place, a model its view's animation bound (`publishClips`).
 */
function hearModels(told: () => void): () => void {
  let landed = currentViewport()?.onLanded(told)
  const offView = watchViewport(() => {
    landed?.()
    landed = currentViewport()?.onLanded(told)
    told()
  })
  const offClips = useViewportClips.subscribe(told)
  return () => {
    offView()
    landed?.()
    offClips()
  }
}

/** The parts of the ragdoll the compile fitted to the actor's model, as the view in front loaded
 *  it; none until it has, nor for a model compiled before the engine fitted ragdolls. */
function CompiledParts({ id, ...rest }: PartsProps & { id: string }) {
  const { t } = useTranslation()
  const parts = useSyncExternalStore(hearModels, () => compiledParts(id) ?? NO_PARTS)
  return <BodyParts parts={parts} empty={t('ragdoll.actor.partsWaiting')} {...rest} />
}

/**
 * The parts named as the ragdoll asset editor names them, a key held that no part bears by itself
 * and its bone gone; their values in the engine's words.
 */
function partNaming(parts: readonly BodyPart[]): GroupNaming {
  const byKey = new Map(keyedParts(parts))
  return {
    title: (t, key) => {
      const part = byKey.get(key)
      return part ? partName(t, part) : t('ragdoll.actor.partGone', { key })
    },
    description: (t, key) => (byKey.has(key) ? undefined : t('ragdoll.actor.partGoneDescription')),
    words: () => PART_WORDS,
  }
}

/**
 * The sections the parts draw: each part's under its key (`keyedParts`), those of `poseless` — the
 * parts no joint holds, while no model holds a pose of them — without a pose; then each key of
 * `gone` — held, and naming no part —, every control drawn, to be taken back.
 */
function bodyGroups(
  parts: readonly BodyPart[],
  poseless: readonly string[],
  gone: readonly string[],
  groups: Groups,
) {
  const drawn: Record<string, FieldSchema> = {}
  for (const [key] of keyedParts(parts))
    drawn[key] = poseless.includes(key) ? groups.root : groups.part
  for (const key of gone) drawn[key] = groups.part
  return drawn
}

/** Keys kept as one text (`gone`, `poseless`), as a list again. */
const keysIn = (text: string): string[] => (text ? text.split('\n') : [])

/**
 * Each part a section of its controls, then each key the models edited together hold that names no
 * part of it — a bone renamed or gone since —, taken back one by one; no part, `empty` says why.
 */
function BodyParts({
  parts,
  empty,
  groups,
  ...host
}: PartsProps & { parts: readonly BodyPart[]; empty: string }) {
  const families = [host.held, ...host.peers]
  const held = families.flatMap(one => Object.keys(one))
  // The keys held of no part, as one text: the same while they are, whatever lists them anew.
  const gone = orphanKeys(held, parts).join('\n')
  const jointless = useMemo(() => jointlessKeys(parts), [parts])
  // The parts no joint holds, the root, drawn without a pose — as one text, as `gone` —: but one a
  // model holds a pose of, written before its body was known (`model.setRagdoll` lets it by then),
  // is drawn with it, to be taken back alone.
  const poseless = jointless
    .filter(key => families.every(one => valuesUnder(one, key)[JOINT_POSE] === undefined))
    .join('\n')
  const drawn = useMemo(
    () => bodyGroups(parts, keysIn(poseless), keysIn(gone), groups),
    [parts, poseless, gone, groups],
  )
  const naming = useMemo(() => partNaming(parts), [parts])
  if (!parts.length) return <QuietNote>{empty}</QuietNote>
  return <FamilyGroups groups={drawn} naming={naming} {...host} />
}
