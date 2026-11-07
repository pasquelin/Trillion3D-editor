import { foldForFileName } from '@shared/domain/fileName'
import { orElse } from '@shared/promises'
import { documentPathFor } from '@/model/project'
import { projectFs } from '@/stores/project'
import { normalizePath, walkFiles } from '@/vfs/types'

/**
 * ADS's `availablePath`: where a new document named `stem` goes in `folder` — `stem`, then
 * `stem-2`, `stem-3`… past what is taken, case aside. Taken is what the folder holds, or the
 * paths given (a control map walks the whole project's, as ADS's does).
 */
export async function availableDocumentPath(
  stem: string,
  folder: string,
  extension: string,
  taken?: readonly string[],
): Promise<string> {
  const paths =
    taken ??
    (await orElse(walkFiles(projectFs(), normalizePath(folder)), [])).map(file => file.path)
  // Folded as the « Nouveau document » window folds: « Fumée » typed or copied (NFD) is one name.
  const occupied = new Set(paths.map(foldForFileName))
  let copy = 1
  let path = documentPathFor(stem, folder, extension)
  while (occupied.has(foldForFileName(path))) {
    copy += 1
    path = documentPathFor(`${stem}-${copy}`, folder, extension)
  }
  return path
}

/** Where the document named `name` goes in `folder`, refused when a file is there already. */
export async function claimedPath(
  name: string,
  folder: string,
  extension: string,
): Promise<string> {
  const path = documentPathFor(name, folder, extension)
  if (await projectFs().stat(path)) throw new Error(`${path} already exists`)
  return path
}

/**
 * Where a new document goes: the name given (`claimedPath`); else the first free `stem`, `stem-2`…
 * (`availableDocumentPath`, `taken` as it reads it).
 */
export async function newDocumentPath({
  name,
  stem,
  folder,
  extension,
  taken,
}: {
  name?: string
  stem: string
  folder: string
  extension: string
  taken?: readonly string[]
}): Promise<string> {
  return name
    ? claimedPath(name, folder, extension)
    : availableDocumentPath(stem, folder, extension, taken)
}
