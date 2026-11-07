import { needSentence } from '@/features/details/fieldNeeds'
import {
  mdiAccountMultipleOutline,
  mdiFileOutline,
  mdiPackageVariantClosed,
  mdiPause,
  mdiPlay,
  mdiRun,
  mdiSkipNext,
  mdiSkipPrevious,
} from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { Collection } from '@/components/Collection/Collection'
import { EmptyState } from '@/components/EmptyState'
import { NumberField } from '@/components/NumberField'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { Row } from '@/components/Row'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { INLINE_LINK, chipSkin } from '@/components/styles'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { projectListing } from '@/features/content/fileOps'
import { tipOf } from '@/components/fieldDisabled'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, HINT_LEFT, TIP_BOTTOM } from '@/helpers/tooltip'
import { modelNameOf } from '@/model/compiledModel'
import { writeLog } from '@/stores/editor'
import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import {
  characterPreviewFor,
  mappingSide,
  useCharacterView,
  usePreviewState,
} from '../characterDocs'
import type { RetargetFit } from '@/runtime/animation/retarget'
import {
  fittingWaitsOn,
  previewWaitsOn,
  saveMotionWaitsOn,
  scaleWaitsOn,
  waitingButton,
} from '../characterNeeds'
import type { MotionSource } from '../characterPreview'
import { motionSourceInput, sourceKey } from '../motionSource'
import { motionNameOf } from '@/runtime/animation/motionPath'
import { useMotionList } from '../motionLibrary'
import { useProfileEdits, useSavedProfiles } from '../profileEdits'
import type { MappingSide, RetargetMappingSide } from '../retargetMappingSide'
import { CharacterAlignment } from './CharacterAlignment'
import { CharacterChains } from './CharacterChains'
import { CharacterMapping } from './CharacterMapping'
import { CharacterProfiles } from './CharacterProfiles'

/** The three places a motion is chosen from, as ADS's picker, and another compiled model. */
type Origin = 'library' | 'import' | 'model'
const ORIGINS: readonly Origin[] = ['library', 'import', 'model']

type Motion = { id: string; source: MotionSource; icon: string; title: string; subtitle?: string }

/**
 * The Details of a character's tab — ADS's motion section and its picker: what the character can
 * play (its own clips, the library's, the project's, another model's), the one looked at with its
 * transport, how well it fits, how it is retargeted, and « Enregistrer le mouvement ». Every
 * gesture is a `character.*` action.
 */
export function CharacterDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const view = useCharacterView(path)
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <PropertySection title={t('inspector.model')} scId="character.model">
        <QuietNote>{t('character.document.model', { name: modelNameOf(path) })}</QuietNote>
      </PropertySection>
      <PropertySection
        title={t('character.motions')}
        description={t('character.document.motionsHint')}
        scId="character.motions"
      >
        <MotionPicker path={path} selected={view.source} />
      </PropertySection>
      <PropertySection title={t('character.document.preview')} scId="character.preview">
        {view.source ? (
          <Transport path={path} />
        ) : (
          <TransportRows path={path} look={NO_LOOK} chosen={false} />
        )}
        {view.status === 'loading' && <QuietNote>{t('character.document.loading')}</QuietNote>}
        {view.status === 'failed' && <QuietNote>{t('character.retarget.failed')}</QuietNote>}
        {view.shown?.fit && <Fit fit={view.shown.fit} />}
      </PropertySection>
      <PropertySection
        title={t('character.retarget.settings')}
        description={t('character.retarget.settingsHint')}
        scId="character.retarget"
      >
        <Settings path={path} />
      </PropertySection>
      {/* Their rows are the bones of the motion's skeleton: with no such motion there are none. */}
      {view.source && view.source.kind !== 'own' && <Retarget path={path} />}
    </div>
  )
}

