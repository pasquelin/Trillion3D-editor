import { FONTS_DIR } from '@/features/export/layout'

/**
 * The faces' folder the editor serves (`public/fonts/`), where an exported game has its own. Kept
 * relative, not `editorUrl`: read when the module loads, where a test has no page `location`.
 */
export const EDITOR_FONTS = `${import.meta.env.BASE_URL}${FONTS_DIR}/`
