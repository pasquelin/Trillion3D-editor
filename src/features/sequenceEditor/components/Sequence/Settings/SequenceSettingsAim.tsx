import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { NumberRow, Vec3Field } from '@/components/rows'
import { rowState } from '@/components/fieldDisabled'
import { act } from '@/core/actions/registry'
import { useModuleOn } from '@/engine/openProjectModules'
import { ownGesture } from '@/core/gesture'
import { actorsById } from '@/model/hierarchy'
import { moduleOfLens } from '@/model/kindModules'
import type { Vec3 } from '@/model/level'
import type { Sequence, SequenceBinding } from '@/model/sequence'
import { usePickedSpawn } from '../../../pickedSpawn'
import { useActedScene } from '../../../workingScene'

const ORIGIN: Vec3 = [0, 0, 0]

/**
 * The camera binding of the camera picked — the sequence's own picked, else the one Details shows
 * of the scene its tab shows, the last selected —, as the reference's Details show a film camera's
 * tracking with it selected; null for anything else.
 */
export function useAimedBinding(path: string, sequence: Sequence | null): SequenceBinding | null {
  const spawn = usePickedSpawn(path)
  const selected = useActedScene(path, scene => {
    const id = scene?.selection.at(-1)
    return scene && id && actorsById(scene.level).get(id)?.kind === 'camera' ? id : null
  })
  const id = spawn ? (spawn.kind === 'camera' ? spawn.id : null) : selected
  return (id && sequence?.bindings.find(binding => binding.actorId === id)) || null
}

/**
 * « Aim » of a camera binding: the binding it keeps in frame, the point looked at on it and how
 * fast it turns there; the binding whose place it follows, and how far from it; the binding it
 * keeps in focus, and the point on it. Each target is another binding of the sequence, the Player
 * binding too. The focus is the camera's depth of field, the effects module's (`moduleOfLens`): not
 * shown while the project switches it off, what the binding holds of it kept.
 */
export function SequenceSettingsAim({
  path,
  sequence,
  binding,
}: {
  path: string
  sequence: Sequence
  binding: SequenceBinding
}) {
  const { t } = useTranslation()
  const aim = (change: Record<string, unknown>) =>
    act('levelSequence.aim', { path, bindingId: binding.id, ...change })
  const targets = [
    { value: '', label: t('sequenceEditor.aim.none') },
    ...sequence.bindings
      .filter(other => other.id !== binding.id)
      .map(other => ({
        value: other.id,
        label: other.player ? t('sequenceEditor.aim.player', { name: other.name }) : other.name,
      })),
  ]
  // An orthographic camera has no lens: nothing of it comes into focus (`isCine`). Through the
  // level's id index: this runs at each gizmo step.
  const lensless = useActedScene(path, scene => {
    const actor =
      binding.spawn ?? (scene ? actorsById(scene.level).get(binding.actorId) : undefined)
    return actor?.kind === 'camera' && actor.projection === 'orthographic'
  })
  const focuses = useModuleOn(moduleOfLens('focusActor'))
  const { lookAt, follow, focusOn } = binding
  const lookBlocked = lookAt ? undefined : t('sequenceEditor.needs.lookAt')
  const followBlocked = follow ? undefined : t('sequenceEditor.needs.follow')
  const focusLens = lensless ? t('sequenceEditor.needs.focusLens') : undefined
  const focusBlocked = focusLens ?? (focusOn ? undefined : t('sequenceEditor.needs.focusOn'))

  return (
    <PropertySection title={t('sequenceEditor.aim.title')} scId="sequenceEditor.aim">
      <SelectField
        label={t('sequenceEditor.aim.lookAt')}
        {...rowState(t('sequenceEditor.aim.lookAtHint'))}
        scId="sequenceEditor.aimLookAt"
        value={lookAt?.bindingId ?? ''}
        options={targets}
        onChange={ownGesture((target: string) =>
          aim({ lookAt: target ? { bindingId: target } : null }),
        )}
      />
      <Vec3Field
        label={t('sequenceEditor.aim.lookOffset')}
        hint={t('sequenceEditor.aim.lookOffsetHint')}
        blocked={lookBlocked}
        scId="sequenceEditor.aimLookOffset"
        value={lookAt?.offset ?? ORIGIN}
        defaults={ORIGIN}
        onChange={offset => aim({ lookAt: { offset } })}
      />
      <NumberRow
        label={t('sequenceEditor.aim.speed')}
        hint={t('sequenceEditor.aim.speedHint')}
        blocked={lookBlocked}
        scId="sequenceEditor.aimSpeed"
        value={lookAt?.speed ?? 0}
        fallback={0}
        min={0}
        onChange={speed => aim({ lookAt: { speed } })}
      />
      <SelectField
        label={t('sequenceEditor.aim.follow')}
        {...rowState(t('sequenceEditor.aim.followHint'))}
        scId="sequenceEditor.aimFollow"
        value={follow?.bindingId ?? ''}
        options={targets}
        onChange={ownGesture((target: string) =>
          aim({ follow: target ? { bindingId: target } : null }),
        )}
      />
      <Vec3Field
        label={t('sequenceEditor.aim.followOffset')}
        hint={t('sequenceEditor.aim.followOffsetHint')}
        blocked={followBlocked}
        scId="sequenceEditor.aimFollowOffset"
        value={follow?.offset ?? ORIGIN}
        defaults={ORIGIN}
        onChange={offset => aim({ follow: { offset } })}
      />
      {focuses && (
        <>
          <SelectField
            label={t('sequenceEditor.aim.focusOn')}
            {...rowState(t('sequenceEditor.aim.focusOnHint'), focusLens)}
            scId="sequenceEditor.aimFocusOn"
            value={focusOn?.bindingId ?? ''}
            options={targets}
            onChange={ownGesture((target: string) =>
              aim({ focusOn: target ? { bindingId: target } : null }),
            )}
          />
          <Vec3Field
            label={t('sequenceEditor.aim.focusOffset')}
            hint={t('sequenceEditor.aim.focusOffsetHint')}
            blocked={focusBlocked}
            scId="sequenceEditor.aimFocusOffset"
            value={focusOn?.offset ?? ORIGIN}
            defaults={ORIGIN}
            onChange={offset => aim({ focusOn: { offset } })}
          />
        </>
      )}
    </PropertySection>
  )
}