/** ADS's `RetargetProfiles`: the mapping, both reference poses, the chains, the profile. */
function Retarget({ path }: { path: string }) {
  const view = useCharacterView(path)
  // The corrections and the saved profiles are what the two sides' profiles are read from.
  const edits = useProfileEdits(state => state.entries[path]?.edits)
  const saved = useSavedProfiles(state => state.saved)
  const sides = useMemo(
    (): RetargetMappingSide[] =>
      (['source', 'target'] satisfies MappingSide[]).flatMap(id => mappingSide(path, id) ?? []),
    // What `mappingSide` reads: the view's skeletons and meshes, the drafts and saved profiles.
    [path, view.bones, view.meshes, edits, saved],
  )
  const [source, target] = sides
  if (!source || !target || source.id !== 'source') return null
  return (
    <>
      <CharacterMapping path={path} source={source} target={target} locked={view.locked} />
      <CharacterAlignment
        key={`source:${source.profile.signature}`}
        path={path}
        side={source}
        other={target}
      />
      <CharacterAlignment
        key={`target:${target.profile.signature}`}
        path={path}
        side={target}
        other={source}
      />
      <CharacterChains path={path} source={source} target={target} />
      <CharacterProfiles path={path} sides={sides} />
    </>
  )
}

function MotionPicker({ path, selected }: { path: string; selected: MotionSource | null }) {
  const { t } = useTranslation()
  const [origin, setOrigin] = useState<Origin>('library')
  return (
    <div className="flex flex-col gap-2">
      <div role="tablist" aria-label={t('character.motionAdd')} className="flex gap-2">
        {ORIGINS.map(candidate => (
          <button
            key={candidate}
            type="button"
            role="tab"
            aria-selected={candidate === origin}
            className={chipSkin(candidate === origin)}
            {...HINT_BOTTOM(t(`character.document.originHints.${candidate}`))}
            onClick={() => setOrigin(candidate)}
          >
            {t(`character.document.origins.${candidate}`)}
          </button>
        ))}
      </div>
      {origin === 'library' && <Library path={path} selected={selected} />}
      {origin === 'import' && <Import path={path} />}
      {origin === 'model' && <FromModel path={path} selected={selected} />}
    </div>
  )
}

const look = (path: string, source: MotionSource) =>
  act('character.preview', { model: path, source: motionSourceInput(source) })

/** ADS's `CharacterMotionPickerLibrary`: the character's own clips, the library, the project's. */
function Library({ path, selected }: { path: string; selected: MotionSource | null }) {
  const { t } = useTranslation()
  const { project, library, refresh } = useMotionList()
  const own = useOwnClips(path)
  useEffect(refresh, [refresh])
  const offered = useMemo(
    (): Motion[] => [
      ...own.map(clip => ({
        id: `own:${clip.name}`,
        source: { kind: 'own', name: clip.name } satisfies MotionSource,
        icon: mdiFileOutline,
        title: clip.name,
        subtitle: t('character.document.ownClip'),
      })),
      ...library.map(name => ({
        id: `library:${name}`,
        source: { kind: 'library', name } satisfies MotionSource,
        icon: mdiPackageVariantClosed,
        title: name,
        subtitle: t('character.document.libraryClip'),
      })),
      ...project.map(file => ({
        id: `file:${file}`,
        source: { kind: 'file', path: file } satisfies MotionSource,
        icon: mdiRun,
        title: motionNameOf(file),
        subtitle: file,
      })),
    ],
    [library, own, project, t],
  )
  return (
    <MotionList
      items={offered}
      selected={selected}
      label={t('inspector.animationLibrary')}
      onChoose={source => look(path, source)}
    />
  )
}

