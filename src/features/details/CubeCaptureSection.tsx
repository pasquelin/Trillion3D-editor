import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertyRow } from '@/components/PropertyRow'
import { act } from '@/core/actions/registry'
import { useSettingInForce } from '@/features/settings/gates/useSettingInForce'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  CUBE_CAPTURE_DEFAULTS,
  CUBE_CAPTURE_RANGES,
  type CubeCaptureField,
} from '@/model/cubeCapture'
import { CubeCaptureShape, type ActorOf } from '@/model/level'
import type { FieldValue, PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { sharedFields, useKindPeers, usePatch, useSpawned } from './detailsTargets'

type Capture = ActorOf<'cubeCapture'>

const numberSpec = (name: keyof typeof CUBE_CAPTURE_RANGES, step: number) =>
  ({ control: 'number', min: 0, ...CUBE_CAPTURE_RANGES[name], step }) satisfies PropertySpec

const SPECS: Record<CubeCaptureField, PropertySpec> = {
  shape: {
    control: 'choice',
    options: CubeCaptureShape.options,
    labelPrefix: 'details.cubeCapture.shapes.',
  },
  influenceRadius: numberSpec('influenceRadius', 0.5),
  boxTransitionDistance: numberSpec('boxTransitionDistance', 0.1),
  brightness: numberSpec('brightness', 0.05),
  captureOffset: { control: 'vector3', step: 0.1 },
}

// In the order they are read: `SPECS`' own keys.
const FIELDS = Object.keys(SPECS) as CubeCaptureField[]

/** What a capture of no brightness waits on, by its key: it lights nothing. */
const waitsOnLight = (actor: Capture): string | undefined =>
  (actor.brightness ?? CUBE_CAPTURE_DEFAULTS.brightness) === 0
    ? 'details.cubeCapture.needs.brightness'
    : undefined

/** What a field waits on, by its key: the radius is a sphere's alone, the transition a box's, and a
 *  capture of no brightness lights nothing, so only the brightness changes the picture. */
function waitsOn(name: CubeCaptureField, actor: Capture): string | undefined {
  const dark = name === 'brightness' ? undefined : waitsOnLight(actor)
  if (dark) return dark
  if (name === 'influenceRadius' && actor.shape !== 'sphere')
    return 'details.cubeCapture.needs.sphere'
  if (name === 'boxTransitionDistance' && actor.shape !== 'box')
    return 'details.cubeCapture.needs.box'
  return undefined
}

/** A field's value as a row holds it: the engine's own offset is read-only. */
const valueOf = (value: string | number | readonly [number, number, number]): FieldValue =>
  typeof value === 'object' ? [...value] : value

/** A Cube Capture's settings as descriptors; `off`, what the whole capture waits on. */
export function cubeCaptureFields(actor: Capture, off?: string): PropertyField[] {
  return FIELDS.map(name => {
    const fallback = CUBE_CAPTURE_DEFAULTS[name]
    const blocked = off ?? waitsOn(name, actor)
    return {
      name,
      value: valueOf(actor[name] ?? fallback),
      spec: SPECS[name],
      fallback: valueOf(fallback),
      ...(blocked ? { blocked } : {}),
    }
  })
}

/** The Cube Capture in the Details panel: what it reaches over, and the button that captures it. */
export function CubeCaptureSection({ actor }: { actor: Capture }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const inForce = useSettingInForce()
  const off = inForce?.('cubeCaptures') === false ? 'details.cubeCapture.needs.captures' : undefined
  const peers = useKindPeers(actor)
  const ids = [actor, ...peers].map(one => one.id)
  const fields = sharedFields(actor, peers, one => cubeCaptureFields(one, off))
  const spawned = useSpawned(actor)
  const waits =
    off ??
    (spawned ? 'details.cubeCapture.needs.scene' : waitsOnLight(actor)) ??
    (actor.visible ? undefined : 'details.cubeCapture.needs.visible')
  return (
    <DescriptorSection
      title={t('details.cubeCapture.title')}
      description={t('details.cubeCapture.description')}
      scId="cubeCapture"
      fields={fields}
      labelPrefix="details.cubeCapture.fields."
      hintPrefix="details.cubeCapture.fieldHints."
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    >
      <PropertyRow label={t('details.cubeCapture.captureRow')}>
        <Button
          {...HINT_LEFT(t(waits ?? 'details.cubeCapture.captureHint'))}
          className="w-full"
          disabled={waits !== undefined}
          onClick={() => act('viewport.captureReflections', { ids }, 'ui')}
        >
          {t('details.cubeCapture.capture')}
        </Button>
      </PropertyRow>
    </DescriptorSection>
  )
}
