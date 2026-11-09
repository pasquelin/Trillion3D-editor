import { type Renderer, RendererType, type WebGLRenderer } from 'pixi.js'

/**
 * What every fragment of the canvas's own passes opens with: GLSL ES 3.00, named on the first
 * line — Pixi compiles a program as ES 1.00 unless its fragment says otherwise, and then a constant
 * array or a loop over a uniform array fails, and the pass lays black — at full precision, said
 * before Pixi would put its own lower default in front, and what a filter pass is handed: the
 * coordinate in its input, its colour out, the input, its texel size and its clamp.
 */
export const FRAGMENT_PRELUDE = /* glsl */ `#version 300 es
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputPixel;
uniform vec4 uInputClamp;
`

/**
 * Where the pixel a pass writes lies, at its centre, in the texture it draws into (`here`): a
 * filter's quad is laid over its output frame from that frame's corner there, and its input from
 * the same corner; a pass of `MeshPasses` covers its whole target, its corner at 0. Worked out by
 * the fragment rather than by a vertex shader of the pass's own: Pixi's serves every filter.
 */
export const PIXEL_HERE = /* glsl */ `
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
vec2 here() { return vTextureCoord * uInputSize.xy + uOutputFrame.xy; }
`

/**
 * A renderer that compiles these passes: WebGL 2 — WebGL 1 knows no GLSL ES 3.00, and Pixi's
 * WebGPU no GLSL at all.
 */
export const isWebGL2 = (renderer: Renderer): renderer is WebGLRenderer =>
  renderer.type === RendererType.WEBGL && 'gl' in renderer && renderer.context.webGLVersion === 2
