import type { UiElement } from '@shared/domain/ui'
import {
  BLACK,
  FILL,
  FULL,
  GOLD,
  HEALTH,
  INK,
  LINE,
  MARGIN,
  MUTED,
  RAISED,
  backdrop,
  card,
  crosshair,
  entry,
  footer,
  keycap,
  percent,
  veil,
  type Box,
  type Build,
  type Kit,
} from './kit'

/** What a story is told with: dialogues, and what cinema lays over a picture. */

const PAPER = '#e9dfc7'
const PAPER_INK = '#2b2318'

const speaker = (ui: Kit): UiElement =>
  ui.text('Speaker', { name: 'Speaker', size: 24, weight: 700, color: GOLD, bind: 'speaker' })

const speech = (ui: Kit): UiElement =>
  ui.text('What this character says, on one or two lines of the box.', {
    name: 'Line',
    w: FILL,
    size: 24,
    bind: 'line',
  })

const portrait = (ui: Kit): UiElement =>
  ui.image({ name: 'Portrait', w: 192, h: 192, fill: RAISED, stroke: LINE, radius: 8 })

/** An L in a corner of the picture, as a camera's frame marks it. */
const corner = (
  ui: Kit,
  name: string,
  at: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight',
) => {
  const x = at === 'topLeft' || at === 'bottomLeft' ? 64 : -64
  const y = at === 'topLeft' || at === 'topRight' ? 64 : -64
  return ui.panel({ name, at, x, y, w: 80, h: 80 }, [
    ui.panel({ name: `${name} across`, at, w: 80, h: 3, fill: INK }),
    ui.panel({ name: `${name} down`, at, w: 3, h: 80, fill: INK }),
  ])
}

/** A frame around the middle of the picture, with its name in the corner given. */
const safeArea = (
  ui: Kit,
  name: string,
  share: number,
  color: string,
  at: 'topLeft' | 'topRight',
): UiElement =>
  ui.panel(
    { name, at: 'center', w: percent(share), h: percent(share), stroke: color, opacity: 0.8 },
    [
      ui.text(name, {
        name: `${name} label`,
        at,
        y: 4,
        x: at === 'topLeft' ? 8 : -8,
        size: 14,
        color,
      }),
    ],
  )

const third = (ui: Kit, name: string): UiElement =>
  ui.panel({ name, w: FILL, h: FILL, stroke: INK, opacity: 0.45 })

const bar = (ui: Kit, name: string, box: Box): UiElement => ui.panel({ name, fill: BLACK, ...box })

