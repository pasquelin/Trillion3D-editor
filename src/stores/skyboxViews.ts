import { create } from 'zustand'
import { DEFAULT_FIELD_OF_VIEW, SKYBOX_VIEWS, type SkyboxView } from '@shared/domain/skybox'

/**
 * How each sky is being LOOKED AT right now — which projection, how wide the lens, whether the
 * test objects stand in it. AI Desktop Studio's `stores/skyboxViews.ts`, held by the file's path.
 *
 * Session state: none of it is saved with the document and ⌘Z never touches it. It lives in a store
 * rather than in the document component because the panel that offers these controls is not inside
 * that component — a viewport has no room for a menu.
 */
type SkyboxViewState = {
  view: SkyboxView
  fieldOfView: number
  /** A sky is judged by what it lights, not by its own picture, so the probes start on. */
  probes: boolean
}

const DEFAULT_SKYBOX_VIEW: SkyboxViewState = {
  view: 'immersive',
  fieldOfView: DEFAULT_FIELD_OF_VIEW,
  probes: true,
}

type SkyboxViewsState = {
  views: Record<string, SkyboxViewState>
  set: (path: string, patch: Partial<SkyboxViewState>) => void
  /** What a file moved leaves behind: its view stays with it. */
  move: (from: string, to: string) => void
  forget: (path: string) => void
}

/** The projection after this one: four modes, and a key each would spend four letters. */
export function nextSkyboxView(view: SkyboxView): SkyboxView {
  return SKYBOX_VIEWS[(SKYBOX_VIEWS.indexOf(view) + 1) % SKYBOX_VIEWS.length] ?? view
}

export const useSkyboxViews = create<SkyboxViewsState>()(set => ({
  views: {},

  set: (path, patch) =>
    set(state => ({
      views: { ...state.views, [path]: { ...skyboxViewOf(state, path), ...patch } },
    })),

  move: (from, to) =>
    set(state => {
      const { [from]: moved, ...rest } = state.views
      return moved ? { views: { ...rest, [to]: moved } } : state
    }),

  // A record per document that never leaves is a leak the length of a session, and a reopened file
  // would come back to the view its predecessor left behind.
  forget: path =>
    set(state => {
      const { [path]: gone, ...rest } = state.views
      return gone ? { views: rest } : state
    }),
}))

/**
 * The same object for a document nobody has touched, never a fresh one: a selector that built its
 * default per call would hand React a new snapshot on every render.
 */
export function skyboxViewOf(state: SkyboxViewsState, path: string): SkyboxViewState {
  return state.views[path] ?? DEFAULT_SKYBOX_VIEW
}
