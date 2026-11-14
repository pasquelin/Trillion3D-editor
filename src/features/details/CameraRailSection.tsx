import { mdiVectorPolylineMinus, mdiVectorPolylinePlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { Vec3Field } from '@/components/rows'
import { ToolButton } from '@/components/ToolButton'
import { ownKeys } from '@/features/sequencer/components/FieldKeyButton'
import { TIP_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import type { ActorOf, Vec3 } from '@/model/level'
import type { FieldValue, PropertyField } from '@shared/domain/propertySpec'
import { sameFieldValue, useCommonFields, useKindPeers, usePatch } from './detailsTargets'

/** The mount's place, shown as a percentage of the rail's length: what it holds is a share. */
const PERCENT = 100

/** The rail's own settings, as the reference editor's rig lists them. */
const railFields = (rail: ActorOf<'cameraRail'>): PropertyField[] => [
  {
    name: 'mountPosition',
    value: rail.mountPosition * PERCENT,
    spec: { control: 'slider', min: 0, max: PERCENT, step: 0.1 },
    fallback: 0,
  },
  { name: 'lockOrientation', value: rail.lockOrientation === true, fallback: false },
]

/** A point past the last, as far on as the last step went: the rail runs on the way it ran. */
function pointAfter(points: readonly Vec3[]): Vec3 {
  const last = points.at(-1) ?? [0, 0, 0]
  const [bx, by, bz] = points.at(-2) ?? last
  const [x, y, z] = last
  return [2 * x - bx, 2 * y - by, 2 * z - bz]
}

/**
 * Details › a camera rail, the reference editor's Camera Rig Rail: where its mount stands along
 * it — keyed at the head by its key while a sequence's tab is in front (`ownKeys`) — and whether
 * the mount faces the way it runs, then its points, each a place in its frame, one
 * added past the last or taken away down to two. Rails edited together whose points differ show
 * them none: one list cannot stand for several.
 */
export function CameraRailSections({ actor }: { actor: ActorOf<'cameraRail'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, railFields)
  const write = (name: string, value: FieldValue) =>
    patch({ [name]: name === 'mountPosition' ? Number(value) / PERCENT : value })
  return (
    <>
      <DescriptorSection
        title={t('details.cameraRail.title')}
        scId="cameraRail"
        fields={fields}
        labelPrefix="details.cameraRail.fields."
        hintPrefix="details.cameraRail.fieldHints."
        onChange={write}
        actionFor={ownKeys}
      />
      <RailPoints actor={actor} />
    </>
  )
}

function RailPoints({ actor }: { actor: ActorOf<'cameraRail'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const { points } = actor
  const differ = useKindPeers(actor).some(peer => !sameFieldValue(peer.points, points))
  const write = (next: Vec3[]) => patch({ points: next })
  const kept = points.length > 2
  return (
    <PropertySection
      title={t('details.cameraRail.points')}
      scId="cameraRail.points"
      actions={
        !differ && (
          <ToolButton
            icon={mdiVectorPolylinePlus}
            label={t('details.cameraRail.addPoint')}
            description={t('details.cameraRail.addPointHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            onClick={() => write([...points, pointAfter(points)])}
          />
        )
      }
    >
      {differ ? (
        <QuietNote>{t('details.cameraRail.pointsDiffer')}</QuietNote>
      ) : (
        points.map((point, at) => (
          <Vec3Field
            // A point is its rank: the list has no ids, and a point taken away shifts the rest.
            key={at}
            label={t('details.cameraRail.point', { index: at + 1 })}
            hint={t('details.cameraRail.pointHint')}
            scId={`cameraRail.points.${at}`}
            value={point}
            onChange={next => write(points.map((one, rank) => (rank === at ? next : one)))}
            actions={
              <ToolButton
                icon={mdiVectorPolylineMinus}
                label={t('details.cameraRail.removePoint')}
                description={t(
                  kept ? 'details.cameraRail.removePointHint' : 'details.cameraRail.keepTwo',
                )}
                tooltip={TIP_LEFT}
                variant="row"
                disabled={!kept}
                onClick={() => {
                  if (kept) write(points.filter((_, rank) => rank !== at))
                }}
              />
            }
          />
        ))
      )}
    </PropertySection>
  )
}
