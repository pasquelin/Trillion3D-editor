import { listeners } from '@/helpers/listeners'

/**
 * Who hears a motion file (`Animations/*.glb`) written by the editor: the viewport's models read
 * their clips again, as a material tab's save redresses the meshes wearing it.
 */
const written = listeners<string>()

export const motionFilesChanged = written.on
export const noteMotionFileWritten = written.emit