export const DIALOGUE_TEMPLATES = {
  dialogueBox: ui => [
    card(ui, { name: 'Dialogue', at: 'bottom', y: -MARGIN, w: percent(75), h: 240, radius: 10 }, [
      ui.row({ name: 'Dialogue layout', ...FULL, pad: 24, gap: 24 }, [
        portrait(ui),
        ui.column({ name: 'Speech', w: FILL, h: FILL, gap: 10 }, [
          speaker(ui),
          speech(ui),
          ui.spacer(),
          footer(ui, [ui.button('Next', 'next', { h: 44, size: 18 })]),
        ]),
      ]),
    ]),
  ],

  dialogueChoices: ui => [
    card(ui, { name: 'Dialogue', at: 'bottom', y: -MARGIN, w: percent(75), h: 372, radius: 10 }, [
      ui.row({ name: 'Dialogue layout', ...FULL, pad: 24, gap: 24 }, [
        portrait(ui),
        ui.column({ name: 'Speech', w: FILL, h: FILL, gap: 10 }, [
          speaker(ui),
          speech(ui),
          ui.column({ name: 'Choices', w: FILL, gap: 8 }, [
            entry(ui, 'I will help you.', 'choice1', { h: 52, size: 20 }),
            entry(ui, 'What is in it for me?', 'choice2', { h: 52, size: 20 }),
            entry(ui, 'Leave me alone.', 'choice3', { h: 52, size: 20 }),
          ]),
        ]),
      ]),
    ]),
  ],

  subtitles: ui => [
    ui.column(
      { name: 'Subtitles', at: 'bottom', y: -96, w: percent(62), align: 'center', gap: 4 },
      [
        ui.text('Speaker', {
          name: 'Speaker',
          size: 20,
          weight: 700,
          color: GOLD,
          bind: 'speaker',
        }),
        ui.text('What is said at this moment, on one line.', {
          name: 'Subtitle',
          size: 30,
          align: 'center',
          wrap: true,
          fill: BLACK,
          pad: [6, 16],
          radius: 4,
          bind: 'subtitle',
        }),
      ],
    ),
  ],

  visualNovel: ui => [
    ui.image({
      name: 'Left character',
      at: 'bottomLeft',
      x: 180,
      w: 400,
      h: percent(80),
      stroke: LINE,
    }),
    ui.image({
      name: 'Right character',
      at: 'bottomRight',
      x: -180,
      w: 400,
      h: percent(80),
      stroke: LINE,
    }),
    ui.panel({ name: 'Text band', at: 'bottom', w: FILL, h: 280, fill: '#10141a', stroke: LINE }, [
      ui.column({ name: 'Narration', ...FULL, pad: [20, 120], gap: 10 }, [
        speaker(ui),
        speech(ui),
        ui.spacer(),
        ui.row({ name: 'Story controls', w: FILL, h: 44, gap: 8, align: 'center' }, [
          ui.button('Log', 'log', { h: 44, size: 16 }),
          ui.button('Auto', 'auto', { h: 44, size: 16 }),
          ui.button('Skip', 'skip', { h: 44, size: 16 }),
          ui.button('Save', 'save', { h: 44, size: 16 }),
          ui.spacer(),
          ui.button('Next', 'next', { h: 44, size: 18, fill: GOLD, color: BLACK }),
        ]),
      ]),
    ]),
  ],

  tutorialHint: ui => [
    card(ui, { name: 'Tip', at: 'topLeft', x: MARGIN, y: MARGIN, w: 540, h: 196 }, [
      ui.column({ name: 'Tip layout', ...FULL, pad: 20, gap: 10 }, [
        ui.text('How to move', { name: 'Tip title', size: 22, weight: 700, color: GOLD }),
        ui.text('Walk with these keys and look around with the mouse.', {
          name: 'Tip words',
          w: FILL,
          size: 18,
          color: MUTED,
        }),
        ui.spacer(),
        ui.row({ name: 'Tip keys', w: FILL, h: 44, gap: 6, align: 'center' }, [
          keycap(ui, 'W'),
          keycap(ui, 'A'),
          keycap(ui, 'S'),
          keycap(ui, 'D'),
          ui.spacer(),
          ui.button('Got it', 'dismiss', { h: 44, size: 18 }),
        ]),
      ]),
    ]),
  ],

  readableNote: ui => [
    veil(ui),
    ui.panel({ name: 'Page', at: 'center', w: 760, h: percent(88), fill: PAPER, radius: 4 }, [
      ui.column({ name: 'Page layout', ...FULL, pad: [40, 56], gap: 16 }, [
        ui.text('A letter, torn at the corner', {
          name: 'Note title',
          size: 32,
          face: 'serif',
          weight: 700,
          color: PAPER_INK,
        }),
        ui.panel({ name: 'Note rule', w: FILL, h: 1, fill: PAPER_INK, opacity: 0.4 }),
        ui.text(
          'My dear friend,\n\nBy the time this reaches you the harbour will be closed. Take the road by the old mill and speak to nobody on the way.\n\nThe key is where we left it.',
          { name: 'Note words', w: FILL, size: 24, face: 'serif', color: PAPER_INK },
        ),
        ui.spacer(),
        footer(ui, [
          ui.button('Close', 'close', { h: 48, fill: PAPER_INK, stroke: PAPER_INK, color: PAPER }),
        ]),
      ]),
    ]),
  ],
} satisfies Record<string, Build>

