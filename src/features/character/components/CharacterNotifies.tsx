import { needSentence } from '@/features/details/fieldNeeds'
import { mdiDeleteOutline, mdiFlagPlus } from '@mdi/js'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/Input'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { QuietNote } from '@/components/QuietNote'
import { ToolButton } from '@/components/ToolButton'
import { act, runAction } from '@/core/actions/registry'
import { HINT_BOTTOM, HINT_TOP, TIP_BOTTOM } from '@/helpers/tooltip'
import { useCommittedText } from '@/hooks/useCommittedText'
import { isRecord, messageOf } from '@shared/guards'
import { clamp, percentIn } from '@shared/numeric'
import { writeLog } from '@/stores/editor'
import { useCharacterView, usePreviewState } from '../characterDocs'
import { notifyWaitsOn, previewWaitsOn, type CharacterWait } from '../characterNeeds'
import { readClipNotifies, useMotionNotifies } from '../motionNotifies'

/** A millisecond: the finest a notify is placed. */
const STEP = 0.001

/**
 * The notifies of the motion a character's tab shows, as a track under the animation's
 * timeline: the clip's length with the head, a flag per notify, dragged along the clip; one picked
 * is renamed or moved to the millisecond. They live in the motion's file, so only a project
 * motion has them; every gesture is a `character.*Notify` action, one step of the tab's history.
 */
export function CharacterNotifies({ path }: { path: string }) {
  const { t } = useTranslation()
  const source = useCharacterView(path).source
  if (source?.kind === 'file')
    return <NotifyTrack key={source.path} path={path} file={source.path} />
  const waiting = notifyWaitsOn(source)
  return (
    <div className="border-border bg-panel flex flex-col gap-1 border-t px-2 py-1">
      <NotifyHead waiting={waiting} />
      {waiting && <QuietNote>{needSentence(t, waiting, null)}</QuietNote>}
    </div>
  )
}

/** The band's name, and what lays a notify at the head once there is a file and a length. */
function NotifyHead({ waiting, onAdd }: { waiting?: CharacterWait; onAdd?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-2">
      <span className="text-text text-tiny" {...HINT_TOP(t('character.notifies.titleHint'))}>
        {t('character.notifies.title')}
      </span>
      <ToolButton
        icon={mdiFlagPlus}
        label={t('character.actor.addNotify')}
        description={[waiting && needSentence(t, waiting, null), t('character.notifies.addHint')]
          .filter(Boolean)
          .join(' ')}
        tooltip={TIP_BOTTOM}
        variant="header"
        disabled={Boolean(waiting)}
        onClick={onAdd}
      />
    </div>
  )
}

function NotifyTrack({ path, file }: { path: string; file: string }) {
  const { t } = useTranslation()
  const clip = useMotionNotifies(state => state.byFile[file]?.[0])
  const look = usePreviewState(path)
  const strip = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; time: number; moved: boolean } | null>(null)
  useEffect(() => {
    readClipNotifies(file).catch(error => writeLog('warning', 'character', messageOf(error)))
  }, [file])
  const duration = clip?.duration ?? look.duration
  const notifies = clip?.notifies ?? []
  const target = { model: path, file }

  const timeAt = (clientX: number) => {
    const box = strip.current?.getBoundingClientRect()
    if (!box || box.width <= 0 || duration <= 0) return 0
    return clamp(((clientX - box.left) / box.width) * duration, 0, duration)
  }
  const left = (time: number) => `${percentIn(time, 0, duration)}%`

  const add = async () => {
    const made = await runAction('character.addNotify', {
      ...target,
      time: look.at,
      name: t('character.actor.notifyDefault'),
    })
    const data = made.ok ? made.data : null
    if (isRecord(data) && typeof data.id === 'string') setPicked(data.id)
  }

  const grab = (id: string, event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setPicked(id)
    setDrag({ id, time: timeAt(event.clientX), moved: false })
  }
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag) setDrag({ ...drag, time: timeAt(event.clientX), moved: true })
  }
  // One action on release: the drag is one step of the history, as the band's are.
  const release = () => {
    if (drag?.moved) act('character.editNotify', { ...target, id: drag.id, time: drag.time })
    setDrag(null)
  }

  const chosen = notifies.find(one => one.id === picked) ?? null
  return (
    <div className="border-border bg-panel flex flex-col gap-1 border-t px-2 py-1">
      <NotifyHead waiting={previewWaitsOn(true, duration)} onAdd={() => void add()} />
      <div
        ref={strip}
        role="group"
        aria-label={t('character.notifies.track')}
        className="bg-surface border-border relative h-7 rounded-sm border"
        onPointerDown={event =>
          act('character.transport', { model: path, play: false, at: timeAt(event.clientX) })
        }
      >
        <div
          className="bg-accent pointer-events-none absolute inset-y-0 w-px"
          style={{ left: left(look.at) }}
        />
        {notifies.map(notify => {
          const at = drag?.id === notify.id ? drag.time : notify.time
          return (
            <button
              key={notify.id}
              type="button"
              {...HINT_BOTTOM(t('character.notifies.flagHint'))}
              className={
                notify.id === picked
                  ? 'text-tiny bg-accent-soft text-text absolute inset-y-0.5 -translate-x-px truncate rounded-r-sm border-l-2 border-current px-1'
                  : 'text-tiny bg-elevated text-muted absolute inset-y-0.5 -translate-x-px truncate rounded-r-sm border-l-2 border-current px-1'
              }
              style={{ left: left(at), maxWidth: '40%' }}
              onPointerDown={event => grab(notify.id, event)}
              onPointerMove={move}
              onPointerUp={release}
            >
              {notify.name}
            </button>
          )
        })}
      </div>
      {chosen && <NotifyFields path={path} file={file} notify={chosen} duration={duration} />}
    </div>
  )
}

function NotifyFields({
  path,
  file,
  notify,
  duration,
}: {
  path: string
  file: string
  notify: { id: string; name: string; time: number }
  duration: number
}) {
  const { t } = useTranslation()
  const target = { model: path, file, id: notify.id }
  const name = useCommittedText(notify.name, value =>
    value ? act('character.editNotify', { ...target, name: value }) : undefined,
  )
  return (
    <div className="grid grid-cols-2 gap-x-3">
      <PropertyLine
        label={t('character.actor.notify')}
        root="label"
        hint={HINT_TOP(t('character.actor.notifyHint'))}
        actions={
          <ToolButton
            icon={mdiDeleteOutline}
            label={t('character.actor.removeNotify')}
            description={t('character.notifies.removeHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            onClick={() => act('character.removeNotify', { model: path, file, ids: [notify.id] })}
          />
        }
      >
        <Input type="text" className="flex-1" {...name} />
      </PropertyLine>
      <NumberField
        label={t('character.actor.notifyAt')}
        hint={HINT_TOP(t('character.actor.notifyAtHint'))}
        value={notify.time}
        min={0}
        max={duration}
        step={STEP}
        onChange={time => act('character.editNotify', { ...target, time })}
      />
    </div>
  )
}
