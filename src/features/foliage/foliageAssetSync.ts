import { messageOf } from '@shared/guards'
import { holdReread } from '@/features/document/documentKinds'
import { keyedQueue } from '@/helpers/keyedQueue'
import type { Level } from '@/model/level'
import {
  foliageTypeAssetText,
  isFoliageTypePath,
  parseFoliageTypeAsset,
  type SharedSettings,
} from '@/model/foliageAsset'
import { adoptFoliageAsset, foliageOf } from '@/model/foliageEdits'
import { writeLog } from '@/stores/editor'
import { levelDocumentState, rebaseLevel, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { onFileChange, projectFs } from '@/stores/project'
import { readText } from '@/vfs/types'

/**
 * The scene's copies of its FoliageType assets, kept in step with their files, the palette
 * editing the asset itself: when a scene opens, each linked type takes what its file holds
 * now — another scene may have changed it — without an undo step, the scene having opened so;
 * when a linked type's settings change in the scene, by an edit or an undo, its file is written
 * again at once. A linked file written by anyone else (an agent's `files.write`, a restore) is
 * taken in the same way, and a moved one keeps being written where the scene now points. What a
 * file gives is taken under the scene's history (`rebaseLevel`): no undo of a step made before
 * it brings the older settings back, nor writes them over the file.
 */

/**
 * What each file is known to hold, read or written here — written once the write landed: a write
 * that would repeat it is skipped, and a file not read yet is never written over — the scene's
 * copy may be the old one.
 */
const known = new Map<string, string>()

/** Two quick edits each write their file: the later one must land last. */
const inTurn = keyedQueue()

/** An action read or wrote an asset: the scene's copy and the file agree. */
export function noteFoliageAsset(path: string, settings: SharedSettings): void {
  known.set(path, foliageTypeAssetText(settings))
}

export function startFoliageAssetSync(): () => void {
  let serial = 0

  /**
   * The text last queued for each file, until it lands or is refused: what the file holds once
   * its writes are done. A refused one leaves `known` as it was, so the next change writes again.
   */
  const queued = new Map<string, { text: string }>()

  const linked = (level: Level) =>
    foliageOf(level).types.filter(
      (type): type is typeof type & { asset: string } => type.asset !== undefined,
    )

  /** What `path` holds now, given to the open scene's types linked to it. */
  const adopt = async (path: string, mine: number) => {
    // An edit's write is still to land and wins: nothing the file holds now would be kept.
    if (queued.has(path)) return
    const before = known.get(path)
    let settings: SharedSettings
    try {
      settings = parseFoliageTypeAsset(await readText(projectFs(), path))
    } catch (error) {
      writeLog('warning', 'foliage', `${path}: ${messageOf(error)}`)
      return
    }
    // Another scene opened, or an edit's write landed or was queued during the read: that write
    // comes next and wins.
    if (mine !== serial || known.get(path) !== before || queued.has(path)) return
    // What the scene holds already — its own write heard back —: taken in, every step would carry
    // it (`rebaseLevel`) and ⌘Z could no longer take back the edit that wrote it.
    const text = foliageTypeAssetText(settings)
    if (text === before) return
    known.set(path, text)
    // The scene's, a model or an avatar brought in front during the read or not.
    rebaseLevel(path, level => adoptFoliageAsset(level, path, settings), SCENE_DOCUMENT)
  }

  const refresh = async (level: Level, mine: number) => {
    const paths = new Set(linked(level).map(type => type.asset))
    await Promise.all([...paths].map(path => adopt(path, mine)))
  }

  /**
   * A type whose file moved points at its new path (`files.move` rewrote the scene): what the old
   * one was known to hold is the new one's, a copy, so the next edit is written there.
   */
  const follow = (level: Level, previous: Level) => {
    const was = new Map(foliageOf(previous).types.map(type => [type.id, type.asset]))
    for (const type of linked(level)) {
      const from = was.get(type.id)
      const held = from === undefined ? undefined : known.get(from)
      if (from !== type.asset && held !== undefined && !known.has(type.asset))
        known.set(type.asset, held)
    }
  }

  const write = (level: Level) => {
    for (const type of linked(level)) {
      const path = type.asset
      const held = queued.get(path)?.text ?? known.get(path)
      if (held === undefined) continue
      const text = foliageTypeAssetText(type)
      if (held === text) continue
      const turn = { text }
      queued.set(path, turn)
      const mine = serial
      // The project edited now, whichever is open when its turn comes.
      const fs = projectFs()
      void inTurn(path, async () => {
        // A later edit waits behind this one and lands last anyway: a scrub writes what it reached,
        // not each step. Cleared by another scene, it is this edit that still has to land.
        const latest = queued.get(path)
        if (latest && latest !== turn) return
        try {
          await fs.write(path, text)
          // This scene's file only: another opened since starts from its own read.
          if (mine === serial) known.set(path, text)
        } finally {
          if (queued.get(path) === turn) queued.delete(path)
        }
      }).catch(error => writeLog('warning', 'foliage', `${path}: ${messageOf(error)}`))
    }
  }

  let { path, opening } = useLevelStore.getState()
  const opened = useLevelStore.getState().level
  if (opened) void refresh(opened, ++serial)
  const stopLevel = useLevelStore.subscribe((state, previous) => {
    // A model open as a scene holds no foliage: the scene's is followed alone, as it was left.
    if (state.document !== SCENE_DOCUMENT) return
    // At its own path too, the open scene read again: its file may hold an older copy of a linked
    // type than the asset does, and that is no edit to write over the asset.
    if (state.path !== path || state.opening !== opening) {
      path = state.path
      opening = state.opening
      known.clear()
      queued.clear()
      if (state.level) void refresh(state.level, ++serial)
      return
    }
    if (previous.document !== SCENE_DOCUMENT) return
    if (!state.level || state.level.foliage === previous.level?.foliage) return
    if (previous.level) follow(state.level, previous.level)
    write(state.level)
  })
  // Read in its turn, after the writes queued here: an echo of one of them then reads as known.
  const stopFiles = onFileChange(change => {
    // The scene's types, a model or an avatar edited in front of it or not.
    const level = levelDocumentState(SCENE_DOCUMENT)?.level
    if (change.kind !== 'write' || !isFoliageTypePath(change.path) || !level) return
    if (!linked(level).some(type => type.asset === change.path)) return
    const mine = serial
    // Whoever wrote it reads the scene next: `files.write` answers once the scene took it in. No
    // turn of this queue runs that action, so its answer cannot wait for itself.
    holdReread(
      change.path,
      inTurn(change.path, () => adopt(change.path, mine)),
    )
  })
  return () => {
    stopLevel()
    stopFiles()
  }
}
