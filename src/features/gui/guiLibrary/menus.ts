import type { UiElement } from '@shared/domain/ui'
import {
  BLACK,
  FILL,
  FULL,
  GOLD,
  HEALTH,
  INK,
  MARGIN,
  MUTED,
  SURFACE,
  backdrop,
  card,
  entry,
  footer,
  heading,
  keycap,
  line,
  percent,
  plate,
  stat,
  veil,
  type Build,
  type Kit,
  type Words,
  PRIMARY,
} from './kit'

/** Main menus, pauses, dialogs and settings. */

const FANTASY_GOLD = '#c9a24a'
const FANTASY_CLOTH = '#1e1711'
const NEON = '#39e6ff'
const SCIFI_BODY = '#07141c'
const ARCADE_YELLOW = '#ffd400'
const ARCADE_RED = '#ff3b3b'

/** The band that keeps a menu legible over any scene behind it. */
const sideShade = (ui: Kit, share: number): UiElement =>
  ui.panel({
    name: 'Side shade',
    at: 'left',
    w: percent(share),
    h: FILL,
    fill: BLACK,
    opacity: 0.6,
  })

/** Everything a settings page holds, around its lines. */
const settingsPage = (
  ui: Kit,
  title: string,
  lines: readonly UiElement[],
): readonly UiElement[] => [
  veil(ui, 0.75),
  card(ui, { name: 'Settings', at: 'center', w: 1040, h: 680 }, [
    ui.column({ name: 'Settings layout', ...FULL, pad: [28, 40], gap: 10 }, [
      ...heading(ui, title),
      ui.row({ name: 'Tabs', h: 44, gap: 8, align: 'center' }, [
        ui.button('Game', 'tabGame', { h: 44, size: 16 }),
        ui.button('Video', 'tabVideo', { h: 44, size: 16 }),
        ui.button('Audio', 'tabAudio', { h: 44, size: 16 }),
        ui.button(ui.controls, 'tabControls', { h: 44, size: 16 }),
      ]),
      ...lines,
      ui.spacer(),
      footer(ui, [
        ui.button('Reset', 'reset', { h: 48, size: 18 }),
        ui.button('Back', 'back', { h: 48, size: 18 }),
        ui.button('Apply', 'apply', {
          h: 48,
          size: 18,
          ...PRIMARY,
        }),
      ]),
    ]),
  ]),
]

const words = (ui: Kit, value: string): UiElement =>
  ui.text(value, { name: `${value} label`, size: 20, wrap: false })

const sliderLine = (ui: Kit, name: string, action: string, value: number): UiElement =>
  line(ui, `${name} line`, [words(ui, name)], [ui.slider(action, value, { name })], 48)

const checkLine = (ui: Kit, name: string, action: string, checked: boolean): UiElement =>
  line(ui, `${name} line`, [words(ui, name)], [ui.check(action, checked, { name })], 48)

/** A value to step through: its two arrows send `<action>Previous` and `<action>Next`. */
const choiceLine = (ui: Kit, name: string, action: string, value: string): UiElement =>
  line(
    ui,
    `${name} line`,
    [words(ui, name)],
    [
      ui.button('<', `${action}Previous`, { name: `${name} previous`, w: 44, h: 40, pad: 0 }),
      ui.text(value, { name, w: 220, size: 20, align: 'center', wrap: false }),
      ui.button('>', `${action}Next`, { name: `${name} next`, w: 44, h: 40, pad: 0 }),
    ],
    48,
  )

const bindLine = (ui: Kit, name: string, key: string): UiElement =>
  line(ui, `${name} line`, [words(ui, name)], [keycap(ui, key)], 44)

/** A button in a menu's own colours. */
const themed = (ui: Kit, value: string, action: string, look: Words): UiElement =>
  ui.button(value, action, { w: FILL, h: 60, size: 24, ...look })

