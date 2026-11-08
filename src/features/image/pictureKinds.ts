import { DECODED_PICTURE_EXTENSIONS } from '@/model/project'

/**
 * The pictures the image editor paints (`isDecodedPicture`), in words, for what an agent reads: an
 * action's input, a refusal.
 */
export const PICTURE_KINDS = DECODED_PICTURE_EXTENSIONS.join(', ')
