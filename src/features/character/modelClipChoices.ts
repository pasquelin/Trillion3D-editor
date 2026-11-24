import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetChoice } from '@/components/AssetField/assetChoice'
import { useViewportClips } from '@/features/animation/viewportClips'
import { clipChoiceOf, useMotionChoices } from '@/hooks/useSectionClips'
import { motionNameOf } from '@/runtime/animation/motionPath'

const NO_CLIPS: readonly string[] = []

/**
 * The clips a clip field of the model actor `actorId` offers, as Details › Animation lists them:
 * the clips its own file carries, then — for a model with a skeleton (`rigged`), what is made for
 * one — the project's motions and the library's, a library clip held by its name and copied into
 * the project as it is chosen. A clip of `held` that none of them lists any more stays named.
 * `held` is the same array while it holds the same clips: the list is made again only when what it
 * lists changes.
 */
export function useModelClipChoices(
  actorId: string,
  held: readonly string[],
  rigged = true,
): readonly AssetChoice[] {
  const { t } = useTranslation()
  const own = useViewportClips(state => state.byActor[actorId])
  const ownNames = useMemo(() => own?.map(one => one.name) ?? NO_CLIPS, [own])
  const { project, library } = useMotionChoices(ownNames)
  return useMemo(() => {
    const ofModel = { group: t('character.actor.groups.model') }
    const inProject = { group: t('character.actor.groups.project') }
    const inLibrary = { group: t('character.actor.groups.library') }
    const listed: AssetChoice[] = [
      ...ownNames.map(name => clipChoiceOf(name, name, ofModel)),
      ...(rigged
        ? [
            ...project.map(path => clipChoiceOf(path, motionNameOf(path), inProject)),
            ...library.map(name => clipChoiceOf(name, name, inLibrary)),
          ]
        : []),
    ]
    for (const clip of held)
      if (!listed.some(choice => choice.id === clip)) listed.push(clipChoiceOf(clip, clip))
    return listed
  }, [held, library, ownNames, project, rigged, t])
}