export const MENU_TEMPLATES = {
  mainMenuSide: ui => [
    sideShade(ui, 34),
    ui.text('Game', { name: 'Title', at: 'topLeft', x: 96, y: 96, size: 96, weight: 700 }),
    ui.column({ name: 'Menu', at: 'left', x: 96, y: 96, w: 440, gap: 10 }, [
      entry(ui, 'Continue', 'continue'),
      entry(ui, 'New game', 'newGame'),
      entry(ui, 'Load game', 'loadGame'),
      entry(ui, 'Settings', 'settings'),
      entry(ui, 'Credits', 'credits'),
      entry(ui, 'Quit', 'quit'),
    ]),
    ui.text('v1.0', {
      name: 'Version',
      at: 'bottomRight',
      x: -MARGIN,
      y: -MARGIN,
      size: 16,
      color: MUTED,
    }),
  ],

  mainMenuBottom: ui => [
    ui.text('Game', { name: 'Title', at: 'top', y: 220, size: 144, weight: 700, face: 'serif' }),
    plate(ui, { name: 'Menu band', at: 'bottom', y: -72, w: FILL, h: 108 }, [
      ui.row({ name: 'Menu', ...FULL, gap: 16, align: 'center', justify: 'center' }, [
        ui.button('Play', 'play', { w: 240, h: 64, size: 24, fill: INK, color: BLACK }),
        ui.button('Load', 'loadGame', { w: 240, h: 64, size: 24 }),
        ui.button('Settings', 'settings', { w: 240, h: 64, size: 24 }),
        ui.button('Credits', 'credits', { w: 240, h: 64, size: 24 }),
        ui.button('Quit', 'quit', { w: 240, h: 64, size: 24 }),
      ]),
    ]),
  ],

  mainMenuFantasy: ui => {
    const look: Words = {
      face: 'serif',
      fill: FANTASY_CLOTH,
      stroke: FANTASY_GOLD,
      color: FANTASY_GOLD,
    }
    return [
      veil(ui, 0.35),
      ui.column({ name: 'Crest', at: 'top', y: 110, w: 1200, gap: 14, align: 'center' }, [
        ui.text('The Hollow Crown', {
          name: 'Title',
          size: 96,
          weight: 700,
          face: 'serif',
          color: FANTASY_GOLD,
        }),
        ui.panel({ name: 'Title ornament', w: 420, h: 2, fill: FANTASY_GOLD }),
      ]),
      ui.column({ name: 'Menu', at: 'center', y: 110, w: 440, gap: 14 }, [
        themed(ui, 'Begin your tale', 'newGame', look),
        themed(ui, 'Continue', 'continue', look),
        themed(ui, 'Options', 'settings', look),
        themed(ui, 'Leave', 'quit', look),
      ]),
    ]
  },

  mainMenuSciFi: ui => {
    const look: Words = {
      face: 'mono',
      fill: SCIFI_BODY,
      stroke: NEON,
      color: NEON,
      radius: 0,
      align: 'left',
      pad: [0, 24],
    }
    return [
      ui.panel({ name: 'Scan line', at: 'left', x: 96, w: 2, h: FILL, fill: NEON, opacity: 0.5 }),
      ui.column({ name: 'Header', at: 'topLeft', x: 128, y: 120, gap: 6 }, [
        ui.text('NOVA//STATION', {
          name: 'Title',
          size: 88,
          weight: 700,
          face: 'mono',
          color: NEON,
        }),
        ui.text('SYSTEM ONLINE', { name: 'Status', size: 20, face: 'mono', color: MUTED }),
      ]),
      ui.column({ name: 'Menu', at: 'left', x: 128, y: 120, w: 480, gap: 12 }, [
        themed(ui, '> LAUNCH', 'play', look),
        themed(ui, '> RESUME', 'continue', look),
        themed(ui, '> SYSTEMS', 'settings', look),
        themed(ui, '> SHUT DOWN', 'quit', look),
      ]),
    ]
  },

  mainMenuArcade: ui => {
    const look: Words = { face: 'mono', weight: 700, fill: BLACK, stroke: BLACK, color: INK }
    return [
      backdrop(ui, '#0b0b2a'),
      stat(ui, 'Hi-score', '0099500', 'hiScore', { at: 'top', y: MARGIN, w: 360, align: 'center' }),
      ui.column({ name: 'Marquee', at: 'center', w: 1000, align: 'center', gap: 8 }, [
        ui.text('STAR', {
          name: 'Title top',
          size: 128,
          weight: 700,
          face: 'mono',
          color: ARCADE_YELLOW,
        }),
        ui.text('BLASTER', {
          name: 'Title bottom',
          size: 96,
          weight: 700,
          face: 'mono',
          color: ARCADE_RED,
        }),
        ui.column({ name: 'Menu', w: 420, gap: 8 }, [
          themed(ui, '1 PLAYER', 'onePlayer', { ...look, color: ARCADE_YELLOW }),
          themed(ui, '2 PLAYERS', 'twoPlayers', look),
          themed(ui, 'OPTIONS', 'settings', look),
        ]),
      ]),
      ui.text('(C) 1987   CREDIT 00', {
        name: 'Credit',
        at: 'bottom',
        y: -MARGIN,
        size: 20,
        face: 'mono',
        color: MUTED,
      }),
    ]
  },

  pauseSide: ui => [
    veil(ui, 0.45),
    ui.panel({ name: 'Pause panel', at: 'left', w: 520, h: FILL, fill: SURFACE }, [
      ui.column({ name: 'Pause layout', ...FULL, pad: [96, 56], gap: 12 }, [
        ui.text('Paused', { name: 'Title', size: 64, weight: 700 }),
        ui.spacer(),
        entry(ui, 'Resume', 'resume'),
        entry(ui, 'Settings', 'settings'),
        entry(ui, ui.controls, 'controls'),
        entry(ui, 'Restart', 'restart'),
        entry(ui, 'Quit', 'quit'),
      ]),
    ]),
  ],

  pauseMinimal: ui => [
    veil(ui, 0.5),
    ui.column({ name: 'Pause', at: 'center', w: 640, gap: 28, align: 'center' }, [
      ui.text('PAUSED', { name: 'Title', size: 96, weight: 700 }),
      ui.button('Resume', 'resume', {
        w: 260,
        h: 60,
        fill: INK,
        stroke: INK,
        color: BLACK,
        size: 24,
      }),
    ]),
  ],

  pauseObjectives: ui => [
    veil(ui, 0.7),
    ui.row({ name: 'Pause layout', at: 'center', w: 1240, h: 640, gap: 24 }, [
      ui.column({ name: 'Pause menu', w: 420, gap: 12 }, [
        ui.text('Paused', { name: 'Title', size: 56, weight: 700 }),
        entry(ui, 'Resume', 'resume'),
        entry(ui, 'Settings', 'settings'),
        entry(ui, 'Restart', 'restart'),
        entry(ui, 'Quit', 'quit'),
      ]),
      card(ui, { name: 'Mission', w: FILL, h: FILL }, [
        ui.column({ name: 'Mission layout', ...FULL, pad: 32, gap: 14 }, [
          ui.text('Current mission', { name: 'Mission label', size: 16, weight: 700, color: GOLD }),
          ui.text('Light the beacon', {
            name: 'Mission name',
            size: 36,
            weight: 700,
            bind: 'mission',
          }),
          ui.text('Climb the old tower and light the beacon before the fleet reaches the bay.', {
            name: 'Mission words',
            w: FILL,
            size: 20,
            color: MUTED,
            bind: 'missionText',
          }),
          ui.spacer(),
          line(
            ui,
            'Time line',
            [words(ui, 'Time played')],
            [
              ui.text('01:24:10', {
                name: 'Time played',
                size: 20,
                face: 'mono',
                bind: 'playTime',
              }),
            ],
            36,
          ),
          line(
            ui,
            'Found line',
            [words(ui, 'Secrets found')],
            [ui.text('7 / 20', { name: 'Secrets found', size: 20, face: 'mono', bind: 'secrets' })],
            36,
          ),
        ]),
      ]),
    ]),
  ],

  confirmDialog: ui => [
    veil(ui),
    card(ui, { name: 'Dialog', at: 'center', w: 640, h: 280 }, [
      ui.column({ name: 'Dialog layout', ...FULL, pad: 32, gap: 12 }, [
        ui.text('Are you sure?', {
          name: 'Dialog title',
          size: 32,
          weight: 700,
          bind: 'dialogTitle',
        }),
        ui.text('Your unsaved progress will be lost.', {
          name: 'Dialog words',
          w: FILL,
          size: 20,
          color: MUTED,
          bind: 'dialogText',
        }),
        ui.spacer(),
        footer(ui, [
          ui.button('Cancel', 'cancel', { h: 52 }),
          ui.button('Confirm', 'confirm', { h: 52, fill: HEALTH, stroke: HEALTH }),
        ]),
      ]),
    ]),
  ],

  nameEntry: ui => [
    veil(ui),
    card(ui, { name: 'Dialog', at: 'center', w: 640, h: 300 }, [
      ui.column({ name: 'Dialog layout', ...FULL, pad: 32, gap: 16 }, [
        ui.text('Enter your name', { name: 'Dialog title', size: 32, weight: 700 }),
        ui.input('Your name', 'submitName', { name: 'Name', maxLength: 16 }),
        ui.spacer(),
        footer(ui, [
          ui.button('Cancel', 'cancel', { h: 52 }),
          ui.button('OK', 'confirm', { h: 52, ...PRIMARY }),
        ]),
      ]),
    ]),
  ],
} satisfies Record<string, Build>

