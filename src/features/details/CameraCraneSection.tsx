import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { ownKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import type { ActorOf } from '@/model/level'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, usePatch } from './detailsTargets'

/** The reference's crane turns its arm over a whole turn either way. */
const TURN: PropertySpec = { control: 'slider', min: -360, max: 360, step: 1 }

/** The crane's own settings, as the reference editor's rig lists its Crane Controls. */
const craneFields = (crane: ActorOf<'cameraCrane'>): PropertyField[] => [
  {
    name: 'armLength',
    value: crane.armLength,
    spec: { control: 'number', min: 0, step: 0.1 },
    fallback: 5,
  },
  { name: 'armPitch', value: crane.armPitch, spec: TURN, fallback: 0 },
  { name: 'armYaw', value: crane.armYaw, spec: TURN, fallback: 0 },
  { name: 'lockMountPitch', value: crane.lockMountPitch === true, fallback: false },
  { name: 'lockMountYaw', value: crane.lockMountYaw === true, fallback: false },
]

/**
 * Details › a camera crane, the reference editor's Camera Rig Crane: its arm's length, pitch and
 * yaw, each keyed at the head by its key while a sequence's tab is in front (`ownKeys`), then
 * whether the mount tilts and swings with the arm.
 */
export function CameraCraneSections({ actor }: { actor: ActorOf<'cameraCrane'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, craneFields)
  return (
    <DescriptorSection
      title={t('details.cameraCrane.title')}
      scId="cameraCrane"
      fields={fields}
      labelPrefix="details.cameraCrane.fields."
      hintPrefix="details.cameraCrane.fieldHints."
      onChange={(name, value) => patch({ [name]: value })}
      actionFor={ownKeys}
    />
  )
}
