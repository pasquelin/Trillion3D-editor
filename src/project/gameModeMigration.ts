import { isRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { sameValues } from '@/helpers/objects'
import { inBatches } from '@shared/collections'
import { gameModeFrom, gameModeOf, LIFTED_FIELDS, valueIn, withoutSame } from '@/model/gameMode'
import { upgradedScene } from '@/model/levelUpgrade'
import { readDocument } from '@/model/documentNames'
import { laidAsAvatars, LEVEL_VERSION, LevelSettings } from '@/model/level'
import type { Project } from '@/model/project'
import { writeJson, type FileSystem } from '@/vfs/types'
import { sayPartsLost, scenePathsIn, settlementStopped, withGame } from './gameSettlement'
import { READ_AT_ONCE } from './storedPaths'

/**
 * A scene read: its file under the names it holds now (`file`, `readDocument`), and as this
 * version reads it (`raw`) — its own arm and body settings no part took dropped (`dropped`).
 */
type Scene = {
  path: string
  file: unknown
  raw: Record<string, unknown>
  settings: LevelSettings
  dropped: string[]
}

/**
 * A project without a game mode — one of before game modes, or one a template has just laid —,
 * given its own: its start scene's (`gameModeFrom`), and each scene left with only what plays
 * differently (`withoutSame`), so the game plays every one as before. Done in three steps,
 * each leaving the project playing as before if the next one fails: every scene first writes out
 * what it played (true whatever the project says), then the manifest takes its game mode, then
 * each scene drops what the project now says. A folder refusing a write opens as it stands, and
 * the next opening tries again. Only those fields are written: whatever else a file holds stays.
 * Answers too the scenes whose file it lifted from a version laid before avatars (`lifted`,
 * `laidAsAvatars`): written at this one, they are still laid as before avatars (`settleAvatars`).
 */
export async function settleGameMode(
  fs: FileSystem,
  manifest: string,
  project: Project,
): Promise<{ project: Project; lifted: string[] }> {
  if (project.game) return { project, lifted: [] }
  try {
    const scenes = await scenesOf(fs)
    const lifted = scenes
      .filter(scene => !isRecord(scene.file) || !laidAsAvatars(scene.file.version))
      .map(scene => scene.path)
    const start = scenes.find(scene => scene.path === project.startLevel)
    const game = start ? gameModeFrom(start.settings) : {}
    // What each scene played, written before game modes: no mode first person, no interface none.
    const filled = scenes.map(scene => {
      const { player, gui } = gameModeOf(undefined, scene.settings)
      return { scene, played: { ...scene.settings, player, gui: [...gui] } }
    })
    await inBatches(filled, READ_AT_ONCE, async ({ scene, played }) => {
      await rewrite(fs, scene, played)
      sayPartsLost('project.log.scenePartsDropped', { scene: scene.path }, scene.dropped)
    })
    const moded = await withGame(fs, manifest, project, game)
    await inBatches(filled, READ_AT_ONCE, ({ scene, played }) =>
      rewrite(fs, scene, withoutSame(played, game)),
    )
    return { project: moded, lifted }
  } catch (error) {
    // Given back without a game mode, every scene plays as before.
    const stopped = await settlementStopped(
      fs,
      manifest,
      project,
      'project.log.gameModeStuck',
      error,
    )
    return { project: stopped, lifted: [] }
  }
}

/**
 * Every scene of the project the editor can read, the trash and the editor's dotted folders left
 * out. One it cannot read keeps its file untouched: opening it says why.
 */
async function scenesOf(fs: FileSystem): Promise<Scene[]> {
  const read = await inBatches(await scenePathsIn(fs), READ_AT_ONCE, async path => {
    // Under its names now, as the upgrade speaks them: a step reading an old name would lose what
    // it holds, and the scene is written at this version, never upgraded again.
    const file = await orElse(readDocument(fs, path), null)
    // As this version reads it: a scene of before the character's fields holds them by name. Its
    // project has no game mode yet: it plays its own mode, else first person.
    const { level: raw, dropped } = upgradedScene(file)
    if (!isRecord(raw)) return null
    const settings = LevelSettings.safeParse(raw.settings)
    return settings.success ? { path, file, raw, settings: settings.data, dropped } : null
  })
  return read.filter(scene => scene !== null)
}

/** The scene's file with the game mode's fields as `target` has them, and nothing else changed. */
async function rewrite(fs: FileSystem, scene: Scene, target: LevelSettings): Promise<void> {
  const settings = isRecord(scene.raw.settings) ? { ...scene.raw.settings } : {}
  const player = isRecord(settings.player) ? { ...settings.player } : {}
  for (const field of LIFTED_FIELDS) {
    const value = valueIn(target, field)
    const holder: Record<string, unknown> = field === 'gui' ? settings : player
    if (value === undefined) delete holder[field]
    else holder[field] = value
  }
  settings.player = player
  // Written out or lifted, it is read as this version reads a scene from now on: a file of an
  // earlier version is written though it plays the same, or its next reading would read it old.
  const next = { ...scene.raw, version: LEVEL_VERSION, settings }
  if (sameValues(next, scene.file)) return
  await writeJson(fs, scene.path, next)
  scene.raw = next
  scene.file = next
}