function MotionList({
  items,
  selected,
  label,
  onChoose,
}: {
  items: readonly Motion[]
  selected: MotionSource | null
  label: string
  onChoose: (source: MotionSource) => void
}) {
  const { t } = useTranslation()
  const chosen = selected ? sourceKey(selected) : null
  return (
    <div className="max-h-64 min-h-0 overflow-y-auto pe-2">
      <Collection
        label={label}
        items={items}
        selectedIds={items.filter(item => sourceKey(item.source) === chosen).map(item => item.id)}
        onSelect={item => onChoose(item.source)}
        renderRow={item => <Row icon={item.icon} title={item.title} subtitle={item.subtitle} />}
        empty={
          <EmptyState
            icon={mdiPackageVariantClosed}
            message={t('inspector.animationLibraryEmpty')}
          />
        }
      />
    </div>
  )
}

/** The character's own clips, once its tab has loaded it. */
function useOwnClips(path: string) {
  const [clips, setClips] = useState<{ name: string; duration: number }[]>([])
  useEffect(() => {
    let live = true
    characterPreviewFor(path)
      .then(preview => live && setClips(preview.ownClips()))
      .catch(() => live && setClips([]))
    return () => {
      live = false
    }
  }, [path])
  return clips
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
    <div className="flex flex-col gap-2">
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

/** A retarget from another skinned model: a compiled model of the project, and its clips. */
function FromModel({ path, selected }: { path: string; selected: MotionSource | null }) {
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
    <div className="flex flex-col gap-2">
      <SelectField<string>
        label={t('character.document.otherModel')}
        hint={HINT_LEFT(t('character.document.otherModelHint'))}
        value={model ?? ''}
        options={[
          { value: '', label: t('character.document.noModel') },
          ...(models ?? []).map(one => ({ value: one, label: modelNameOf(one) })),
        ]}
        onChange={next => setModel(next || null)}
        scId="character.otherModel"
      />
      {model && (
        <MotionList
          items={clips.map(clip => ({
            id: `model:${clip.name}`,
            source: { kind: 'model', model, clip: clip.name },
            icon: mdiAccountMultipleOutline,
            title: clip.name,
            subtitle: modelNameOf(model),
          }))}
          selected={selected}
          label={t('character.document.otherModel')}
          onChoose={source => look(path, source)}
        />
      )}
    </div>
  )
}

/** Seconds: fine enough to land on a pose. */
const SCRUB_STEP = 0.01

/** What the transport reads with no motion: nothing is asked of a world that may not stand yet. */
const NO_LOOK = { playing: false, at: 0, duration: 0 }

/** The transport of a motion chosen, reading where its look stands a few times a second. */
function Transport({ path }: { path: string }) {
  return <TransportRows path={path} look={usePreviewState(path)} chosen />
}

/** ADS's `CharacterMotionPickerPreview`: back to the start, play or stop, the end, the position. */
function TransportRows({
  path,
  look: state,
  chosen,
}: {
  path: string
  look: typeof NO_LOOK
  chosen: boolean
}) {
  const { t } = useTranslation()
  const control = (input: Record<string, unknown>) =>
    act('character.transport', { model: path, ...input })
  const end = Math.max(0, state.duration - SCRUB_STEP)
  const waiting = previewWaitsOn(chosen, state.duration)
  const blocked = waiting && needSentence(t, waiting, null)
  const still = { tooltip: TIP_BOTTOM, description: blocked || undefined, disabled: !!blocked }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <ToolButton
          {...still}
          icon={mdiSkipPrevious}
          label={t('inspector.animationRestart')}
          onClick={() => control({ play: true, at: 0 })}
        />
        <ToolButton
          {...still}
          icon={state.playing ? mdiPause : mdiPlay}
          label={t(state.playing ? 'inspector.animationPause' : 'inspector.animationPlay')}
          active={state.playing}
          onClick={() => control({ play: !state.playing })}
        />
        <ToolButton
          {...still}
          icon={mdiSkipNext}
          label={t('inspector.animationToEnd')}
          onClick={() => control({ play: false, at: end })}
        />
      </div>
      <SliderField
        label={t('inspector.animationPosition')}
        hint={tipOf(t('character.document.positionHint'), blocked)}
        disabled={!!blocked}
        scId="character.position"
        min={0}
        // A rail of no length has nowhere to put its handle: a step of one stands in while it waits.
        max={Math.max(end, SCRUB_STEP)}
        step={SCRUB_STEP}
        value={Math.min(state.at, end)}
        onChange={at => control({ play: false, at })}
      />
    </div>
  )
}

