import { loadEngine } from '@/engine/loadEngine'
import { onceByKey } from '@/helpers/onceByKey'
import { applyTransform, meshGeometry, poseOf } from '@/runtime/build'
import { blockOf, heldGeometry } from '@/runtime/geometryBlocks'
import { graphTextures, resolveGraph, savedGraph } from '@/runtime/materialGraph'
import { resolveMaterial } from '@/runtime/materialFiles'
import { uvPlacement } from '@/runtime/uvTiling'
import { projectFs } from '@/stores/project'
import { contentTypeOf, editorAssets, projectFileBytes } from '@/vfs/projectUrls'
import { normalizePath, readText } from '@/vfs/types'
import type { AssetSource } from '@/runtime/build'
import { documentOfText } from '@/runtime/assetRead'
import { TEXTURE_SLOTS } from '@/model/level'
import { modelImageFile } from '@/model/modelImage'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import type { MeshWorldParts } from './meshIdentity'

/**
 * What a scene's meshes are written from, in the editor: the geometry the viewport draws — a held
 * block, or the shape the engine makes of it, let go once copied —, the project's pictures, and
 * each material file as the viewport reads it (an instance over its parents, a function's calls
 * flattened). Nothing here needs the engine until a glTF is written: the engine is loaded then,
 * the graph made for it and saved. Read when a build starts, never imported with the compile code.
 *
 * `files` says which material files are read. The build reads the `'saved'` ones, the project's:
 * an edit not yet saved, or discarded since, is not baked. What tells a built mesh stale reads
 * them `'open'`, as the editor holds them (an open document's unsaved edit included), which is
 * what the viewport draws: the live mesh shows at once, and the build is made again at the save.
 */
export function engineMeshParts(files: 'saved' | 'open'): MeshWorldParts {
  const saved: Pick<AssetSource, 'read'> = {
    read: async path => documentOfText(await readText(projectFs(), normalizePath(path)), path),
  }
  const source: AssetSource = files === 'open' ? editorAssets : { ...editorAssets, ...saved }
  // A file's entry, asked once: the picture and its stamp both look.
  const stats = onceByKey((path: string) => projectFs().stat(path))
  const statOf = (path: string) => stats.get(normalizePath(path)).catch(() => null)
  const resolved = onceByKey(path => resolveMaterial(path, source))
  const read = (path: string) => resolved.get(path)
  return {
    geometry: async (actor, place, surface) => {
      const held = actor.geometry ? heldGeometry(actor.geometry) : null
      if (held) return held
      const engine = await loadEngine()
      // World-placed maps lie by the pose the mesh will stand at: made on a node posed there.
      const posed = engine.object.group()
      applyTransform(posed, place)
      const geometry = meshGeometry(engine, actor, uvPlacement(surface), poseOf(posed))
      try {
        return blockOf(geometry)
      } finally {
        // The group holds no resource of its own: it goes with the call.
        geometry.dispose()
      }
    },
    picture: async path => {
      // The project's own file is linked, not copied; a picture inside a model has none, and is
      // read out of it.
      if ((await statOf(path))?.kind === 'file') return { mime: contentTypeOf(path), bytes: null }
      return projectFileBytes(path).then(
        ({ bytes, type }) => ({ mime: type, bytes }),
        () => null,
      )
    },
    stamp: async path => {
      // The file by its size and date: what a picture's bytes are known by without reading them.
      // A picture inside a model is the model file's: recompiled, it is another.
      const entry = await statOf(modelImageFile(path))
      return entry ? `${entry.size}:${entry.modified}` : 'missing'
    },
    look: async path => {
      try {
        const { file, faults, chain } = await read(path)
        const graph = file.graph ? resolveGraph(file.graph) : null
        const maps = TEXTURE_SLOTS.flatMap(slot => file.surface[slot] ?? [])
        return {
          surface: file.surface,
          properties: file.properties,
          content: JSON.stringify(file),
          files: chain,
          pictures: [...maps, ...(graph ? graphTextures(graph).map(one => one.path) : [])],
          notes: faults.map(fault => `${path}: ${fault.message}`),
        }
      } catch (error) {
        // A file that does not read: its mesh keeps its own material, which the build tells.
        writeLog('warning', 'compile', `${path}: ${messageOf(error)}`)
        return null
      }
    },
    graph: async path => {
      try {
        const { file } = await read(path)
        if (!file.graph || file.domain !== 'surface') return { graph: null, notes: [] }
        const saved = savedGraph(await loadEngine(), resolveGraph(file.graph), file.domain)
        if ('faults' in saved) {
          const why = saved.faults.map(fault => fault.message).join('; ')
          return { graph: null, notes: [`${path}: its graph is not baked into the HLOD (${why})`] }
        }
        return { graph: saved, notes: [] }
      } catch (error) {
        // A graph that cannot be read or saved: its mesh is built with its own material.
        return {
          graph: null,
          notes: [`${path}: its graph is not baked into the HLOD (${messageOf(error)})`],
        }
      }
    },
  }
}
