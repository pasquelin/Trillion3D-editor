import type { UiElement } from '@shared/domain/ui'
import {
  ACCENT,
  FILL,
  FULL,
  GOLD,
  HEALTH,
  INK,
  LINE,
  MARGIN,
  MUTED,
  RAISED,
  SHIELD,
  SURFACE,
  card,
  crosshair,
  hotbar,
  keycap,
  percent,
  plate,
  type Build,
  type Kit,
} from './kit'

/**
 * One piece of a HUD each, to open over the game beside another interface. Readings only, for the
 * reason `huds.ts` gives.
 */

const WOUND = '#b00012'

const objective = (ui: Kit, index: number, words: string, done: boolean): UiElement =>
  ui.row({ name: `Objective ${index} line`, w: FILL, h: 30, gap: 10, align: 'center' }, [
    ui.panel({
      name: `Objective ${index} mark`,
      w: 14,
      h: 14,
      radius: 2,
      stroke: done ? GOLD : MUTED,
      fill: done ? GOLD : undefined,
    }),
    ui.text(words, {
      name: `Objective ${index}`,
      size: 18,
      color: done ? MUTED : INK,
      wrap: false,
      bind: `objective${index}`,
    }),
  ])

/** A band against one edge, in the colour of a wound; stacked, they deepen towards that edge. */
const woundEdge = (
  ui: Kit,
  name: string,
  at: 'top' | 'bottom' | 'left' | 'right',
  share: number,
): UiElement => {
  const across = at === 'top' || at === 'bottom'
  return ui.panel({
    name,
    at,
    w: across ? FILL : percent(share),
    h: across ? percent(share) : FILL,
    fill: WOUND,
    opacity: 0.22,
  })
}

const feed = (ui: Kit, index: number, words: string): UiElement =>
  ui.text(words, {
    name: `Feed ${index}`,
    size: 18,
    fill: SURFACE,
    pad: [4, 12],
    radius: 4,
    wrap: false,
    bind: `feed${index}`,
  })

