import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { AssetField } from '@/components/AssetField/AssetField'
import { Button } from '@/components/Button'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { AssetListing } from '@/hooks/useProjectAssets'
import { uniqueName } from '@/model/factory'
import { isMotionPath } from '@/runtime/animation/motionPath'
import {
  BUILT_IN_PARAMETERS,
  type AnimationBlend1D,
  type AnimationBlendSample,
  type AnimationParameter,
  type AnimationState,
} from '@shared/domain/animationGraph'
import { withItemAt } from '@shared/collections'
import type { AssetType } from '@shared/domain/asset'
import { CLIP_SOURCES, type ClipSource } from '@shared/domain/sceneModel'
import { NotifyRows } from './NotifyRows'

type Props = {
  numbers: readonly AnimationParameter[]
  state: AnimationState
  onChange: (state: AnimationState) => void
}

/** The parameters a blend may follow: the built-in numbers, then the graph's own. */
function numberParameters(numbers: readonly AnimationParameter[]): string[] {
  const builtIn = Object.entries(BUILT_IN_PARAMETERS).flatMap(([id, kind]) =>
    kind === 'number' ? [id] : [],
  )
  return [...builtIn, ...numbers.map(parameter => parameter.id)]
}

/** A walk at 1.4 m/s and a run at 4: the blend a new one starts from, on the state's own clip. */
const FIRST_SAMPLES = [0, 4]

/**
 * The blend made 2D on `paramY`, or 1D again: a 2D blend lays three clips at least, the third
 * ahead of the others; a 1D one lays them in rising order, a value apart at least.
 */
function withSecond(
  blend: AnimationBlend1D,
  paramY: string,
  fallback: ClipSource,
): AnimationBlend1D {
  if (paramY) {
    const placed = blend.samples.map(sample => ({ ...sample, atY: sample.atY ?? 0 }))
    const top = Math.max(...placed.map(sample => sample.atY)) + 1
    const third =
      placed.length < 3 ? [{ at: 0, atY: top, source: placed[0]?.source ?? fallback }] : []
    return { ...blend, paramY, samples: [...placed, ...third] }
  }
  const { paramY: _paramY, ...flat } = blend
  const sorted = [...blend.samples].sort((a, b) => a.at - b.at)
  let floor = Number.NEGATIVE_INFINITY
  const samples = sorted.map(({ atY: _atY, ...sample }) => {
    floor = Math.max(sample.at, floor + 0.1)
    return { ...sample, at: floor }
  })
  return { ...flat, samples }
}

/** A motion file of the project: a glTF the animator reads its clips from. */
const MOTIONS: AssetListing = { key: 'motions', keep: isMotionPath }
const MOTION_KINDS: readonly AssetType[] = ['model']

/**
 * A sample's clip of `kind` named `name`. A motion file is named by its project path, which is
 * its `assetId` too: the text typed is the path the clip is read from.
 */
const clipSource = (kind: ClipSource['kind'], name: string): ClipSource =>
  kind === 'asset' ? { kind, assetId: name, name } : { kind, name }

/**
 * What the editor adds to a state of AI Desktop Studio's form: a Blend Space 1D — clips
 * laid along a number parameter, mixed by where it stands — or 2D on a second parameter, and the
 * state's markers, ADS's
 * `events`, which go on the game's bus when the clip passes them.
 */
