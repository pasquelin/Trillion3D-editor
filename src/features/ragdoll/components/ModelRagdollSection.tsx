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

const WORDS = fieldWords('ragdoll.ragdoll')
const NONE: Record<string, JsonValue> = {}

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
  const fields = schema?.ragdoll.ragdoll
  // « Multiple Values »: the controls on which the models edited together disagree.
  const mixed = mixedKeys([values, ...peers.map(peer => peer.ragdoll ?? NONE)])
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
    </PropertySection>
  )
}
