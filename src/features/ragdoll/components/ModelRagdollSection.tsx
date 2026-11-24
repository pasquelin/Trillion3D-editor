import { mdiPlus } from '@mdi/js'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { tipOf } from '@/components/fieldDisabled'
import { PropertySection } from '@/components/PropertySection'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { useViewportClips } from '@/features/animation/viewportClips'
import { mixedKeys, useDetailsTargets, useKindPeers } from '@/features/details/detailsTargets'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import type { ActorOf } from '@/model/level'
import { fieldsWhere } from '@shared/collections'
import { NO_VALUES } from '../ragdollFamilies'
import { RagdollFamily, RagdollTuningSection } from './RagdollFamilySection'
import { RagdollGetUpClips } from './RagdollGetUpClips'
import { RagdollPartsSection } from './RagdollPartsSection'

const WORDS = fieldWords('ragdoll.ragdoll')

/**
 * A skinned model's « Ragdoll » category in the Details panel: whether its skeleton is simulated
 * in play, how it moves when the game starts, its muscles and its hold — the engine's own fields
 * (`RAGDOLL_SCHEMA.ragdoll`) —, then the families the engine takes on a live ragdoll: its
 * reflexes, its damping, each of its parts' own controls (`partControl`), the clips it gets up by
 * (`getUpClips`) and its tuning (`RAGDOLL_SCHEMA.reflexes`, `damping`, `tuning`). Every change is
 * `model.setRagdoll`.
 */
export function ModelRagdollSection({ actor }: { actor: ActorOf<'model'> }) {
  const { t } = useTranslation()
  const { ids } = useDetailsTargets(actor)
  const peers = useKindPeers(actor)
  const schema = useEngineSchema()
  // A model with no skeleton has no ragdoll: nothing to say about it.
  const rigged = useViewportClips(state => ids.some(id => state.rigged[id] !== false))
  const values = actor.ragdoll ?? NO_VALUES
  const theirs = peers.map(peer => peer.ragdoll ?? NO_VALUES)
  const families = schema?.ragdoll
  const controls = families?.ragdoll
  // « Multiple Values »: the controls on which the models edited together disagree, read on the
  // controls alone — each family below reads its own —: a family they disagree on would hand the
  // memoised form a new set at each render.
  const mixed = mixedKeys(
    controls
      ? [values, ...theirs].map(one => fieldsWhere(one, field => Object.hasOwn(controls, field)))
      : [],
  )
  const latest = useLatest((input: Record<string, unknown>) =>
    act('model.setRagdoll', ids.length > 1 ? { ids, ...input } : { id: actor.id, ...input }),
  )
  // The same function at every render: the families' memoised forms below are handed it.
  const set = useCallback((input: Record<string, unknown>) => latest.current(input), [latest])
  const onControl = useCallback(
    (field: string, value: unknown) => set({ values: { [field]: value } }),
    [set],
  )
  if (!rigged) return null
  const on = Boolean(actor.ragdoll)
  const host = { ragdoll: values, peers: theirs, write: set }
  // A part is named by its bone: parts are set together only on one body, the same model made of
  // the same asset.
  const oneBody = peers.every(
    peer => peer.source === actor.source && peer.ragdollAsset === actor.ragdollAsset,
  )
  return (
    <PropertySection
      title={t('ragdoll.actor.title')}
      description={t('ragdoll.actor.description')}
      scId="ragdoll"
    >
      <ToggleField
        label={t('ragdoll.actor.on')}
        hint={tipOf(t('ragdoll.actor.onHint'))}
        value={on}
        mixed={peers.some(peer => Boolean(peer.ragdoll) !== on)}
        onChange={next => set({ on: next })}
        scId="ragdoll.on"
      />
      {on ? <RagdollAssetRow actor={actor} set={set} /> : null}
      {on && controls ? (
        <SchemaForm
          fields={controls}
          values={values}
          onChange={onControl}
          scId="ragdoll"
          words={WORDS}
          mixed={mixed}
        />
      ) : null}
      {on && families?.reflexes ? (
        <RagdollFamily
          name="reflexes"
          title={t('ragdoll.actor.reflexes')}
          description={t('ragdoll.actor.reflexesDescription')}
          fields={families.reflexes}
          {...host}
        />
      ) : null}
      {on && families?.damping ? (
        <RagdollFamily
          name="damping"
          title={t('ragdoll.actor.damping')}
          description={t('ragdoll.actor.dampingDescription')}
          fields={families.damping}
          {...host}
        />
      ) : null}
      {on && oneBody && families?.partControl ? (
        <RagdollPartsSection actor={actor} fields={families.partControl} {...host} />
      ) : null}
      {on && families?.getUpClips ? (
        <RagdollGetUpClips actorId={actor.id} sides={families.getUpClips} {...host} />
      ) : null}
      {on && families?.tuning ? <RagdollTuningSection groups={families.tuning} {...host} /> : null}
    </PropertySection>
  )
}

const RAGDOLL_ASSETS: readonly AssetType[] = ['ragdollAsset']

/**
 * The ragdoll asset the ragdoll is made of: the one its compile fitted (none named), or a file of
 * the project — opened in its tab, or made from the model here, at the foot of the field's list.
 */
function RagdollAssetRow({
  actor,
  set,
}: {
  actor: ActorOf<'model'>
  set: (input: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  const model = actor.source
  return (
    <AssetField
      label={t('ragdoll.actor.asset')}
      value={actor.ragdollAsset ?? null}
      accepts={RAGDOLL_ASSETS}
      emptyLabel={t('ragdoll.actor.compiled')}
      onChange={path => set({ asset: path })}
      hint={HINT_LEFT(t('ragdoll.actor.assetHint'))}
      scId="ragdoll.asset"
      create={
        model
          ? [
              {
                label: t('ragdoll.actor.create'),
                hint: t('ragdoll.actor.createHint'),
                icon: mdiPlus,
                run: () => act('ragdollAsset.create', { model, actor: actor.id }, 'ui'),
              },
            ]
          : undefined
      }
    />
  )
}