export const SETTINGS_TEMPLATES = {
  settings: ui =>
    settingsPage(ui, 'Settings', [
      choiceLine(ui, 'Difficulty', 'difficulty', 'Normal'),
      choiceLine(ui, 'Language', 'language', 'English'),
      checkLine(ui, 'Subtitles', 'subtitles', true),
      checkLine(ui, 'Camera shake', 'cameraShake', true),
      checkLine(ui, 'Invert vertical look', 'invertLook', false),
      sliderLine(ui, 'Look sensitivity', 'lookSensitivity', 0.5),
      checkLine(ui, 'Vibration', 'vibration', true),
    ]),

  audioSettings: ui =>
    settingsPage(ui, 'Audio', [
      sliderLine(ui, 'Master volume', 'masterVolume', 0.8),
      sliderLine(ui, 'Music', 'musicVolume', 0.6),
      sliderLine(ui, 'Effects', 'effectsVolume', 0.8),
      sliderLine(ui, 'Voices', 'voiceVolume', 1),
      checkLine(ui, 'Subtitles', 'subtitles', true),
      checkLine(ui, 'Mute when in the background', 'muteInBackground', false),
    ]),

  videoSettings: ui =>
    settingsPage(ui, 'Video', [
      choiceLine(ui, 'Resolution', 'resolution', '1920 x 1080'),
      choiceLine(ui, 'Window mode', 'windowMode', 'Fullscreen'),
      choiceLine(ui, 'Quality', 'quality', 'High'),
      checkLine(ui, 'V-sync', 'vsync', true),
      checkLine(ui, 'Motion blur', 'motionBlur', false),
      sliderLine(ui, 'Brightness', 'brightness', 0.5),
      sliderLine(ui, 'Field of view', 'fieldOfView', 0.5),
    ]),

  controlsSettings: ui =>
    settingsPage(ui, ui.controls, [
      bindLine(ui, 'Move forward', 'W'),
      bindLine(ui, 'Move back', 'S'),
      bindLine(ui, 'Move left', 'A'),
      bindLine(ui, 'Move right', 'D'),
      bindLine(ui, 'Jump', 'Space'),
      bindLine(ui, 'Run', 'Shift'),
      bindLine(ui, 'Interact', 'E'),
      bindLine(ui, 'Pause', 'Esc'),
    ]),
} satisfies Record<string, Build>
