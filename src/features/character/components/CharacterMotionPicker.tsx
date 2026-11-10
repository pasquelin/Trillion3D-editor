import { mdiAccountMultipleOutline, mdiFileOutline, mdiPackageVariantClosed, mdiRun } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import {
  CategoryPanel,
  type CategoryLook,
  type CategorySection,
} from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { QuietNote } from '@/components/QuietNote'
import { AssetField } from '@/components/AssetField/AssetField'
import { ViewSwitch } from '@/components/ViewSwitch/ViewSwitch'
import { act, runAction } from '@/core/actions/registry'
import { projectListing } from '@/features/content/fileOps'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useMotionChoices } from '@/hooks/useSectionClips'
import { modelNameOf } from '@/model/compiledModel'
import { motionNameOf } from '@/runtime/animation/motionPath'
import { writeLog } from '@/stores/editor'
import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import type { AssetType } from '@shared/domain/asset'
import { characterPreviewFor, useCharacterView } from '../characterDocs'
import type { MotionSource } from '../characterPreview'
import { motionSourceInput, sourceKey } from '../motionSource'

/** The three places a motion is chosen from, as ADS's picker, and another compiled model. */
type Origin = 'library' | 'import' | 'model'
const ORIGINS: readonly Origin[] = ['library', 'import', 'model']

type Motion = { source: MotionSource; icon: string; title: string; subtitle: string }

/** The hue animations wear in the Content Browser (`KIND_INK`). */
const MOTION_TINT = { ink: 'text-domain-animation', tile: 'bg-domain-animation/15' }
const keyOfMotion = (motion: Motion) => sourceKey(motion.source)
const describeMotion = ({ icon, title, subtitle }: Motion): CategoryLook => ({
  ...MOTION_TINT,
  icon,
  title,
  subtitle,
})
const ORIGIN_TAB = 'character-motions-'
const ORIGIN_PANEL = 'character-motions-panel'

/**
 * The motions to try, always in sight beside the character: one click plays one. A model with no
 * skeleton is offered its own clips, and nowhere else to look.
 */
export function CharacterMotionPicker({ path, rigged }: { path: string; rigged: boolean }) {
  const { t } = useTranslation()
  const [origin, setOrigin] = useState<Origin>('library')
  const shown = rigged ? origin : 'library'
  return (
    <>
      {rigged && (
        <div className="px-2 pb-2">
          <ViewSwitch
            label={t('character.motions')}
            options={ORIGINS.map(id => ({
              id,
              label: t(`character.document.origins.${id}`),
              hint: t(`character.document.originHints.${id}`),
            }))}
            value={origin}
            onChange={setOrigin}
            baseId={ORIGIN_TAB}
            panelId={ORIGIN_PANEL}
            scId="character.motionOrigin"
          />
        </div>
      )}
      <div
        {...(rigged ? { role: 'tabpanel', 'aria-labelledby': `${ORIGIN_TAB}${shown}` } : {})}
        id={ORIGIN_PANEL}
        className="flex min-h-0 flex-1 flex-col"
      >
        {shown === 'library' && <Library path={path} ownOnly={!rigged} />}
        {shown === 'import' && <Import path={path} />}
        {shown === 'model' && <FromModel path={path} />}
      </div>
    </>
  )
}

const look = (path: string, source: MotionSource) =>
  act('character.preview', { model: path, source: motionSourceInput(source) })

/** The character's own clips, the library, the project's: one motion offered once. */
function Library({ path, ownOnly }: { path: string; ownOnly: boolean }) {
  const { t } = useTranslation()
  const clips = useCharacterView(path).ownClips
  const names = useMemo(() => clips.map(clip => clip.name), [clips])
  const { own, project, library } = useMotionChoices(names)
  const sections = useMemo(
    (): CategorySection<Motion>[] => [
      {
        id: 'own',
        title: t('character.actor.groups.model'),
        items: own.map(name => ({
          source: { kind: 'own', name },
          icon: mdiFileOutline,
          title: name,
          subtitle: t('character.document.ownClip'),
        })),
      },
      {
        id: 'library',
        title: t('character.actor.groups.library'),
        items: (ownOnly ? [] : library).map(name => ({
          source: { kind: 'library', name },
          icon: mdiPackageVariantClosed,
          title: name,
          subtitle: t('character.document.libraryClip'),
        })),
      },
      {
        id: 'project',
        title: t('character.actor.groups.project'),
        items: (ownOnly ? [] : project).map(file => ({
          source: { kind: 'file', path: file },
          icon: mdiRun,
          title: motionNameOf(file),
          subtitle: file,
        })),
      },
    ],
    [library, own, ownOnly, project, t],
  )
  return <MotionList path={path} sections={sections} />
}

