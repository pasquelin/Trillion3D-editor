import { audioDataOf, frameCount, type AudioData } from '@/engines/audio/audioData'
import { readWav } from '@/engines/audio/wavRead'
import { decodeSoundBytes } from '@/helpers/audioDecode'
import { urlPath } from '@/features/export/layout'
import { fetchBytes } from '../assetRead'

/**
 * The page's decoded sounds: one decoder and one cache for everything that plays or edits a
 * sound file — the viewport's real-time audio, a sequence's preview, the play mode, the exported
 * game, the take editor. Keyed by URL, whose query carries the file's revision in the editor
 * (`projectUrl`): a file written again, by « Appliquer » or by a file replaced, is another URL,
 * decoded once more, and the version before it is let go.
 */

type Held = {
  url: string
  /**
   * The samples, as `decodeSoundBytes` reads them: what a take edits and a save writes, played or
   * not. Until a buffer made of them holds them instead: then copied out per ask.
   */
  data: Promise<AudioData> | null
  buffer: Promise<AudioBuffer> | null
  /** How long it plays, measured with neither held: a sound only placed weighs a number. */
  seconds: Promise<number> | null
}

/** One entry per file, by its URL (or project path) without the revision. */
const held = new Map<string, Held>()

/** The buffers decoded straight for their context, at its rate: heard, and no take's samples. */
const atContextRate = new WeakSet<AudioBuffer>()

const fileOf = (url: string): string => url.split('?')[0] ?? url

/** The entry of this version of the file, the one of an older version let go. */
function entryOf(url: string): Held {
  const file = fileOf(url)
  const known = held.get(file)
  if (known?.url === url) return known
  const entry: Held = { url, data: null, buffer: null, seconds: null }
  held.set(file, entry)
  return entry
}

/** A sound that could not be read or decoded is asked again next time, not kept as a failure. */
function forgetOnFailure<T>(url: string, entry: Held, asked: Promise<T>): Promise<T> {
  asked.catch(() => {
    if (held.get(fileOf(url)) === entry) held.delete(fileOf(url))
  })
  return asked
}

/**
 * A sound file's samples, decoded once per version of it. `read` gives its bytes where the caller
 * holds them itself (the editor's project files); the URL is fetched otherwise.
 */
export function soundData(
  url: string,
  read: () => Promise<Uint8Array> = () => fetchBytes(url),
): Promise<AudioData> {
  const entry = entryOf(url)
  const decoded = (): Promise<AudioData> => {
    entry.data ??= forgetOnFailure(url, entry, read().then(decodeSoundBytes))
    return entry.data
  }
  if (!entry.buffer) return decoded()
  // A sound played already is held by its buffer alone: a copy kept beside it would double it. One
  // at the context's rate is read anew: a save must not hang on whether it was played first.
  return entry.buffer.then(buffer => (atContextRate.has(buffer) ? decoded() : audioDataOf(buffer)))
}

const secondsOf = (data: AudioData): number => frameCount(data) / data.sampleRate

/**
 * How long a sound file plays, in seconds: off what is held of it, or decoded once for the number
 * alone, the samples let go — a sound placed on a track may never be played.
 */
export function soundDuration(
  url: string,
  read: () => Promise<Uint8Array> = () => fetchBytes(url),
): Promise<number> {
  const entry = entryOf(url)
  if (entry.data) return entry.data.then(secondsOf)
  const measured = async (): Promise<number> => {
    const buffer = await entry.buffer
    return buffer && !atContextRate.has(buffer)
      ? buffer.duration
      : secondsOf(await decodeSoundBytes(await read()))
  }
  entry.seconds ??= forgetOnFailure(url, entry, measured())
  return entry.seconds
}

/** How many times the page was told each sound file changed, by project path. */
const versions = new Map<string, number>()
/** How many times it let go of them all: never counted back, or a holder would keep the old one. */
let letGo = 0

/**
 * A sound file changed — written by « Appliquer », replaced, its edits thrown away: what holds it
 * by path (a sequence's buffer) reads it anew, and so do its samples here, whatever URL asked for
 * them — a write the revision did not count included.
 */
export function forgetSound(path: string): void {
  versions.set(path, soundVersion(path) + 1)
  const tail = `/${urlPath(path)}`
  for (const key of [...held.keys()]) if (key === path || key.endsWith(tail)) held.delete(key)
}

/**
 * Another project opened: its files are other files, whatever their paths and revisions, and the
 * last one's sounds are let go — what holds one by path reads it anew.
 */
export function forgetAllSounds(): void {
  held.clear()
  letGo += 1
}

export const soundVersion = (path: string): number => letGo + (versions.get(path) ?? 0)

function bufferOf(data: AudioData, context: BaseAudioContext): AudioBuffer {
  const buffer = context.createBuffer(
    data.channels.length,
    Math.max(1, frameCount(data)),
    data.sampleRate,
  )
  data.channels.forEach((samples, channel) => buffer.getChannelData(channel).set(samples))
  return buffer
}

/**
 * A file nothing asked the samples of, decoded straight for `context`: through plain arrays it
 * would be three copies at the peak and two resamplings. A WAV is read at its own rate, the one
 * its take is applied at (`readWav`).
 */
async function decodedFor(url: string, context: BaseAudioContext): Promise<AudioBuffer> {
  const bytes = await fetchBytes(url)
  const wav = readWav(bytes)
  if (wav) return bufferOf(wav, context)
  const buffer = await context.decodeAudioData(bytes.buffer)
  atContextRate.add(buffer)
  return buffer
}

/** A sound file as `context` plays it, decoded once per version of it. */
export function soundBuffer(url: string, context: BaseAudioContext): Promise<AudioBuffer> {
  const entry = entryOf(url)
  const made = async (): Promise<AudioBuffer> => {
    const buffer = entry.data ? bufferOf(await entry.data, context) : await decodedFor(url, context)
    // Held once: the samples are the buffer's from here, read back out if an editor asks.
    entry.data = null
    return buffer
  }
  entry.buffer ??= forgetOnFailure(url, entry, made())
  return entry.buffer
}
