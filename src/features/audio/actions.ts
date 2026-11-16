import { z } from 'zod'
import { SECOND, type Us } from '@shared/domain/time'
import { defineAction, ofModule, type ActionDef } from '@/core/actions/registry'
import { durationOf, DEFAULT_TARGET_LUFS, silentBounds } from '@/engines/audio/audioData'
import {
  boundsOf,
  clampRegion,
  cropBounds,
  pushEdit,
  replayEdits,
  trimTo,
  withChain,
} from '@/engines/audio/edits'
import { encodeWav } from '@/engines/audio/wav'
import { freePath, splitName } from '@/features/content/fileOps'
import { frontPathOf, openDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { AUDIO_EXTENSIONS, isSoundPath, safeFileName } from '@/model/project'
import { onDisk } from '@/project/fileOps'
import { folderFor } from '@/project/roleFolders'
import { noProject, projectFs } from '@/stores/project'
import { basename, extname, joinPath, normalizePath } from '@/vfs/types'
import { audioEdits } from './audioEdits'

/**
 * AI Desktop Studio's take editor as agents drive it, for a sound file of the project: each tool
 * of its bar (`TakeEditor/audioTools.ts`) is one action, the tab's buttons call them, and they run
 * with no tab at all. Nothing is written until `audio.apply` or `audio.saveAs`: what is heard is
 * the chain replayed over the stretch of the file that is kept.
 */

/** What a fade tool lays down when no region says otherwise — ADS's `DEFAULT_FADE`. */
const DEFAULT_FADE: Us = SECOND

/** The one format « Appliquer » can write back over: the take is rendered as a WAV. */
const WRITABLE = '.wav'

const PATH = z
  .string()
  .optional()
  .describe(
    `A sound file of the project (\`Audio/Wind.wav\`; ${AUDIO_EXTENSIONS.join(', ')}). Default: the sound whose tab is in front.`,
  )

const seconds = (time: Us) => time / SECOND
const us = (value: number): Us => Math.round(value * SECOND)

/** The file an action means: the one named, or the sound tab in front. */
function pathOf(path: string | undefined): string {
  const chosen = path ? normalizePath(path) : frontPathOf('audio')
  if (!chosen)
    throw new Error('No sound tab is in front: pass path (a sound file of the project, Audio/…)')
  if (!isSoundPath(chosen))
    throw new Error(`${chosen} is not a sound file (${AUDIO_EXTENSIONS.join(', ')})`)
  return chosen
}

/** The file read and held: a take an action can edit, its samples decoded. */
async function target(path: string | undefined) {
  const chosen = pathOf(path)
  const entry = await projectFs().stat(chosen)
  if (entry?.kind !== 'file') throw new Error(`No sound at ${chosen}`)
  const source = await audioEdits.source(chosen).catch((error: unknown) => {
    throw new Error(`${chosen} could not be decoded: ${String(error)}`)
  })
  audioEdits.hold(chosen)
  return { path: chosen, source, take: audioEdits.takeOf(chosen) }
}

type Held = Awaited<ReturnType<typeof target>>

/** What is heard: the chain over the kept stretch, or the stretch alone while A/B is on B. */
function heard({ source, take }: Held) {
  return replayEdits(source, take.chain.bypassed ? [] : take.chain.edits, boundsOf(take, source))
}

/** The region an action acts on: the one asked for, else the take's, clamped to what is heard. */
function regionOf(held: Held, from?: number, to?: number) {
  const data = heard(held).data
  const region = from !== undefined && to !== undefined ? { from: us(from), to: us(to) } : null
  const chosen = region ?? held.take.chain.region
  return chosen ? clampRegion(chosen, data) : null
}

/** What `audio.get` answers, and every edit after its step. */
function report(held: Held) {
  const take = audioEdits.takeOf(held.path)
  const bounds = boundsOf(take, held.source)
  const { data, shape } = replayEdits(held.source, take.chain.edits, bounds)
  const region = take.chain.region && clampRegion(take.chain.region, data)
  return {
    path: held.path,
    fileSeconds: seconds(durationOf(held.source)),
    sampleRate: held.source.sampleRate,
    channels: held.source.channels.length,
    kept: { fromSeconds: seconds(bounds.inPoint), seconds: seconds(bounds.duration) },
    edits: take.chain.edits.map(edit =>
      edit.kind === 'fade' ? { ...edit, length: seconds(edit.length) } : edit,
    ),
    fadeInSeconds: seconds(shape.fadeIn),
    fadeOutSeconds: seconds(shape.fadeOut),
    gainDb: shape.gain,
    region: region ? { from: seconds(region.from), to: seconds(region.to) } : null,
    comparing: take.chain.bypassed,
    unsaved: audioEdits.isDirty(held.path),
    writable: extname(held.path).toLowerCase() === WRITABLE,
  }
}

const withPath = <T extends z.ZodRawShape>(shape: T) => z.object({ path: PATH, ...shape })

/** The two cutting tools: the take's bounds narrowed to `[from, to)` of what is heard. */
function cut(held: Held, from: Us, to: Us): boolean {
  const slice = boundsOf(held.take, held.source)
  return audioEdits.run(held.path, trimTo(cropBounds(slice, from, to)))
}

async function edited(path: string | undefined, step: (held: Held) => void) {
  const held = await target(path)
  step(held)
  return report(held)
}

/** The take rendered as it would be written: the chain, whatever A/B is listening to. */
function rendered({ source, take }: Held): Uint8Array<ArrayBuffer> {
  return encodeWav(replayEdits(source, take.chain.edits, boundsOf(take, source)).data)
}

/** Every one of them the audio's: a take is heard, and edits a sound only the audio plays. */
export const AUDIO_ACTIONS: ActionDef[] = ofModule('audio', [
  defineAction({
    name: 'audio.open',
    title: 'actions.audio.open',
    description:
      'Opens a sound file of the project in its tab — the take editor of AI Desktop Studio: its waveform, the output meter, the tools (crop, fades, normalise, trim silence, A/B, apply, save as new). Returns what audio.get returns.',
    input: z.object({
      path: z.string().describe('A sound file of the project (`Audio/Wind.wav`)'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const held = await target(path)
      openDocument('audio', held.path)
      return report(held)
    },
  }),
  defineAction({
    name: 'audio.get',
    title: 'actions.audio.get',
    description:
      "Describes a sound as its take editor holds it: the file's length (seconds), sample rate, channels, the stretch kept (fromSeconds, seconds), the edit chain (fades in seconds, gains, normalise), the fades and gain it comes to, the selected region, whether A/B is on the source, whether there are unsaved edits, and whether audio.apply can write it back (a .wav only).",
    input: withPath({}),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => report(await target(path)),
  }),
  defineAction({
    name: 'audio.select',
    title: 'actions.audio.select',
    description:
      'Selects a region of the take, in seconds from the start of what is heard (after any crop) — what the crop and fade tools act on; a drag on the waveform does the same. Not an undo step.',
    input: withPath({
      from: z.number().min(0).describe('Seconds'),
      to: z.number().min(0).describe('Seconds, after from'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, from, to }) =>
      edited(path, held => {
        const region = regionOf(held, from, to)
        audioEdits.replace(held.path, withChain(held.take, { ...held.take.chain, region }))
      }),
  }),
  defineAction({
    name: 'audio.crop',
    title: 'actions.audio.crop',
    description:
      'Keeps only a stretch of the take — the region given (seconds from the start of what is heard), else the selected one. One undo step; nothing is written until audio.apply or audio.saveAs.',
    input: withPath({
      from: z.number().min(0).optional().describe('Seconds; with to'),
      to: z.number().min(0).optional().describe('Seconds; with from'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, from, to }) =>
      edited(path, held => {
        const region = regionOf(held, from, to)
        if (!region) throw new Error('Nothing to crop to: select a region (audio.select) first')
        cut(held, region.from, region.to)
      }),
  }),
  defineAction({
    name: 'audio.fade',
    title: 'actions.audio.fade',
    description:
      'Lays a fade on one end of the take: in rises from silence, out falls to it, over `seconds`, else over the selected region’s length, else one second. One undo step.',
    input: withPath({
      edge: z.enum(['in', 'out']),
      seconds: z.number().positive().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, edge, seconds: length }) =>
      edited(path, held => {
        const region = regionOf(held)
        const fade = length !== undefined ? us(length) : region ? region.to - region.from : null
        audioEdits.run(held.path, pushEdit({ kind: 'fade', edge, length: fade ?? DEFAULT_FADE }))
      }),
  }),
  defineAction({
    name: 'audio.normalize',
    title: 'actions.audio.normalize',
    description:
      'Brings the take’s level to a loudness (−14 LUFS by default, measured as RMS as AI Desktop Studio does). One undo step.',
    input: withPath({
      targetLufs: z.number().max(0).optional().describe('Default −14'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, targetLufs }) =>
      edited(path, held => {
        const target = targetLufs ?? DEFAULT_TARGET_LUFS
        audioEdits.run(held.path, pushEdit({ kind: 'normalize', targetLufs: target }))
      }),
  }),
  defineAction({
    name: 'audio.trimSilence',
    title: 'actions.audio.trimSilence',
    description:
      'Pulls the take in to what is not silence: the quiet stretches at its two ends (below −50 dB, 0.4 s or longer) are cut off. One undo step; nothing when there is none.',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path }) =>
      edited(path, held => {
        const { head, tail } = silentBounds(heard(held).data)
        if (tail > head) cut(held, head, tail)
      }),
  }),
  defineAction({
    name: 'audio.compare',
    title: 'actions.audio.compare',
    description:
      'A/B: hear the source rather than the edit chain, without undoing anything (`on` true), or the chain again (false); toggles without `on`. Not an undo step.',
    input: withPath({ on: z.boolean().optional() }),
    risk: 'edit',
    unavailable: noProject,
    run: ({ path, on }) =>
      edited(path, ({ path: at, take }) => {
        const bypassed = on ?? !take.chain.bypassed
        audioEdits.replace(at, withChain(take, { ...take.chain, bypassed }))
      }),
  }),
  defineAction({
    name: 'audio.apply',
    title: 'actions.audio.apply',
    description:
      'Writes the edited take over its own file — a .wav only (a compressed file cannot be written back: use audio.saveAs). The edit chain and its undo history are dropped, the file now holding them: this cannot be undone. Edits landing while it is written are written once more; still landing after that, they stay unsaved, for the next save. A take dropped meanwhile (its tab closed without saving) answers dropped.',
    input: withPath({}),
    risk: 'destructive',
    unavailable: noProject,
    run: async ({ path }) => {
      const held = await target(path)
      if (extname(held.path).toLowerCase() !== WRITABLE)
        throw new Error(`${held.path} is not a .wav and cannot be written back: use audio.saveAs`)
      // Rendered from the source decoded before the first write, the take as it stands then.
      const write = async () => {
        const version = audioEdits.versionOf(held.path)
        const take = audioEdits.takeOf(held.path)
        await projectFs().write(held.path, rendered({ ...held, take }))
        return version
      }
      // Written once more when edits land during the write, never more: a take still moving (a
      // slider dragged) stays modified, laid on the samples decoded before — the file holds part
      // of its chain now —, and the next save writes it whole. Dropped meanwhile (its tab closed
      // without saving), it stays dropped.
      let version = await write()
      if (audioEdits.held(held.path) && audioEdits.versionOf(held.path) !== version)
        version = await write()
      if (!audioEdits.held(held.path)) return { path: held.path, dropped: true }
      if (audioEdits.versionOf(held.path) === version) audioEdits.applied(held.path)
      else audioEdits.keepSource(held.path, held.source)
      return report(await target(held.path))
    },
  }),
  defineAction({
    name: 'audio.saveAs',
    title: 'actions.audio.saveAs',
    description:
      'Writes the edited take as a new .wav in the project’s sounds folder (`<name> (edited).wav` by default), leaving the source and its tab as they are. Returns the new path.',
    input: withPath({
      name: z.string().min(1).optional().describe('The new file’s name, without extension'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, name }) => {
      const held = await target(path)
      const stem = splitName(basename(held.path))[0]
      const chosen = safeFileName(name ?? i18n.t('audio.copyName', { name: stem }))
      const folder = await folderFor('audio')
      const written = await freePath(onDisk(projectFs()), joinPath(folder, `${chosen}${WRITABLE}`))
      await projectFs().write(written, rendered(held))
      return { path: written, source: held.path }
    },
  }),
  defineAction({
    name: 'audio.undo',
    title: 'actions.audio.undo',
    description: 'Undoes the last edit of a sound’s take (⌘Z in its tab).',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const held = await target(path)
      return { undone: audioEdits.undo(held.path), ...report(held) }
    },
  }),
  defineAction({
    name: 'audio.redo',
    title: 'actions.audio.redo',
    description: 'Redoes the last undone edit of a sound’s take (⇧⌘Z in its tab).',
    input: withPath({}),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const held = await target(path)
      return { redone: audioEdits.redo(held.path), ...report(held) }
    },
  }),
])
