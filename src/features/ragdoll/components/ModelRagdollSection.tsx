import { useTranslation } from 'react-i18next'
import { tipOf } from '@/components/fieldDisabled'
import { PropertySection } from '@/components/PropertySection'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { useViewportClips } from '@/features/animation/viewportClips'
import { mixedKeys, useDetailsTargets, useKindPeers } from '@/features/details/detailsTargets'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { ActorOf, JsonValue } from '@/model/level'
import { isPlainRecord } from '@shared/guards'

const WORDS = fieldWords('ragdoll.ragdoll')
const REFLEX_WORDS = fieldWords('ragdoll.reflexes')
const NONE: Record<string, JsonValue> = {}

/** The reflexes an actor's ragdoll sets, an object of numbers. */
const reflexesOf = (ragdoll: Record<string, JsonValue> | undefined) => {
  const held = ragdoll?.reflexes
  return isPlainRecord(held) ? held : NONE
}

/**
 * A skinned model's « Ragdoll » category in the Details panel, as a skeletal mesh's Simulate
 * Physics and its physical animation: whether its skeleton is simulated in play, how it moves
 * when the game starts, its muscles and its hold — the engine's own fields
 * (`RAGDOLL_SCHEMA.ragdoll`). Every change is `model.setRagdoll`.
 */
export function ModelRagdollSection({ actor }: { actor: ActorOf<'model'> }) {
  const { t } = useTranslation()
  const { ids } = useDetailsTargets(actor)
  const peers = useKindPeers(actor)
  const schema = useEngineSchema()
  // A model with no skeleton has no ragdoll: nothing to say about it.
  const rigged = useViewportClips(state => ids.some(id => state.rigged[id] !== false))
  const values = actor.ragdoll ?? NONE
  const reflexes = reflexesOf(actor.ragdoll)
  const fields = schema?.ragdoll.ragdoll
  const reflexFields = schema?.ragdoll.reflexes
  // « Multiple Values »: the controls on which the models edited together disagree.
  const mixed = mixedKeys([values, ...peers.map(peer => peer.ragdoll ?? NONE)])
  const mixedReflexes = mixedKeys([reflexes, ...peers.map(peer => reflexesOf(peer.ragdoll))])
  if (!rigged) return null
  const on = Boolean(actor.ragdoll)
  const set = (input: Record<string, unknown>) =>
    act('model.setRagdoll', ids.length > 1 ? { ids, ...input } : { id: actor.id, ...input })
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
      {on && fields ? (
        <SchemaForm
          fields={fields}
          values={values}
          onChange={(field, value) => set({ values: { [field]: value } })}
          scId="ragdoll"
          words={WORDS}
          mixed={mixed}
        />
      ) : null}
      {on && reflexFields ? (
        <PropertySection
          title={t('ragdoll.actor.reflexes')}
          description={t('ragdoll.actor.reflexesDescription')}
          scId="ragdoll.reflexes"
        >
          <SchemaForm
            fields={reflexFields}
            values={reflexes}
            onChange={(field, value) => set({ reflexes: { [field]: value } })}
            scId="ragdoll.reflexes"
            words={REFLEX_WORDS}
            mixed={mixedReflexes}
          />
        </PropertySection>
      ) : null}
    </PropertySection>
  )
}