/** ADS's `CharacterMotionPickerMapping`: whether the motion fits, and which joints it does not. */
function Fit({ fit }: { fit: Omit<RetargetFit, 'matched'> }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const missing = [...fit.missingInSource, ...fit.missingInTarget]
  if (missing.length === 0) return <QuietNote>{t('inspector.animationFits')}</QuietNote>
  return (
    <div className="flex flex-col gap-2">
      <QuietNote>{t('inspector.animationFitsPartly')}</QuietNote>
      <button type="button" className={INLINE_LINK} onClick={() => setOpen(!open)}>
        {t(open ? 'inspector.animationHideJoints' : 'inspector.animationShowJoints')}
      </button>
      {open && (
        <Collection
          label={t('inspector.animationShowJoints')}
          items={[
            ...fit.missingInSource.map(role => ({
              id: `source:${role}`,
              role,
              note: t('inspector.animationJointAtRest'),
            })),
            ...fit.missingInTarget.map(role => ({
              id: `target:${role}`,
              role,
              note: t('inspector.animationJointDropped'),
            })),
          ]}
          renderRow={joint => (
            <Row title={t(`character.retarget.roles.${joint.role}`)} subtitle={joint.note} />
          )}
        />
      )}
    </div>
  )
}

/** ADS's retarget settings — root motion, scale — then the name and « Enregistrer le mouvement ». */
function Settings({ path }: { path: string }) {
  const { t } = useTranslation()
  const view = useCharacterView(path)
  const tune = (input: Record<string, unknown>) =>
    act('character.retune', { model: path, ...input })
  const scale = view.settings.scale
  const fitting = fittingWaitsOn(view.source)
  const blocked = fitting && needSentence(t, fitting, null)
  const handSet = scaleWaitsOn(view.source, scale === undefined)
  return (
    <>
      <SelectField<'travel' | 'inPlace'>
        label={t('character.retarget.root')}
        hint={tipOf(t('character.document.rootHint'), blocked)}
        disabled={Boolean(blocked)}
        value={view.settings.rootMotion}
        options={[
          { value: 'inPlace', label: t('character.retarget.inPlace') },
          { value: 'travel', label: t('character.retarget.travel') },
        ]}
        onChange={rootMotion => tune({ rootMotion })}
        scId="character.rootMotion"
      />
      <ToggleField
        label={t('character.retarget.autoScale')}
        hint={tipOf(t('character.document.autoScaleHint'), blocked)}
        disabled={Boolean(blocked)}
        value={scale === undefined}
        onChange={auto => tune({ scale: auto ? null : 1 })}
        scId="character.autoScale"
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('character.retarget.scale')}
        hint={tipOf(t('character.document.scaleHint'), handSet && needSentence(t, handSet, null))}
        disabled={Boolean(handSet)}
        // While automatic, the 1 that turning it off starts from.
        value={scale ?? 1}
        min={0.01}
        max={100}
        step={0.01}
        onChange={next => tune({ scale: next })}
        scId="character.scale"
      />
      <TextField
        label={t('character.retarget.name')}
        hint={tipOf(t('character.document.nameHint'), blocked)}
        disabled={Boolean(blocked)}
        value={view.label}
        onChange={label => act('character.retune', { model: path, name: label })}
        scId="character.name"
      />
      <div className="flex justify-end">
        <Button
          variant="primary"
          {...waitingButton(
            t,
            t('character.document.saveHint'),
            saveMotionWaitsOn(view.source, Boolean(view.shown?.clip)),
            () => act('character.saveMotion', { model: path }),
          )}
        >
          {t('character.motionSave')}
        </Button>
      </div>
    </>
  )
}
