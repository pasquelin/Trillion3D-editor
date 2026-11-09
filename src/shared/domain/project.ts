/**
 * The part of AI Desktop Studio's `shared/domain/project.ts` the editor reads: the thumbnail size
 * of the ported collections, and the machine's own folder a project carries (`.index/`), with
 * ADS's spellings so either application finds what the other left there. The rest of that module
 * is ADS's project on disk (accounts, recents), which the editor keeps in `model/project.ts` and
 * `stores/project.ts` instead.
 */

/**
 * How large one is rendered — ONE size for every reader, the tree's little slot included, which
 * the browser then draws smaller. Here because the main process renders them and cannot read the
 * renderer; `MAX_THUMBNAIL`, the gauge the grid zooms to, IS this number.
 */
export const THUMBNAIL_SIZE = 208

/**
 * The machine's own folder inside a project. Named on its own because several readers need to
 * SAY it rather than sit under it, and several spellings of one folder is how one of them ends up
 * pointing at a folder nothing creates.
 */
export const INDEX_FOLDER = '.index'

/**
 * Where the image editor writes what it hands a model — a picture, a mask —, uploaded the moment a
 * generation is sent: the editor's own, dotted, so the Content Browser does not show it. Never in
 * a game, nor in a project's zip.
 */
export const AI_FOLDER = '.ai'

/**
 * Where a move that is under way writes down what it has already done.
 *
 * Moving three hundred files is not one operation the store can undo: it is three hundred, and a
 * tab that closes in the middle leaves the project half moved. The journal is what lets the next
 * opening finish the job — see `fileJournal.ts`.
 *
 * Under `.index/` because it is machinery the editor can rebuild, not the user's work.
 */
export const PENDING_FILES_FILE = `${INDEX_FOLDER}/pending-files.ndjson`

/**
 * Where the last folder-role resolution was written down — a CACHE, never the answer. What binds
 * a role to a folder is the marker the folder carries; this only spares the walk.
 */
export const ROLE_CACHE_FILE = `${INDEX_FOLDER}/folder-roles.json`

/**
 * Which files hold which of the cloud's assets — the editor's own, where ADS's catalogue keeps it
 * on a row. Machinery too: without it an asset simply reads as not here yet.
 */
export const REMOTE_ASSETS_FILE = `${INDEX_FOLDER}/remote-assets.json`

/**
 * What the explorer draws on its tiles, for every file it shows — asset or not. Beside the
 * catalogue rather than beside the file: `.index/` is thrown away without breaking anything,
 * and a project that changes machine carries its own previews.
 */
export const THUMBNAILS_FOLDER = '.index/thumbnails'
/**
 * How much of the disk those previews may take, per project, before the least recently read of
 * them are dropped. A folder of ten thousand pictures would otherwise grow without end.
 */
export const THUMBNAILS_MAX_BYTES = 200 * 1024 * 1024
