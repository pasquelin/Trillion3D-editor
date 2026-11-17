import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import type { CameraPostField, FieldSchema } from '@/engine/engineSchema'
import { mixedKeys, useDetailsTargets, useKindPeers } from '@/features/details/detailsTargets'
import { fieldKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import { POST_DISPLAY, postWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { ActorOf, JsonValue } from '@/model/level'

const NONE: Record<string, JsonValue> = {}

/** The key of the weight's row: the camera's own field, keyed as its lens's are. */
const weightKey = fieldKeys.camera('postProcessBlendWeight')

/** The camera's fields by family, in the engine's order: a family a section. */
function byFamily(
  fields: Record<string, CameraPostField>,
): [string, Record<string, FieldSchema>][] {
  const families = new Map<string, Record<string, FieldSchema>>()
  for (const [name, field] of Object.entries(fields))
    families.set(field.family, { ...families.get(field.family), [name]: field.property })
  return [...families]
}

/**
 * A camera's « Post-process » category in the Details panel, as a camera's Post Process Settings:
 * how much of its own look the view takes over the world's, then the world's settings it may set,
 * a section a family — the engine's own fields (`CAMERA_POST_PROCESS_SCHEMA`), worded as the world's.
 * Every change is `camera.setPostProcess`; a reset gives the field back to the world. While a
 * sequence's tab is in front each row has its key, the look's fields and the weight keyed as the
 * lens's are (`fieldKeys`).
 */
export function CameraPostSection({ actor }: { actor: ActorOf<'camera'> }) {
  const { t } = useTranslation()
  const { ids } = useDetailsTargets(actor)
  const peers = useKindPeers(actor)
  const schema = useEngineSchema()
  const families = useMemo(() => (schema ? byFamily(schema.cameraPostProcess) : []), [schema])
  const values = actor.postProcess ?? NONE
  // « Multiple Values »: the fields on which the cameras edited together disagree.
  const mixed = mixedKeys([values, ...peers.map(peer => peer.postProcess ?? NONE)])
  const weight = actor.postProcessWeight ?? 1
  const set = (input: Record<string, unknown>) =>
    act('camera.setPostProcess', ids.length > 1 ? { ids, ...input } : { id: actor.id, ...input })
  return (
    <PropertySection
      title={t('inspector.cameraPost.title')}
      description={t('inspector.cameraPost.description')}
      scId="cameraPost"
      defaultOpen={false}
    >
      <SliderField
        {...EDIT_GESTURE}
        label={t('inspector.cameraPost.weight')}
        value={weight}
        min={0}
        max={1}
        step={0.01}
        mixed={peers.some(peer => (peer.postProcessWeight ?? 1) !== weight)}
        hint={HINT_LEFT(t('inspector.cameraPost.weightHint'))}
        scId="cameraPost.weight"
        actions={weightKey}
        onReset={weight === 1 ? undefined : () => set({ weight: null })}
        onChange={next => set({ weight: next })}
      />
      {families.map(([family, fields]) => (
        <PropertySection
          key={family}
          title={
            family === POST_DISPLAY
              ? t('inspector.cameraPost.display')
              : t(`settings.families.${family}`)
          }
          scId={`cameraPost.${family}`}
          defaultOpen={false}
        >
          <SchemaForm
            fields={fields}
            values={values}
            onChange={(field, value) => set({ values: { [field]: value } })}
            scId={`cameraPost.${family}`}
            words={postWords(family)}
            mixed={mixed}
            actionFor={fieldKeys.post}
          />
        </PropertySection>
      ))}
    </PropertySection>
  )
}