export function AnimationGraphStateMore({ numbers, state, onChange }: Props) {
  const { t } = useTranslation()
  const blend = state.blend
  const params = numberParameters(numbers)
  const events = state.events ?? []
  const ids = events.map(one => one.id)
  const setSamples = (samples: readonly AnimationBlendSample[]) =>
    blend && onChange({ ...state, blend: { ...blend, samples } })
  return (
    <PropertySection
      title={t('character.graph.title', { state: state.id })}
      description={t('character.graph.description')}
      scId={`animationGraph.state.${state.id}.more`}
      defaultOpen={Boolean(blend || events.length)}
      plate
    >
      <ToggleField
        label={t('character.graph.blend')}
        hint={HINT_LEFT(t('character.graph.blendHint'))}
        value={Boolean(blend)}
        onChange={on =>
          onChange(
            on
              ? {
                  ...state,
                  blend: {
                    param: params[0] ?? 'speed',
                    samples: FIRST_SAMPLES.map(at => ({ at, source: state.source })),
                  },
                }
              : { ...state, blend: undefined },
          )
        }
        scId={`animationGraph.state.${state.id}.blend`}
      />
      {blend && (
        <>
          <SelectField<string>
            label={t('character.graph.param')}
            hint={HINT_LEFT(t('character.graph.paramHint'))}
            value={blend.param}
            options={params.map(id => ({ value: id, label: id }))}
            onChange={param => onChange({ ...state, blend: { ...blend, param } })}
            scId={`animationGraph.state.${state.id}.blendParam`}
          />
          <SelectField<string>
            label={t('character.graph.paramY')}
            hint={HINT_LEFT(t('character.graph.paramYHint'))}
            value={blend.paramY ?? ''}
            options={[
              { value: '', label: t('character.graph.noParamY') },
              ...params.map(id => ({ value: id, label: id })),
            ]}
            onChange={paramY =>
              onChange({ ...state, blend: withSecond(blend, paramY, state.source) })
            }
            scId={`animationGraph.state.${state.id}.blendParamY`}
          />
          {blend.samples.map((sample, at) => {
            const patch = (change: Partial<AnimationBlendSample>) =>
              setSamples(withItemAt(blend.samples, at, { ...sample, ...change }))
            return (
              <div key={at} className="contents">
                <NumberField
                  {...EDIT_GESTURE}
                  label={t('character.graph.sampleAt')}
                  hint={HINT_LEFT(t('character.graph.sampleAtHint'))}
                  value={sample.at}
                  step={0.1}
                  onChange={value => patch({ at: value })}
                  scId={`animationGraph.state.${state.id}.samples.${at}.at`}
                  actions={
                    blend.samples.length > (blend.paramY ? 3 : 2) && (
                      <ToolButton
                        icon={mdiClose}
                        label={t('character.graph.removeSample')}
                        tooltip={TIP_LEFT}
                        variant="header"
                        onClick={() => setSamples(withItemAt(blend.samples, at, null))}
                      />
                    )
                  }
                />
                {blend.paramY && (
                  <NumberField
                    {...EDIT_GESTURE}
                    label={t('character.graph.sampleAtY')}
                    hint={HINT_LEFT(t('character.graph.sampleAtYHint'))}
                    value={sample.atY ?? 0}
                    step={0.1}
                    onChange={value => patch({ atY: value })}
                    scId={`animationGraph.state.${state.id}.samples.${at}.atY`}
                  />
                )}
                <SelectField<ClipSource['kind']>
                  label={t('inspector.source')}
                  hint={HINT_LEFT(t('game.animationGraph.clipKindHelp'))}
                  value={sample.source.kind}
                  options={CLIP_SOURCES.map(kind => ({
                    value: kind,
                    label: t(`game.animationGraph.clipKinds.${kind}`),
                  }))}
                  onChange={kind => patch({ source: clipSource(kind, sample.source.name) })}
                  scId={`animationGraph.state.${state.id}.samples.${at}.kind`}
                />
                {sample.source.kind === 'asset' ? (
                  <AssetField
                    label={t('inspector.clip')}
                    hint={HINT_LEFT(t('character.graph.sampleClipHint'))}
                    value={sample.source.assetId || null}
                    accepts={MOTION_KINDS}
                    only={MOTIONS}
                    onChange={path => patch({ source: clipSource('asset', path ?? '') })}
                    scId={`animationGraph.state.${state.id}.samples.${at}.clip`}
                  />
                ) : (
                  <TextField
                    {...EDIT_GESTURE}
                    label={t('inspector.clip')}
                    hint={HINT_LEFT(t('character.graph.sampleClipHint'))}
                    value={sample.source.name}
                    onChange={name =>
                      patch({
                        source: { ...sample.source, ...clipSource(sample.source.kind, name) },
                      })
                    }
                    scId={`animationGraph.state.${state.id}.samples.${at}.clip`}
                  />
                )}
              </div>
            )
          })}
          <div className="flex justify-end">
            <Button
              onClick={() => {
                const last = blend.samples[blend.samples.length - 1]
                setSamples([
                  ...blend.samples,
                  {
                    at: (last?.at ?? 0) + 1,
                    ...(blend.paramY ? { atY: last?.atY ?? 0 } : {}),
                    source: last?.source ?? state.source,
                  },
                ])
              }}
            >
              {t('character.graph.addSample')}
            </Button>
          </div>
        </>
      )}
      <NotifyRows
        notifies={events}
        keyOf={marker => marker.id}
        scope={`animationGraph.state.${state.id}.events`}
        at={{
          label: t('character.graph.markerAt'),
          hint: t('character.graph.markerAtHint'),
          max: 1,
        }}
        added={() => ({
          // `m1`, `m2`… past the ids taken: a marker's id is unique in its state.
          id: uniqueName('m', ids, { separator: '', from: ids.length + 1, bare: false }),
          at: 0.5,
          name: t('character.actor.notifyDefault'),
        })}
        onChange={next => onChange({ ...state, events: next })}
      />
    </PropertySection>
  )
}
