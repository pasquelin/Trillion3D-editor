import { create } from 'zustand'
import { noteMotionFileWritten } from '@/features/animation/motionFiles'
import { newId } from '@/helpers/ids'
import type { MotionNotify } from '@/runtime/animation/motion'
import { readMotion, withNotifies } from '@/runtime/animation/motionGlb'
import { projectFs } from '@/stores/project'
import { clamp } from '@shared/numeric'
import { pushCharacterStep } from './profileEdits'
import { inSourceTurn } from './sourceFile'
import { sameValues } from '@/helpers/objects'

/**
 * The notifies of a motion — events at a time of a clip — kept in the motion's own file
 * (`motionGlb.ts`), so every character playing the clip sends them to the scripts. Each edit is
 * written at once and is a step of the Animation mode's history (`pushCharacterStep`): ⌘Z writes
 * the file back as it was, as a transaction buffer restores an animation asset.
 */

/** A clip of a motion file: its length and its notifies, as the tab's timeline shows them. */
export type ClipNotifies = { duration: number; notifies: readonly MotionNotify[] }

/** Each motion file's clips, as last read or written: what the timeline draws. */
export const useMotionNotifies = create<{ byFile: Readonly<Record<string, ClipNotifies[]>> }>(
  () => ({ byFile: {} }),
)

const put = (path: string, clips: ClipNotifies[]) =>
  useMotionNotifies.setState(state => ({ byFile: { ...state.byFile, [path]: clips } }))

// A file's reads and writes take its turn as a source (`inSourceTurn`): an undo never lands before
// its edit, and an image or a material saved into the same file at once is not lost.

/** The file's clips and their notifies, read from the project once its writes have landed. */
export function readClipNotifies(path: string): Promise<ClipNotifies[]> {
  return inSourceTurn(path, async () => {
    const fs = projectFs()
    if ((await fs.stat(path))?.kind !== 'file')
      throw new Error(`No motion file at ${path} (character.preview lists the project's)`)
    const clips = readMotion(await fs.read(path)).clips.map(clip => ({
      duration: clip.duration,
      notifies: clip.notifies ?? [],
    }))
    put(path, clips)
    return clips
  })
}

function write(path: string, clip: number, notifies: readonly MotionNotify[]): Promise<void> {
  const held = useMotionNotifies.getState().byFile[path]
  if (held)
    put(
      path,
      held.map((one, at) => (at === clip ? { ...one, notifies } : one)),
    )
  const fs = projectFs()
  return inSourceTurn(path, async () => {
    await fs.write(path, withNotifies(await fs.read(path), clip, notifies))
    // The models playing the clip read it again, its notifies with it.
    noteMotionFileWritten(path)
  })
}

/** Where a notify lands: inside the clip, on a millisecond. */
const timeIn = (time: number, duration: number) =>
  Math.round(clamp(time, 0, duration) * 1000) / 1000

export type NotifyTarget = { model: string; file: string; clip: number }

/**
 * One edit of a clip's notifies: `change` maps the list to the next, which is written and pushed
 * on the model's tab history. Refused when the list does not change.
 */
async function edit(
  target: NotifyTarget,
  label: string,
  change: (notifies: readonly MotionNotify[], duration: number) => MotionNotify[],
): Promise<void> {
  const clips = await readClipNotifies(target.file)
  const held = clips[target.clip]
  if (!held) throw new Error(`${target.file} holds no clip ${target.clip + 1}`)
  const before = held.notifies
  const after = change(before, held.duration).sort((a, b) => a.time - b.time)
  if (sameValues(after, before)) return
  let written = Promise.resolve()
  pushCharacterStep(target.model, `${label}:${target.file}`, {
    apply: () => void (written = write(target.file, target.clip, after)),
    revert: () => void write(target.file, target.clip, before),
  })
  await written
}

/** Answers the new notify's id. */
export async function addNotify(target: NotifyTarget, time: number, name: string) {
  const id = newId()
  await edit(target, 'notifyAdd', (notifies, duration) => [
    ...notifies,
    { id, name, time: timeIn(time, duration) },
  ])
  return id
}

export function editNotify(
  target: NotifyTarget,
  id: string,
  change: { time?: number; name?: string },
) {
  return edit(target, 'notifyEdit', (notifies, duration) => {
    if (!notifies.some(one => one.id === id))
      throw new Error(`No notify ${id} on this clip (character.listNotifies)`)
    return notifies.map(one =>
      one.id === id
        ? {
            ...one,
            name: change.name ?? one.name,
            time: change.time === undefined ? one.time : timeIn(change.time, duration),
          }
        : one,
    )
  })
}

export function removeNotifies(target: NotifyTarget, ids: readonly string[]) {
  const gone = new Set(ids)
  return edit(target, 'notifyRemove', notifies => notifies.filter(one => !gone.has(one.id)))
}