export const CINEMA_TEMPLATES = {
  // 12.8 % a side is what a 2.39:1 picture leaves of a 16:9 screen.
  letterbox: ui => [
    bar(ui, 'Top bar', { at: 'top', w: FILL, h: percent(12.8) }),
    bar(ui, 'Bottom bar', { at: 'bottom', w: FILL, h: percent(12.8) }),
  ],

  // 12.5 % a side is what a 4:3 picture leaves of a 16:9 screen.
  pillarbox: ui => [
    bar(ui, 'Left bar', { at: 'left', w: percent(12.5), h: FILL }),
    bar(ui, 'Right bar', { at: 'right', w: percent(12.5), h: FILL }),
  ],

  titleCard: ui => [
    backdrop(ui),
    ui.column({ name: 'Title block', at: 'center', w: percent(90), gap: 24, align: 'center' }, [
      ui.text('The Long Night', { name: 'Title', size: 112, face: 'serif', weight: 700 }),
      ui.panel({ name: 'Title rule', w: 240, h: 2, fill: GOLD }),
      ui.text('A story in three acts', { name: 'Subtitle', size: 32, color: MUTED }),
    ]),
  ],

  chapterCard: ui => [
    ui.column({ name: 'Chapter', at: 'bottomLeft', x: 120, y: -180, gap: 8 }, [
      ui.text('Chapter one', { name: 'Chapter number', size: 24, weight: 700, color: GOLD }),
      ui.text('The Harbour', { name: 'Chapter name', size: 80, face: 'serif', weight: 700 }),
    ]),
  ],

  lowerThird: ui => [
    ui.row(
      { name: 'Lower third', at: 'bottomLeft', x: 120, y: -140, h: 96, gap: 18, align: 'center' },
      [
        ui.panel({ name: 'Lower third accent', w: 6, h: 96, fill: GOLD }),
        ui.column({ name: 'Caption', gap: 2 }, [
          ui.text('Old Harbour', {
            name: 'Place',
            size: 40,
            face: 'serif',
            weight: 700,
            bind: 'place',
          }),
          ui.text('Marseille, October 1944', {
            name: 'Date',
            size: 22,
            color: MUTED,
            bind: 'date',
          }),
        ]),
      ],
    ),
  ],

  quoteCard: ui => [
    backdrop(ui),
    ui.column(
      { name: 'Quote', at: 'center', w: 1200, h: 360, gap: 28, align: 'center', justify: 'center' },
      [
        ui.text('All that we see or seem is but a dream within a dream.', {
          name: 'Quote words',
          w: FILL,
          size: 48,
          face: 'serif',
          align: 'center',
        }),
        ui.text('Edgar Allan Poe', { name: 'Quote author', size: 24, color: MUTED }),
      ],
    ),
  ],

  skipPrompt: ui => [
    ui.button('Skip', 'skip', {
      name: 'Skip',
      at: 'bottomRight',
      x: -MARGIN,
      y: -MARGIN,
      w: 160,
      h: 52,
      fill: BLACK,
      color: MUTED,
    }),
  ],

  cameraViewfinder: ui => [
    corner(ui, 'Corner top left', 'topLeft'),
    corner(ui, 'Corner top right', 'topRight'),
    corner(ui, 'Corner bottom left', 'bottomLeft'),
    corner(ui, 'Corner bottom right', 'bottomRight'),
    crosshair(ui),
    ui.row({ name: 'Recording', at: 'topLeft', x: 100, y: 88, h: 36, gap: 10, align: 'center' }, [
      ui.panel({ name: 'Recording light', w: 18, h: 18, radius: 9, fill: HEALTH }),
      ui.text('REC', { name: 'Recording words', size: 24, weight: 700 }),
    ]),
    ui.text('00:00:12:08', {
      name: 'Timecode',
      at: 'topRight',
      x: -100,
      y: 88,
      size: 28,
      face: 'mono',
      bind: 'timecode',
    }),
    ui.text('ISO 800   f/2.8   1/50', {
      name: 'Exposure',
      at: 'bottomLeft',
      x: 100,
      y: -88,
      size: 22,
      face: 'mono',
      bind: 'exposure',
    }),
    ui.bar(80, {
      name: 'Battery',
      at: 'bottomRight',
      x: -100,
      y: -94,
      w: 96,
      h: 16,
      color: INK,
      bind: 'battery',
    }),
  ],

  framingGuides: ui => [
    ui.row({ ...FULL, name: 'Thirds across' }, [
      third(ui, 'Third left'),
      third(ui, 'Third middle'),
      third(ui, 'Third right'),
    ]),
    ui.column({ ...FULL, name: 'Thirds down' }, [
      third(ui, 'Third top'),
      third(ui, 'Third centre'),
      third(ui, 'Third bottom'),
    ]),
    safeArea(ui, 'Action safe', 93, GOLD, 'topLeft'),
    safeArea(ui, 'Title safe', 90, HEALTH, 'topRight'),
  ],
} satisfies Record<string, Build>
