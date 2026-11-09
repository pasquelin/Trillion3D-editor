import { FLOAT_PICTURE_EXTENSIONS } from '@shared/domain/floatPicture'
import { DECODED_PICTURE_EXTENSIONS } from '@/model/project'

/**
 * The pictures the image editor paints (`isPaintedPicture`), in words, for what an agent reads: an
 * action's input, a refusal — the float ones (`.hdr`, `.exr`, painted in linear light) last.
 */
export const PICTURE_KINDS = [...DECODED_PICTURE_EXTENSIONS, ...FLOAT_PICTURE_EXTENSIONS].join(', ')