/** The motions to choose from: the panel every list of things to add is drawn by. */
function MotionList({
  path,
  sections,
}: {
  path: string
  sections: readonly CategorySection<Motion>[]
}) {
  const { source } = useCharacterView(path)
  const { t } = useTranslation()
  return (
    <CategoryPanel
      panel="motions"
      scId="character.motionList"
      sections={sections}
      keyOf={keyOfMotion}
      describe={describeMotion}
      categoryLabel={t('character.document.motionCategory')}
      categoryHint={t('character.document.motionCategoryHint')}
      takeOnClick
      shownKey={source ? sourceKey(source) : undefined}
      onActivate={motion => look(path, motion.source)}
    />
  )
}

/** ADS's `CharacterMotionPickerImport`: a motion file of the disk, copied into the project. */
function Import({ path }: { path: string }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [refused, setRefused] = useState(false)
  const take = async (file: File) => {
    setRefused(false)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const result = await pathOfAction('character.importMotion', {
      name: motionNameOf(file.name),
      bytes: Array.from(bytes),
    })
    if (!result) return setRefused(true)
    look(path, { kind: 'file', path: result })
  }
  return (
    <div className="flex flex-col gap-2 p-2">
      <QuietNote>{t('inspector.animationImportHint', { formats: '.glb, .gltf' })}</QuietNote>
      <input
        ref={input}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0]
          if (file) void take(file)
          event.target.value = ''
        }}
      />
      <Button onClick={() => input.current?.click()}>{t('inspector.animationImportPick')}</Button>
      {refused && <QuietNote>{t('inspector.animationImportRefused')}</QuietNote>}
    </div>
  )
}

/** Runs an action and answers the path it wrote, or null when it refused (said in the log). */
async function pathOfAction(name: string, input: Record<string, unknown>): Promise<string | null> {
  const result = await runAction(name, input)
  const data = result.ok ? result.data : null
  return isRecord(data) && typeof data.path === 'string' ? data.path : null
}

const MODELS: readonly AssetType[] = ['model']
const NO_MODELS: readonly string[] = []

/** A retarget from another skinned model: a compiled model of the project, and its clips. */
function FromModel({ path }: { path: string }) {
  const { t } = useTranslation()
  // Null until the listing answers: no « none here » flashes before the models are read.
  const [models, setModels] = useState<string[] | null>(null)
  const [model, setModel] = useState<string | null>(null)
  const [clips, setClips] = useState<{ name: string; duration: number }[]>([])
  // The shared listing names a compiled model by its manifest; file pickers leave models out.
  useFilesSettled(
    async (fs, alive) => {
      const listed = await orElse(projectListing(fs), [])
      const found = listed.flatMap(entry =>
        entry.manifest && entry.manifest !== path ? [entry.manifest] : [],
      )
      if (alive()) setModels(found.sort())
    },
    [path],
  )
  useEffect(() => {
    if (!model) return setClips([])
    let live = true
    characterPreviewFor(path)
      .then(preview => preview.otherClips(model))
      .then(found => live && setClips(found))
      .catch(error => {
        writeLog('warning', 'character', messageOf(error))
        if (live) setClips([])
      })
    return () => {
      live = false
    }
  }, [model, path])
  // A model comes from outside this panel: a menu of « none » alone would offer nothing.
  if (models?.length === 0)
    return (
      <EmptyState icon={mdiAccountMultipleOutline} message={t('character.document.noOtherModel')} />
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      <AssetField
        label={t('character.document.otherModel')}
        hint={HINT_LEFT(t('character.document.otherModelHint'))}
        value={model}
        accepts={MODELS}
        files={models ?? NO_MODELS}
        emptyLabel={t('character.document.noModel')}
        onChange={setModel}
        scId="character.otherModel"
      />
      {model && (
        <MotionList
          path={path}
          sections={[
            {
              id: 'model',
              title: modelNameOf(model),
              items: clips.map(clip => ({
                source: { kind: 'model', model, clip: clip.name },
                icon: mdiAccountMultipleOutline,
                title: clip.name,
                subtitle: modelNameOf(model),
              })),
            },
          ]}
        />
      )}
    </div>
  )
}
