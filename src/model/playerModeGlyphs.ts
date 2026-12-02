import {
  mdiAccountEyeOutline,
  mdiAirplaneTakeoff,
  mdiCameraAccount,
  mdiCarOutline,
  mdiMapLegend,
} from '@mdi/js'
import type { PlayerMode } from '@/model/level'

/**
 * The glyph of each player mode, read wherever a mode is drawn — the « Player » row of the Game
 * mode, the templates a project starts from —, so a mode wears one glyph everywhere. No other
 * control, panel or file kind wears one of them: neither the eye of showing, nor the grid of the
 * viewport, nor a file kind's (the row stands among asset fields, which draw their kind's), nor
 * the aeroplane of piloting the view. The library's pictures of things are a catalogue, not
 * controls: its planes draw the aeroplane too.
 */
export const PLAYER_MODE_GLYPHS: Record<PlayerMode, string> = {
  // A person and their eye: the view from the avatar's own.
  firstPerson: mdiAccountEyeOutline,
  // A camera on a person: the view from behind the avatar.
  thirdPerson: mdiCameraAccount,
  // The map of the place, seen from above.
  topDown: mdiMapLegend,
  vehicle: mdiCarOutline,
  aircraft: mdiAirplaneTakeoff,
}
