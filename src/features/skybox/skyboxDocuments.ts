import type { SkyboxContent } from '@shared/domain/skybox'
import { splitName } from '@/features/content/fileOps'
import { frontPathOf } from '@/features/shell/documents'
import { newId } from '@/helpers/ids'
import { i18n } from '@/i18n/i18n'
import {
  gltfOfSkyText,
  gltfSkyOf,
  skyDocumentId,
  skyFromGltf,
  skyHoldsMore,
  skyLinkOf,
  skyPathOfLink,
  SkyboxContentSchema,
  skySourceUri,
} from '@/model/skybox'
import { writeLog } from '@/stores/editor'
import { createFileDocuments } from '@/stores/fileDocuments'
import { useSkyboxViews } from '@/stores/skyboxViews'
import { basename } from '@/vfs/types'

/**
 * What the last read of a file found and a sky does not hold, as ADS's `skyboxDocument.ts` keeps it:
 * what would be destroyed by the first save that did not carry it across.
 */
type Carried = {
  /** Who it is to ADS: lost, ADS would take the sky for a new document, tab and place gone. */
  documentId: string
  /** The parts a save cannot write back (`skyHoldsMore`), for which it is refused. */
  holdsMore: readonly string[]
  /** A link to somewhere else, another machine's disk: no path of this project says it again. */
  foreignUri: string | null
}

const carried = new Map<string, Carried>()

function carriedOf(path: string): Carried {
  const held = carried.get(path)
  if (held) return held
  const fresh: Carried = { documentId: newId(), holdsMore: [], foreignUri: null }
  carried.set(path, fresh)
  return fresh
}

function readFile(text: string, path: string): SkyboxContent {
  const payload = gltfOfSkyText(text, path)
  const holdsMore = skyHoldsMore(payload)
  const uri = skySourceUri(payload)
  carried.set(path, {
    documentId: skyDocumentId(payload) || newId(),
    holdsMore,
    foreignUri: uri && skyPathOfLink(uri, path) === null ? uri : null,
  })
  if (holdsMore.length > 0)
    writeLog('warning', 'files', i18n.t('documents.skyHoldsMore', { parts: holdsMore.join(', ') }))
  return skyFromGltf(payload, path)
}

function writeFile(path: string, content: SkyboxContent): string {
  const { documentId, holdsMore, foreignUri } = carriedOf(path)
  if (holdsMore.length > 0)
    throw new Error(
      `${path} is a glTF file that holds more than a sky writes back (${holdsMore.join(', ')}): saving it would delete them. Make a sky of your own with skybox.create instead.`,
    )
  return JSON.stringify(
    gltfSkyOf(content, {
      name: splitName(basename(path))[0],
      sourceUri: content.source ? skyLinkOf(content.source.path, path) : foreignUri,
      documentId,
    }),
  )
}

const documents = createFileDocuments<SkyboxContent>({
  parse: value => SkyboxContentSchema.parse(value),
  text: { read: readFile, write: writeFile },
})

/**
 * The skies the editor holds, by path: what the tab shows and what `skybox.*` edits. Held as ADS's
 * `SkyboxContent`, written as its glTF. A move and a release take what is kept beside them along.
 */
export const skyboxDocuments: typeof documents = {
  ...documents,
  move(from, to) {
    // Refused by the store when a document is already held there: then nothing has moved.
    if (documents.entryOf(to)) return
    documents.move(from, to)
    useSkyboxViews.getState().move(from, to)
    const held = carried.get(from)
    if (!held) return
    carried.delete(from)
    carried.set(to, held)
  },
  forget(path) {
    documents.forget(path)
    useSkyboxViews.getState().forget(path)
    carried.delete(path)
  },
}

/** Why the sky in front has nothing to export, as its menu rows say it; null when it does. */
export function skyExportRefusal(): string | null {
  const path = frontPathOf('skybox')
  const entry = path ? skyboxDocuments.entryOf(path) : undefined
  return entry?.value && !entry.value.source ? i18n.t('skybox.exportNoSource') : null
}
