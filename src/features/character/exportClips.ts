import { ANIMATION_GRAPH_EXTENSION } from '@shared/domain/animationGraph'
import { isUnder } from '@shared/domain/folder'
import { SEQUENCE_EXTENSION } from '@/model/sequence'
import { libraryPath } from '@/runtime/animation/modelClips'
import { decoder } from '@/vfs/types'
import { orElse } from '@shared/promises'
import { libraryClipBytes, libraryNames } from './motionLibrary'

/** What names a library clip: a graph's state, a script's call, a scene's model, a sequence's section. */
const NAMING = [ANIMATION_GRAPH_EXTENSION, '.js', '.scene.json', SEQUENCE_EXTENSION]

/**
 * The library clips a game names and does not carry itself — a graph's `bundled` source, a
 * script's `anim.play('Jump')` — fetched from the editor and laid beside the game
 * (`animations/<Name>/animation.glb`), where its player reads them as the editor does. A clip the
 * project holds as `Animations/<Name>.glb` is the project's: the game has it already.
 */
export async function libraryClipsFor(
  files: ReadonlyMap<string, Uint8Array>,
  game: string,
): Promise<Map<string, Uint8Array>> {
  const texts: string[] = []
  const held = new Set<string>()
  for (const [path, bytes] of files) {
    if (!isUnder(path, game)) continue
    const lower = path.toLowerCase()
    if (/\/animations\/[^/]+\.glb$/i.test(lower)) held.add(lower.split('/').pop() ?? '')
    if (NAMING.some(extension => lower.endsWith(extension))) texts.push(decoder.decode(bytes))
  }
  const named = (await libraryNames()).filter(
    name =>
      !held.has(`${name.toLowerCase()}.glb`) &&
      texts.some(text => text.includes(`"${name}"`) || text.includes(`'${name}'`)),
  )
  const shipped = new Map<string, Uint8Array>()
  for (const name of named) {
    const bytes = await orElse(libraryClipBytes(name), null)
    if (bytes) shipped.set(libraryPath(name), bytes)
  }
  return shipped
}
