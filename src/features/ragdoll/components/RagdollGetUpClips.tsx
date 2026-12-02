import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MODELS } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { tipOf } from '@/components/fieldDisabled'
import type { FieldSchema } from '@/engine/engineSchema'
import { useModelClipChoices } from '@/features/character/modelClipChoices'
import { KIND_ICON } from '@/features/content/kindStyle'
import { fieldHint, fieldLabel, fieldWords } from '@/features/settings/fieldWords'
import { GET_UP_CLIPS } from '@/model/ragdollAsset'
import type { FamilyValues } from '../ragdollFamilies'
import { FamilyFrame, familyState, type FamilyHost, type Write } from './RagdollFamilySection'

/** Where the clips' words and handles are: the schema's place for them. */
const SCOPE = `ragdoll.${GET_UP_CLIPS}`
const WORDS = fieldWords(SCOPE)
/** No file the field lists itself: every clip is one of its choices. */
const NONE: readonly string[] = []

/**
 * The clips a ragdoll gets up by, a field a side the engine lists (`RAGDOLL_SCHEMA.getUpClips`): a
 * clip the model ships, a motion of the project or one of the library, as Details › Animation
 * offers one; none, it gets up by its own muscles. Folded, nothing below is mounted.
 */
export function RagdollGetUpClips({
  actorId,
  sides,
  ragdoll,
  peers,
  write,
}: FamilyHost & { actorId: string; sides: Record<string, FieldSchema> }) {
  const { t } = useTranslation()
  const { values, mixed, changed, held } = familyState(ragdoll, peers, GET_UP_CLIPS, sides)
  return (
    <FamilyFrame
      title={t('ragdoll.actor.getUpClips')}
      description={t('ragdoll.actor.getUpClipsDescription')}
      scId={SCOPE}
      defaultOpen={false}
      changed={changed}
      onReset={held ? () => write({ [GET_UP_CLIPS]: null }) : undefined}
    >
      <ClipRows actorId={actorId} sides={sides} values={values} mixed={mixed} write={write} />
    </FamilyFrame>
  )
}

/**
 * A clip field a side, each set, mixed across the selection, or taken back alone. Memoised as a
 * family's form is: its props keep their identity while its clips are not edited, so a drag on
 * another of the model's fields leaves its fields as they are.
 */
const ClipRows = memo(function ClipRows({
  actorId,
  sides,
  values,
  mixed,
  write,
}: {
  actorId: string
  sides: Record<string, FieldSchema>
  values: FamilyValues
  mixed: ReadonlySet<string>
  write: Write
}) {
  const { t } = useTranslation()
  // What a model gets up by is what Details › Animation offers it, a clip held kept named.
  const held = useMemo(
    () => Object.values(values).filter((clip): clip is string => typeof clip === 'string'),
    [values],
  )
  const choices = useModelClipChoices(actorId, held)
  const set = (side: string, clip: string | null) => write({ [GET_UP_CLIPS]: { [side]: clip } })
  return (
    <>
      {Object.entries(sides).map(([side, schema]) => {
        const clip = values[side]
        const several = mixed.has(side)
        return (
          <AssetField
            key={side}
            label={fieldLabel(t, side, WORDS)}
            hint={tipOf(fieldHint(t, side, schema, WORDS))}
            value={several || typeof clip !== 'string' ? null : clip}
            unnamedLabel={several ? t('details.multipleValues') : undefined}
            accepts={MODELS}
            files={NONE}
            extras={choices}
            look="icon"
            // A clip, though taken through its model: the glyph a clip held wears (`clipChoiceOf`).
            acceptsIcon={KIND_ICON.animationGraph}
            emptyLabel={t('ragdoll.actor.ownMuscles')}
            onChange={next => set(side, next)}
            resettable
            onReset={clip !== undefined || several ? () => set(side, null) : undefined}
            scId={`${SCOPE}.${side}`}
          />
        )
      })}
    </>
  )
})
