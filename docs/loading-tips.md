# Loading tips: shots

Each tip below is drawn from `editorStart.tips.<id>` in `src/i18n/{fr,en}/common.json`.
The `Shot:` line says what the screenshot for that tip shows. Take it in English, 16:9, with the default layout.

The pictures are `public/tips/<id>.webp`, 800 × 450. `node scripts/capture-tips.ts` takes them all from
the running editor (`--url` for a server other than :5199, `--only id,id` for some): each tip starts
from a new project in a headless Chrome of its own, and `SHOTS` in that script holds each one's setup.
Look at every picture after a run.

## playInEditor

- Title (en): Test your game in one key
- Body (en): Press ⌘/Ctrl+Enter, or Tools › Play, to run the game in the view. Shift+Esc stops it and gives the scene back untouched.
- Shot: Template Third person. Tools menu open with Play highlighted and its shortcut visible; the 3D view behind shows the avatar in the scene.

## startFromTemplate

- Title (en): Start from a project template
- Body (en): In File › New project…, pick a template: Car, Aircraft, Photo studio or Architecture. The game already plays.
- Shot: New project dialog (File > New project…) with the template grid visible and Car selected; Aircraft, Photo studio and Architecture tiles in view.

## moveRotateScale

- Title (en): Move, rotate and scale
- Body (en): In the view, G moves, R rotates and S scales the selected actor. V goes back to selecting. M turns snapping on.
- Shot: Template Basic. The Box selected, the move gizmo (arrows) on it, the viewport tool column visible. Crop on the view.

## frameSelection

- Title (en): Frame the selected actor
- Body (en): Lost in the scene? Press F to frame the selection. Shift+Space enlarges the view to the whole screen.
- Shot: Template Architecture. A far object selected in the Outliner while the camera is far from it; the selection outline visible in the view.

## quadView

- Title (en): Four views at once
- Body (en): Shift+Q splits the view in four: top, front, side and the current view. Handy to place an object with precision.
- Shot: Template Photo studio, quad view on (Shift+Q): four panes showing the same studio from top, front, side and the current view.

## snapToFloor

- Title (en): Drop an object on the ground
- Body (en): Select an actor and press End: it falls straight down until it rests on the floor, the terrain or another object.
- Shot: Template Basic. The Box selected and raised high above the floor, its gizmo visible, the floor grid under it.

## isolateSelection

- Title (en): Isolate to focus
- Body (en): Press / to keep only the selection on screen. A second press brings the scene back as it was. Nothing is changed.
- Shot: Template Photo studio. One actor selected and isolated alone in the view, the Outliner still listing the other actors.

## cameraBookmarks

- Title (en): Jump back to a viewpoint
- Body (en): Set a camera bookmark with Ctrl+digit, then return to it with a single press of that digit. Each scene keeps ten bookmarks.
- Shot: Template Architecture. The Window menu open on Set bookmark and Jump to bookmark submenus, shortcuts visible.

## duplicateAndGroup

- Title (en): Duplicate and group
- Body (en): ⌘/Ctrl+D duplicates the selected actors. ⌘/Ctrl+G puts them in a Group that you move in a single gesture.
- Shot: Template Basic. Edit menu open on Duplicate with its shortcut; two boxes in the view, the Outliner showing a Group.

## sculptTerrain

- Title (en): Sculpt a terrain
- Body (en): Open Window › Landscape, add a Terrain, then choose Sculpt. The [ and ] keys change the brush size.
- Shot: Template Empty with a Terrain added. Landscape panel open on the Sculpt tool, brush circle on a hill in the view.

## paintAndScatter

- Title (en): Paint the ground, scatter objects
- Body (en): In the Landscape panel, Paint ground colours the terrain with a material. Scatter spreads rocks and plants by slope.
- Shot: Same terrain. Landscape panel on Paint ground (a material chosen) and a Scatter layer; rocks or plants scattered on a slope.

## addLights

- Title (en): Light your scene
- Body (en): The Actor › Lights menu adds a sun, a point light or a spot. Set their colour and intensity in Details.
- Shot: Template Basic. Actor menu open on the Lights submenu listing Directional (sun), Point, Spot; Details panel showing a light's colour and intensity.

## skyDocument

- Title (en): Create a realistic sky
- Body (en): Choose File › New… › Sky. Set the sun’s elevation and azimuth, or generate a sky with AI, to change the time of day.
- Shot: A Sky document open (File > New… > Sky): the Sun section with Elevation and Azimuth sliders, the 360 degree preview of the sky.

## renderQuality

- Title (en): Tune the render quality
- Body (en): Open Window › Render Quality to pick a preset and adjust each quality group. Find your balance between beauty and speed.
- Shot: Template Architecture. Render Quality panel open on the preset list and the quality groups; the 3D view behind.

## collisionPreset

- Title (en): Give objects physics
- Body (en): In Details › Collision, the Physics object preset makes an actor fall and bounce. Invisible wall and Trigger zone are useful too.
- Shot: Template Basic. The Box selected; Details panel scrolled to Collision with the Preset list open on Physics object.

## triggerZone

- Title (en): React when the player enters
- Body (en): Place a Trigger with Actor › Gameplay: this invisible box tells your scripts when the player enters it. Also add a Player Start.
- Shot: Template Third person. Actor menu open on Gameplay listing Player Start and Trigger; a Trigger box drawn in the view.

## writeScripts

- Title (en): Write game logic in TypeScript
- Body (en): Create a script with File › New… › Script, then Tools › Check Scripts. Errors show up in the Problems panel.
- Shot: Template Third person. A script open in the code editor with a few lines of TypeScript; the Problems panel open at the bottom.

## buildInterface

- Title (en): Design your game interface
- Body (en): File › New… › Interface opens the interface editor: place menus, gauges and text for your game, like in a drawing tool.
- Shot: A GUI document open in the interface editor: a HUD with a health gauge and a text label, the property panel on the right.

## animateSequence

- Title (en): Animate a scene with a sequence
- Body (en): Create a Sequence, open Window › Sequence Editor and add keys with S. The editor builds camera and object moves.
- Shot: Template Cinematic. A Sequence open in the Sequence Editor window with a camera track and a few keys on the timeline.

## exportWebPage

- Title (en): Publish your game on the web
- Body (en): Build › Export Game (HTML/JS)… makes a web page that any WebGPU browser can play. Shortcut: Shift+⌘/Ctrl+E.
- Shot: Template Third person. Build menu open with Export Game (HTML/JS)… highlighted and its shortcut visible.

## connectAiAgent

- Title (en): Let an AI drive the editor
- Body (en): Tools › Connect an AI (MCP)… shows how to link Claude Code or Cursor. The AI then builds scenes with the same actions as you.
- Shot: Tools menu open with Connect an AI (MCP)… highlighted, or the connection window itself showing the client setup steps.

## undoHistory

- Title (en): Go back without fear
- Body (en): ⌘/Ctrl+Z undoes. Window › Undo History lists every step of the scene: one click on a line takes you back to it.
- Shot: Template Basic after a few edits. Undo History panel open listing the steps, one earlier step highlighted.