export const HUD_ELEMENTS = {
  crosshair: ui => [crosshair(ui)],

  interactPrompt: ui => [
    ui.row({ name: 'Prompt', at: 'bottom', y: -220, h: 48, gap: 12, align: 'center' }, [
      keycap(ui, 'E'),
      ui.text('Open the door', { name: 'Prompt words', size: 24, wrap: false, bind: 'prompt' }),
    ]),
  ],

  bossBar: ui => [
    ui.column({ name: 'Boss', at: 'top', y: 48, w: 960, gap: 8, align: 'center' }, [
      ui.text('The Hollow King', {
        name: 'Boss name',
        size: 28,
        weight: 700,
        face: 'serif',
        bind: 'bossName',
      }),
      ui.bar(70, { name: 'Boss health', w: FILL, h: 20, color: HEALTH, bind: 'bossHealth' }),
    ]),
  ],

  notificationToast: ui => [
    card(ui, { name: 'Toast', at: 'topRight', x: -MARGIN, y: MARGIN, w: 460, h: 96 }, [
      ui.panel({ name: 'Toast accent', w: 6, h: FILL, fill: ACCENT }),
      ui.column({ name: 'Toast words', ...FULL, pad: [16, 24], gap: 4 }, [
        ui.text('New message', { name: 'Toast title', size: 20, weight: 700, bind: 'toastTitle' }),
        ui.text('The gate to the north is open', {
          name: 'Toast message',
          size: 16,
          color: MUTED,
          wrap: false,
          bind: 'toastMessage',
        }),
      ]),
    ]),
  ],

  achievementToast: ui => [
    card(ui, { name: 'Achievement', at: 'top', y: MARGIN, w: 560, h: 104, stroke: GOLD }, [
      ui.row({ name: 'Achievement line', ...FULL, pad: [0, 20], gap: 20, align: 'center' }, [
        ui.image({
          name: 'Achievement icon',
          w: 72,
          h: 72,
          radius: 36,
          fill: RAISED,
          stroke: GOLD,
          strokeWidth: 2,
        }),
        ui.column({ name: 'Achievement words', gap: 2 }, [
          ui.text('Achievement unlocked', {
            name: 'Achievement label',
            size: 14,
            weight: 700,
            color: GOLD,
          }),
          ui.text('First steps', {
            name: 'Achievement name',
            size: 26,
            weight: 700,
            bind: 'achievement',
          }),
        ]),
      ]),
    ]),
  ],

  timer: ui => [
    card(ui, { name: 'Timer plate', at: 'top', y: 24, w: 200, h: 64 }, [
      ui.text('02:45', {
        name: 'Timer',
        at: 'center',
        size: 40,
        weight: 700,
        face: 'mono',
        bind: 'time',
      }),
    ]),
  ],

  objectiveTracker: ui => [
    ui.column({ name: 'Objectives', at: 'right', x: -MARGIN, w: 400, gap: 8 }, [
      ui.text('Objectives', { name: 'Objectives title', size: 16, weight: 700, color: GOLD }),
      objective(ui, 1, 'Reach the lighthouse', true),
      objective(ui, 2, 'Find the lost key', false),
      objective(ui, 3, 'Open the sea gate', false),
    ]),
  ],

  minimapFrame: ui => [
    ui.panel({ name: 'Minimap', at: 'topRight', x: -MARGIN, y: MARGIN, w: 280, h: 324 }, [
      ui.image({
        name: 'Map',
        at: 'top',
        w: 280,
        h: 280,
        radius: 140,
        fill: SURFACE,
        stroke: LINE,
        strokeWidth: 3,
      }),
      ui.text('N', { name: 'North', at: 'top', y: 8, size: 18, weight: 700, color: GOLD }),
      ui.panel({ name: 'Player mark', at: 'top', y: 134, w: 12, h: 12, radius: 6, fill: ACCENT }),
      ui.text('Old harbour', { name: 'Area', at: 'bottom', size: 20, face: 'serif', bind: 'area' }),
    ]),
  ],

  damageOverlay: ui => [
    ui.panel({ ...FULL, name: 'Wound wash', fill: WOUND, opacity: 0.12 }),
    woundEdge(ui, 'Edge top', 'top', 14),
    woundEdge(ui, 'Edge bottom', 'bottom', 14),
    woundEdge(ui, 'Edge left', 'left', 10),
    woundEdge(ui, 'Edge right', 'right', 10),
    woundEdge(ui, 'Rim top', 'top', 6),
    woundEdge(ui, 'Rim bottom', 'bottom', 6),
    woundEdge(ui, 'Rim left', 'left', 4),
    woundEdge(ui, 'Rim right', 'right', 4),
  ],

  hotbar: ui => [hotbar(ui, 10, { at: 'bottom', y: -MARGIN }, 80)],

  compassStrip: ui => [
    plate(ui, { name: 'Compass', at: 'top', y: 24, w: 480, h: 56, radius: 6 }, [
      ui.row({ name: 'Heading line', at: 'center', h: 44, gap: 14, align: 'center' }, [
        ui.text('W', { name: 'Direction', size: 32, weight: 700, color: GOLD, bind: 'direction' }),
        ui.text('270', { name: 'Heading', size: 28, face: 'mono', bind: 'heading' }),
      ]),
      ui.panel({ name: 'Mark', at: 'top', w: 2, h: 10, fill: GOLD }),
    ]),
  ],

  killFeed: ui => [
    ui.column(
      { name: 'Kill feed', at: 'topRight', x: -MARGIN, y: MARGIN, w: 460, gap: 6, align: 'end' },
      [
        feed(ui, 1, 'Alex > Sam (rifle)'),
        feed(ui, 2, 'Noa > Kim (grenade)'),
        feed(ui, 3, 'Sam > Alex (knife)'),
        feed(ui, 4, 'Lou > Ben (sniper)'),
      ],
    ),
  ],

  holdProgress: ui => [
    ui.column({ name: 'Hold', at: 'center', y: 96, w: 320, gap: 6, align: 'center' }, [
      ui.text('Hacking...', { name: 'Hold words', size: 18, bind: 'holdLabel' }),
      ui.bar(45, { name: 'Hold progress', w: FILL, h: 8, color: SHIELD, bind: 'holdProgress' }),
    ]),
  ],

  eventBanner: ui => [
    plate(ui, { name: 'Banner', at: 'center', y: -180, w: FILL, h: 170 }, [
      ui.column({ name: 'Banner words', ...FULL, align: 'center', justify: 'center', gap: 4 }, [
        ui.text('Round 1', { name: 'Banner title', size: 72, weight: 700, bind: 'bannerTitle' }),
        ui.text('Fight!', { name: 'Banner line', size: 28, color: GOLD, bind: 'bannerLine' }),
      ]),
    ]),
  ],
} satisfies Record<string, Build>
