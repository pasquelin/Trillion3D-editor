import { useEffect, useState } from 'react'
import type { RenderedAudio } from '@/engines/audio/audioRender'
import { durationOf } from '@/engines/audio/audioData'
import type { TakeEdit } from '@/engines/audio/edits'
import { audioEdits } from '@/features/audio/audioEdits'
import { fileRevision, useProjectStore } from '@/stores/project'
import { useAudioRenderer } from './useAudioRenderer'

type RenderAnswer = {
  rendered: RenderedAudio | null
  unreadable: boolean
}

type Options = {
  /** The sound file of the project the take is. */
  path: string
  take: TakeEdit
}

/**
 * AI Desktop Studio's `useRenderedTake`, for a take that is a file: the file decoded once per
 * version of it, handed to the render worker, and the chain replayed over its kept stretch on
 * every change of the chain or the bounds. No write-back: the file is the take.
 */
export function useRenderedTake({ path, take }: Options): RenderAnswer {
  const renderer = useAudioRenderer()
  // Read again once the file is written — « Appliquer » rewrote it under the tab.
  const revision = useProjectStore(() => fileRevision(path))
  const key = `${path}#${revision}`
  const [loaded, setLoaded] = useState<{ key: string; ok: boolean; duration: number } | null>(null)
  const [output, setOutput] = useState<{
    key: string
    bypassed: boolean
    audio: RenderedAudio | null
  } | null>(null)

  useEffect(() => {
    let live = true
    const load = async (): Promise<void> => {
      try {
        const source = await audioEdits.source(path)
        if (!live) return
        // A copy: the worker takes the buffers it is handed, and the actions read these.
        renderer.load({
          sampleRate: source.sampleRate,
          channels: source.channels.map(channel => channel.slice()),
        })
        setLoaded({ key, ok: true, duration: durationOf(source) })
      } catch {
        if (live) setLoaded({ key, ok: false, duration: 0 })
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [key, path, renderer])

  const settled = loaded?.key === key ? loaded : null
  const inPoint = take.bounds?.inPoint ?? 0
  const duration = take.bounds?.duration ?? settled?.duration ?? 0
  const { edits, bypassed } = take.chain
  useEffect(() => {
    if (settled?.ok !== true) return
    let live = true
    const render = async (): Promise<void> => {
      const audio = await renderer.render(bypassed ? [] : edits, inPoint, duration)
      if (live) setOutput({ key, bypassed, audio })
    }
    void render()
    return () => {
      live = false
    }
  }, [renderer, settled, key, inPoint, duration, edits, bypassed])

  const answered = output?.key === key ? output : null
  return {
    rendered: answered?.audio ?? null,
    unreadable: settled?.ok === false || answered?.audio === null,
  }
}
