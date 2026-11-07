import { mdiEqualizer, mdiMusicNoteOutline, mdiPause, mdiPlay } from '@mdi/js'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SECOND } from '@shared/domain/time'
import { EmptyState } from '@/components/EmptyState'
import { MonitorFrame } from '@/components/MonitorFrame'
import { TOOLBAR_LABEL } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { act } from '@/core/actions/registry'
import { durationOf } from '@/engines/audio/audioData'
import { listenTo, stopListening, tapOf } from '@/engines/audio/audioTap'
import { clampRegion, type Region, type TakeChain } from '@/engines/audio/edits'
import { formatDuration } from '@/engines/timeline/timecode'
import { cn } from '@/helpers/cn'
import { useRenderedTake } from '@/hooks/useRenderedTake'
import { useWaveSurfer } from '@/hooks/useWaveSurfer'
import { extname } from '@/vfs/types'
import { audioEdits, useAudioEdits } from '../../audioEdits'
import { OutputMeter } from '../OutputMeter'
import { SpectrumBand } from '../SpectrumBand'
import { AUDIO_TOOLS, isAudioTool, type AudioToolId } from './audioTools'

export type TakeEditorProps = { path: string }

/** What each tool of the bar runs: the action an agent calls for it, and what it is handed. */
const TOOL_ACTIONS: Record<AudioToolId, { action: string; input?: object }> = {
  crop: { action: 'audio.crop' },
  fadeIn: { action: 'audio.fade', input: { edge: 'in' } },
  fadeOut: { action: 'audio.fade', input: { edge: 'out' } },
  normalize: { action: 'audio.normalize' },
  trimSilence: { action: 'audio.trimSilence' },
  compare: { action: 'audio.compare' },
  apply: { action: 'audio.apply' },
  saveAs: { action: 'audio.saveAs' },
}

/**
 * One sound file, edited — AI Desktop Studio's take editor, the take being the file itself.
 *
 * Nothing is written to disk until "apply" or "save as". A sound tool appends a step to the
 * chain, and what is heard is the chain replayed over the kept stretch of the decoded file — that
 * is what makes undo free and A/B a boolean rather than a second copy of the audio. The two tools
 * that CUT append nothing: they move the take's bounds, one step of the same history.
 */
export function TakeEditor({ path }: TakeEditorProps) {
  const { t } = useTranslation()
  // State rather than a ref, because the surface below is mounted only once a take is loaded:
  // a ref read on the first render is null and never announces its own arrival.
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  /** ADS's « Spectre », folded away to start with: the third reading of one panel. */
  const [spectrum, setSpectrum] = useState(false)

  const take = useAudioEdits(state => state.entries[path]?.take ?? audioEdits.takeOf(path))
  const chain = take.chain
  const { rendered, unreadable } = useRenderedTake({ path, take })

  const onRegionChange = (region: Region | null): void => {
    if (region) act('audio.select', { path, from: region.from / SECOND, to: region.to / SECOND })
  }

  const player = useWaveSurfer({
    container: surface,
    rendered,
    owner: `audio:${path}`,
    onRegionChange,
  })

  // The meter listens where wavesurfer plays, from the first press of play: the press is the
  // gesture the output needs to start, and the element only exists once a take is drawn.
  const [listened, setListened] = useState<HTMLMediaElement | null>(null)
  useEffect(() => () => stopListening(listened), [listened])
  const tap = useCallback(() => tapOf(listened), [listened])

  const toggle = (): void => {
    const media = player.media()
    if (media && listenTo(media)) setListened(media)
    player.toggle()
  }

  // What the tools will act on, and what the bar says they will: read through one clamp.
  const region = rendered && chain.region ? clampRegion(chain.region, rendered.data) : null
  const writable = extname(path).toLowerCase() === '.wav'

  const onTool = (id: string): void => {
    if (id === 'transport') return toggle()
    if (id === 'spectrum') return setSpectrum(open => !open)
    if (!isAudioTool(id) || (id === 'apply' && !writable)) return
    const { action, input } = TOOL_ACTIONS[id]
    act(action, { path, ...input }, 'ui')
  }

  if (unreadable) {
    return (
      <MonitorFrame role={t('audio.fileRole')} toolbar={null}>
        <EmptyState icon={mdiMusicNoteOutline} message={t('audio.unreadable')} />
      </MonitorFrame>
    )
  }

  return (
    <MonitorFrame
      role={t('audio.fileRole')}
      toolbar={takeToolbar({ player, chain, region, rendered, spectrum, writable, onTool }, t)}
    >
      {/* The meter beside the wave rather than over it, as ADS's programme monitor lays it: the
          wave is dragged on, and a surface one drags on has no room for a strip only read. */}
      <div className="absolute inset-0 flex flex-col">
        <div className="flex min-h-0 flex-1 gap-(--sc-gutter)">
          <div className="relative h-full min-w-0 flex-1">
            {/* `sc-wave` paints the selection's edges in the accent, from `index-extras.css`:
                they live in wavesurfer's shadow tree, where only `::part` reaches them. */}
            <div ref={setSurface} className="sc-wave absolute inset-0" />
            {!rendered && (
              <EmptyState icon={mdiMusicNoteOutline} message={t('collection.loading')} />
            )}
          </div>
          <OutputMeter tap={tap} playing={player.playing} />
        </div>
        {spectrum && <SpectrumBand tap={tap} playing={player.playing} />}
      </div>
    </MonitorFrame>
  )
}

type TakeToolbarProps = {
  player: ReturnType<typeof useWaveSurfer>
  chain: TakeChain
  region: Region | null
  rendered: ReturnType<typeof useRenderedTake>['rendered']
  spectrum: boolean
  writable: boolean
  onTool: (id: string) => void
}

function takeToolbar(
  { player, chain, region, rendered, spectrum, writable, onTool }: TakeToolbarProps,
  t: ReturnType<typeof useTranslation>['t'],
) {
  const transport = player.playing
    ? { id: 'transport', labelKey: 'transport.pause', icon: mdiPause }
    : { id: 'transport', labelKey: 'transport.play', icon: mdiPlay }
  // A compressed file cannot be written back over: « Appliquer » says so rather than vanishing.
  const tools: ToolbarItem[] = AUDIO_TOOLS.map(tool =>
    tool.id === 'apply' && !writable
      ? { ...tool, disabled: true, descriptionKey: 'audioTools.applyCompressedHint' }
      : tool,
  )
  return (
    <Toolbar
      orientation="horizontal"
      tools={[
        transport,
        ...tools,
        {
          id: 'spectrum',
          labelKey: 'transport.spectrum',
          descriptionKey: 'transport.spectrumHint',
          icon: mdiEqualizer,
          pressed: spectrum,
          separatorBefore: true,
        },
      ]}
      activeTool={chain.bypassed ? 'compare' : undefined}
      onTool={onTool}
      extras={takeToolbarStatus({ player, region, rendered }, t)}
    />
  )
}

function takeToolbarStatus(
  { player, region, rendered }: Pick<TakeToolbarProps, 'player' | 'region' | 'rendered'>,
  t: ReturnType<typeof useTranslation>['t'],
) {
  const selection = region
    ? t('audio.selection', { from: formatDuration(region.from), to: formatDuration(region.to) })
    : t('audio.noSelection')
  const duration = rendered ? ` / ${formatDuration(durationOf(rendered.data))}` : ''
  return (
    <>
      <span className={TOOLBAR_LABEL}>{selection}</span>
      <span className={cn(TOOLBAR_LABEL, 'font-mono')}>
        {formatDuration(player.currentTime)}
        {duration}
      </span>
    </>
  )
}
