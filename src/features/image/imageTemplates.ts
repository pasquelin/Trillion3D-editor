import { z } from 'zod'
import type { TemplateFamily } from '@/model/templateFamily'

/** A new picture's size and what fills it: a colour, or nothing (`transparent`). */
type ImageStart = { width: number; height: number; background: string }

export const ImageTemplate = z.enum([
  'texture',
  'transparent',
  'sky',
  'screen',
  'icon',
  'texture512',
  'texture2048',
  'texture4096',
  'sky8192',
  'normal',
  'roughness',
  'mask',
])
export type ImageTemplate = z.infer<typeof ImageTemplate>

/**
 * What a new picture starts as, from the « Nouveau document » window, a texture slot or
 * `image.create`: a texture to paint, a sky's 2:1 panorama, a screen, and the plain maps a
 * material reads — a flat normal (#8080ff), a mid roughness, a black mask.
 */
const STARTS: Record<ImageTemplate, ImageStart> = {
  texture: { width: 1024, height: 1024, background: '#ffffff' },
  transparent: { width: 1024, height: 1024, background: 'transparent' },
  sky: { width: 4096, height: 2048, background: '#8fb4dc' },
  screen: { width: 1920, height: 1080, background: '#ffffff' },
  icon: { width: 256, height: 256, background: 'transparent' },
  texture512: { width: 512, height: 512, background: '#ffffff' },
  texture2048: { width: 2048, height: 2048, background: '#ffffff' },
  texture4096: { width: 4096, height: 4096, background: '#ffffff' },
  sky8192: { width: 8192, height: 4096, background: '#8fb4dc' },
  normal: { width: 1024, height: 1024, background: '#8080ff' },
  roughness: { width: 1024, height: 1024, background: '#808080' },
  mask: { width: 1024, height: 1024, background: '#000000' },
}

export const imageStart = (template: ImageTemplate): ImageStart => STARTS[template]

/** The window's row shows the first family; « Voir plus » the others. */
export const IMAGE_FAMILIES: readonly TemplateFamily<ImageTemplate>[] = [
  { id: 'essentials', templates: ['texture', 'transparent', 'sky', 'screen', 'icon'] },
  { id: 'sizes', templates: ['texture512', 'texture2048', 'texture4096', 'sky8192'] },
  { id: 'maps', templates: ['normal', 'roughness', 'mask'] },
]
