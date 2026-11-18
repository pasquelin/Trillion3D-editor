import { namedDocument } from '@/model/documentNames'
import { extname } from '@/vfs/types'

/**
 * How a game's document reads (`AssetSource.read`), the same in the editor and in an exported
 * game: JSON — a particle system, a graph, a control map, an interface, a Level Sequence — parsed,
 * under the names its kind holds now (`namedDocument`), any other text (MaterialX) as text, for its
 * loader to read in its own format.
 */

const readsAsJson = (path: string): boolean => extname(path) === '.json'

/** A document's text at the project path `path`, read as its loader takes it. */
export const documentOfText = (text: string, path: string): unknown =>
  readsAsJson(path) ? namedDocument(path, JSON.parse(text)) : text

/**
 * A fetch that brought no file: `status` is what the server answered, `null` when nothing answered
 * (`fetch`'s own TypeError, kept as the cause). Its message names what was asked without a query,
 * which is where a signed URL keeps its signature: the message may reach the Output Log.
 */
export class DownloadFailed extends Error {
  readonly status: number | null

  constructor(asked: string, status: number | null, cause?: unknown) {
    super(`${asked}: ${status === null ? 'no answer' : `HTTP ${status}`}`, { cause })
    this.name = 'DownloadFailed'
    this.status = status
  }
}

/** A URL without its query and fragment: what may be said of it, its signature left out. */
const withoutQuery = (url: string): string => url.replace(/[?#][\s\S]*$/, '')

/** `fetch`, an HTTP error refused (`fetch` alone resolves it), `name` saying what was asked. */
async function fetchOk(url: string, name: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    // A request that got no answer; anything else (an abort) stays what it is.
    if (error instanceof TypeError) throw new DownloadFailed(name, null, error)
    throw error
  }
  if (!response.ok) throw new DownloadFailed(name, response.status)
  return response
}

/** A document fetched from where a game's files are: what an exported game reads. `path` is its
 *  project path, `asked` what a failure names, its path by default. */
export async function fetchedDocument(url: string, path: string, asked = path): Promise<unknown> {
  return documentOfText(await (await fetchOk(url, asked)).text(), path)
}

/** A file's bytes, fetched: from the editor's own folders, a game's, or the bridge. */
export async function fetchBytes(
  url: string,
  init?: RequestInit,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetchOk(url, withoutQuery(url), init)).arrayBuffer())
}
