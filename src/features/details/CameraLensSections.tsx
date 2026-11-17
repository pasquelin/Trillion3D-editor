import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { rowState } from '@/components/fieldDisabled'
import { PropertySection } from '@/components/PropertySection'
import { ColorRow, NumberRow, ToggleRow, Vec3Field } from '@/components/rows'
import { SelectField } from '@/components/SelectField'
import type { FieldSchema } from '@/engine/engineSchema'
import { useModuleOn } from '@/engine/openProjectModules'
import { fieldKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { DEPTH_OF_FIELD, moduleOfLens } from '@/model/kindModules'
import { focusesAtDistance, TRACKING, type ActorOf, type Vec3 } from '@/model/level'
import { FOCUS_PLANE_COLOR } from '@/runtime/focusPlane'
import { focusMethodOf, NO_FOCUS } from '@/runtime/lens'
import { useActorChoices } from './actorChoices'
import {
  mixedKeys,
  useCommonFields,
  useDetailsTargets,
  useDiffer,
  usePatch,
} from './detailsTargets'
import { cineWaits, sensorPresetField, sensorPresetPatch } from './propertyFields'

/** Where a camera's engine fields find their words: its lens's beside its own (`trackWords.ts`). */
const CAMERA_WORDS = fieldWords('objects.camera')

const NO_VALUES: Record<string, unknown> = {}
const NO_FIELDS: Record<string, FieldSchema> = {}

/** The point a tracked focus keeps, where the camera names none: the actor's origin. */
const ORIGIN: Vec3 = [0, 0, 0]

/** The film camera's fields split between the two sections — its focus (`DEPTH_OF_FIELD.focus`)
 *  and the rest of its lens —, the method offering the editor's tracking beside the engine's
 *  methods, and none of its own by default (`NO_FOCUS`); none of its depth of field
 *  (`moduleOfLens`) unless `depthOn`, the project leaving its module on. */
function sectionsOf(schema: Readonly<Record<string, FieldSchema>> | undefined, depthOn: boolean) {
  const lens: Record<string, FieldSchema> = {}
  const focus: Record<string, FieldSchema> = {}
  for (const [name, field] of Object.entries(schema ?? NO_FIELDS))
    if (!depthOn && moduleOfLens(name) !== undefined) continue
    else if (!DEPTH_OF_FIELD.focus.includes(name)) lens[name] = field
    else if (name !== 'focusMethod') focus[name] = field
    else focus[name] = { ...field, enum: [...(field.enum ?? []), TRACKING], default: NO_FOCUS }
  return { lens, focus }
}

/**
 * A film camera's « Objectif » and « Mise au point », as the reference lays its lens, filmback and
 * focus settings: every field of the engine's film camera (`objectDefaults.fields.FilmCamera` of
 * the engine's schema), drawn from its schema — its words, default, bounds and unit — and written
 * in the camera's `cine` under the engine's name; beside them what the engine has not, the
 * editor's: a filmback picked by preset, a focus tracking an actor, and the plane in focus drawn in
 * the editor's view (`focusPlane.ts`). What it hands the world's depth of field — the focus section
 * whole, the aperture and the blades — is the effects module's too (`moduleOfLens`): not shown
 * while the project switches it off, what the camera holds of it kept.
 */
export function CameraLensSections({ actor }: { actor: ActorOf<'camera'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const schema = useEngineSchema()?.objectDefaults?.fields?.FilmCamera
  // The project's word read as one boolean: every write of the project parses its modules anew,
  // which would split the sections and draw both forms again at each.
  const focuses = useModuleOn(moduleOfLens('focusMethod'))
  const { lens, focus } = useMemo(() => sectionsOf(schema, focuses), [schema, focuses])
  const { actors } = useDetailsTargets(actor)
  // Held across renders: `SchemaForm` is memoised, and a new set each time would redraw it whole.
  const mixed = useMemo(
    () =>
      mixedKeys(actors.map(one => (one.kind === 'camera' ? (one.cine ?? NO_VALUES) : NO_VALUES))),
    [actors],
  )
  const values = actor.cine ?? NO_VALUES
  const method = focusMethodOf(actor)
  // Held while the method stays: `SchemaForm` is memoised.
  const blocked = useMemo(
    () =>
      Object.fromEntries(Object.entries(cineWaits(method)).map(([name, said]) => [name, t(said)])),
    [method, t],
  )
  // The writer keeps its identity for the memoised form, the patch read when called.
  const latest = useLatest(patch)
  const write = useCallback(
    (name: string, value: unknown) => latest.current({ cine: { [name]: value } }),
    [latest],
  )
  const film = useCommonFields(actor, one => [sensorPresetField(one, lens)])
  // Several cameras edited together that track different actors: « Multiple Values ».
  const differ = useDiffer(actor)
  const mixedTarget = differ(one => one.focusActor)
  // Any actor of the scene but the camera itself.
  const choices = useActorChoices(one => one.id !== actor.id)
  const tracking = method === TRACKING ? undefined : t('details.needs.say.focusTracking')
  // The plane stands at a distance in focus: by hand or tracked.
  const focusing = focusesAtDistance(method) ? undefined : t('details.needs.say.focusPlaneMethod')
  if (!schema) return null
  return (
    <>
      <DescriptorSection
        title={t('details.cameraLens')}
        scId="camera.lens"
        fields={film}
        onChange={(_, value) => {
          const sizes = sensorPresetPatch(value)
          if (sizes) patch({ cine: sizes })
        }}
      >
        <SchemaForm
          fields={lens}
          values={values}
          scId="camera.lens"
          words={CAMERA_WORDS}
          mixed={mixed}
          blocked={blocked}
          actionFor={fieldKeys.camera}
          onChange={write}
        />
      </DescriptorSection>
      {focuses && (
        <PropertySection title={t('details.cameraFocus')} scId="camera.focus">
          <SchemaForm
            fields={focus}
            values={values}
            scId="camera.focus"
            words={CAMERA_WORDS}
            mixed={mixed}
            blocked={blocked}
            actionFor={fieldKeys.camera}
            onChange={write}
          />
          <SelectField<string>
            label={t('inspector.fields.focusActor')}
            value={mixedTarget ? null : (actor.focusActor ?? null)}
            unnamedLabel={t(mixedTarget ? 'details.multipleValues' : 'details.focusActorNone')}
            options={choices}
            {...rowState(t('inspector.fieldHints.focusActor'), tracking)}
            scId="camera.focus.focusActor"
            onChange={focusActor => patch({ focusActor })}
          />
          <Vec3Field
            label={t('inspector.fields.focusOffset')}
            hint={t('inspector.fieldHints.focusOffset')}
            blocked={tracking}
            scId="camera.focus.focusOffset"
            value={actor.focusOffset ?? ORIGIN}
            defaults={ORIGIN}
            onChange={focusOffset => patch({ focusOffset })}
          />
          <NumberRow
            label={t('inspector.fields.focusSmoothing')}
            hint={t('inspector.fieldHints.focusSmoothing')}
            blocked={tracking}
            scId="camera.focus.focusSmoothing"
            value={actor.focusSmoothing ?? 0}
            mixed={differ(one => one.focusSmoothing)}
            min={0}
            step={0.5}
            fallback={0}
            onChange={focusSmoothing => patch({ focusSmoothing })}
          />
          <ToggleRow
            label={t('inspector.fields.focusPlane')}
            hint={t('inspector.fieldHints.focusPlane')}
            blocked={focusing}
            scId="camera.focus.focusPlane"
            value={actor.focusPlane === true}
            onChange={focusPlane => patch({ focusPlane })}
          />
          <ColorRow
            label={t('inspector.fields.focusPlaneColor')}
            hint={t('inspector.fieldHints.focusPlaneColor')}
            blocked={focusing ?? (actor.focusPlane ? undefined : t('details.needs.say.focusPlane'))}
            scId="camera.focus.focusPlaneColor"
            value={actor.focusPlaneColor ?? FOCUS_PLANE_COLOR}
            onChange={focusPlaneColor => patch({ focusPlaneColor })}
          />
        </PropertySection>
      )}
    </>
  )
}
