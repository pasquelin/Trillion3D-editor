import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetChoice } from '@/components/AssetField/assetChoice'
import { useViewportClips } from '@/features/animation/viewportClips'
import { useMotionList } from '@/features/character/motionLibrary'
import { KIND_ICON } from '@/features/content/kindStyle'
import { isMotionPath, motionNameOf } from '@/runtime/animation/motionPath'

/** A clip a section may play, as a menu or a field offers it. */
export type SectionClipChoice = { clip: string; label: string; hint: string }

export type MotionChoices = {
  own: readonly string[]
  project: readonly string[]
  library: readonly string[]
}

const NO_CLIPS: readonly string[] = []

/**
 * A clip as an asset field offers it: a project's motion by its file, which the field draws, shows
 * and opens as one; a model's own clip or the library's by its name.
 */
export const clipChoiceOf = (
  clip: string,
  name: string,
  more: Pick<AssetChoice, 'group' | 'hint'> = {},
): AssetChoice => ({
  id: clip,
  name,
  file: isMotionPath(clip),
  icon: KIND_ICON.animationGraph,
  ...more,
})

/**
 * What a model can play, from three sources: its own clips (`own`, by name, kept by the caller),
 * the project's motion files, the editor's library (copied in when chosen). A library clip the
 * model ships, or one already copied into the project, is offered once: as the model's, the
 * project's.
 */
export function useMotionChoices(own: readonly string[]): MotionChoices {
  const { project, library, refresh } = useMotionList()
  useEffect(refresh, [refresh])
  return useMemo(() => {
    const taken = new Set([...own, ...project.map(motionNameOf)])
    return { own, project, library: library.filter(name => !taken.has(name)) }
  }, [library, own, project])
}

/**
 * What a model actor's sections can play — the same three sources its Details › Animation offer.
 */
export function useSectionClips(actorId: string): readonly SectionClipChoice[] {
  const { t } = useTranslation()
  const clips = useViewportClips(state => state.byActor[actorId])
  const names = useMemo(() => clips?.map(one => one.name) ?? NO_CLIPS, [clips])
  const { own, project, library } = useMotionChoices(names)
  return useMemo(
    () => [
      ...own.map(name => ({ clip: name, label: name, hint: t('sequenceEditor.ownClipHint') })),
      ...project.map(path => ({
        clip: path,
        label: motionNameOf(path),
        hint: t('sequenceEditor.projectClipHint', { path }),
      })),
      ...library.map(name => ({
        clip: name,
        label: name,
        hint: t('sequenceEditor.libraryClipHint'),
      })),
    ],
    [library, own, project, t],
  )
}
