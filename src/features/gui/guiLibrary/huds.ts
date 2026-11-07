import type { UiElement } from '@shared/domain/ui'
import {
  ACCENT,
  BLACK,
  FILL,
  FULL,
  GOLD,
  HEALTH,
  INK,
  LINE,
  MANA,
  MARGIN,
  MUTED,
  RAISED,
  SHIELD,
  STAMINA,
  SURFACE,
  card,
  crosshair,
  gauge,
  hotbar,
  percent,
  plate,
  stat,
  type Build,
  type Kit,
} from './kit'

/**
 * One HUD per genre. Readings only, on purpose: an interface holding a control or an action is a
 * menu, which takes every press from the game (`guiLayer`), and a HUD must leave the hand to it.
 */

const HUD_GREEN = '#3dff9e'
const FIGHT_YELLOW = '#f5c542'
const FIGHT_LOST = '#5a1416'

/** A small coloured sign and a figure beside it. */
const counter = (ui: Kit, name: string, color: string, value: string, key: string): UiElement =>
  ui.row({ name: `${name} counter`, h: 48, gap: 10, align: 'center' }, [
    ui.image({
      name: `${name} icon`,
      w: 36,
      h: 36,
      radius: 18,
      fill: color,
      stroke: INK,
      strokeWidth: 2,
    }),
    ui.text(value, { name, size: 32, weight: 700, face: 'mono', wrap: false, bind: key }),
  ])

/** A strip's resource: a square of its colour, its name, its figure. */
const resource = (ui: Kit, name: string, color: string, value: string, key: string): UiElement =>
  ui.row({ name: `${name} resource`, h: 32, gap: 8, align: 'center' }, [
    ui.panel({ name: `${name} icon`, w: 18, h: 18, radius: 4, fill: color }),
    ui.text(name, { name: `${name} label`, size: 14, color: MUTED }),
    ui.text(value, { name, size: 20, weight: 700, face: 'mono', wrap: false, bind: key }),
  ])

const minimap = (ui: Kit, x: number, size: number): UiElement =>
  ui.image({
    name: 'Minimap',
    at: 'bottomLeft',
    x,
    y: -MARGIN,
    w: size,
    h: size,
    fill: SURFACE,
    stroke: LINE,
    radius: 8,
  })

export const HUD_GENRES = {
  hudShooter: ui => [
    crosshair(ui),
    ui.text('02:45', {
      name: 'Round time',
      at: 'top',
      y: MARGIN,
      size: 32,
      weight: 700,
      face: 'mono',
      bind: 'time',
    }),
    stat(ui, 'Score', '1200', 'score', {
      at: 'topRight',
      x: -MARGIN,
      y: MARGIN,
      w: 240,
      align: 'end',
    }),
    ui.column({ name: 'Vitals', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 360, gap: 12 }, [
      gauge(ui, 'Health', 'health', HEALTH, 85),
      gauge(ui, 'Armor', 'armor', SHIELD, 40),
    ]),
    ui.column({ name: 'Weapon', at: 'bottomRight', x: -MARGIN, y: -MARGIN, w: 420, align: 'end' }, [
      ui.text('Assault rifle', { name: 'Weapon name', size: 20, color: MUTED, bind: 'weapon' }),
      ui.row({ name: 'Magazine', h: 92, gap: 12, align: 'end' }, [
        ui.text('30', { name: 'Ammo', size: 72, weight: 700, face: 'mono', bind: 'ammo' }),
        ui.text('90', { name: 'Reserve', size: 28, face: 'mono', color: MUTED, bind: 'reserve' }),
      ]),
    ]),
  ],

  hudRpg: ui => [
    ui.row(
      { name: 'Character', at: 'topLeft', x: MARGIN, y: MARGIN, h: 112, gap: 16, align: 'center' },
      [
        ui.image({
          name: 'Portrait',
          w: 104,
          h: 104,
          radius: 52,
          fill: RAISED,
          stroke: GOLD,
          strokeWidth: 2,
        }),
        ui.column({ name: 'Vitals', w: 340, gap: 6 }, [
          ui.row({ name: 'Identity', w: FILL, h: 30, align: 'center' }, [
            ui.text('Hero', {
              name: 'Name',
              size: 22,
              weight: 700,
              face: 'serif',
              bind: 'playerName',
            }),
            ui.spacer(),
            ui.text('Lv 12', { name: 'Level', size: 16, color: GOLD, bind: 'level' }),
          ]),
          ui.bar(80, { name: 'Health', w: FILL, h: 16, color: HEALTH, bind: 'health' }),
          ui.bar(55, { name: 'Mana', w: FILL, h: 12, color: MANA, bind: 'mana' }),
        ]),
      ],
    ),
    ui.column(
      { name: 'Quest', at: 'topRight', x: -MARGIN, y: MARGIN, w: 380, gap: 4, align: 'end' },
      [
        ui.text('Current quest', { name: 'Quest label', size: 14, weight: 700, color: GOLD }),
        ui.text('Find the lost key', {
          name: 'Quest name',
          w: FILL,
          size: 20,
          face: 'serif',
          align: 'right',
          bind: 'quest',
        }),
      ],
    ),
    hotbar(ui, 8, { at: 'bottom', y: -22 }),
    ui.bar(40, { name: 'Experience', at: 'bottomLeft', w: FILL, h: 8, color: GOLD, bind: 'xp' }),
  ],

  hudRacing: ui => [
    ui.column({ name: 'Lap times', at: 'topLeft', x: MARGIN, y: MARGIN, gap: 10 }, [
      stat(ui, 'Lap', '2 / 3', 'lap'),
      stat(ui, 'Time', '01:23.45', 'lapTime', {}, 24),
      stat(ui, 'Best', '01:20.11', 'bestLap', {}, 24),
    ]),
    stat(
      ui,
      'Position',
      '3 / 12',
      'position',
      {
        at: 'topRight',
        x: -MARGIN,
        y: MARGIN,
        w: 300,
        align: 'end',
      },
      56,
    ),
    ui.image({
      name: 'Track map',
      at: 'bottomLeft',
      x: MARGIN,
      y: -MARGIN,
      w: 260,
      h: 260,
      stroke: LINE,
      radius: 8,
    }),
    ui.column(
      { name: 'Dash', at: 'bottomRight', x: -MARGIN, y: -MARGIN, w: 380, gap: 6, align: 'end' },
      [
        ui.row({ name: 'Speedometer', h: 124, gap: 12, align: 'end' }, [
          ui.text('128', { name: 'Speed', size: 96, weight: 700, face: 'mono', bind: 'speed' }),
          ui.text('km/h', { name: 'Speed unit', size: 24, color: MUTED }),
        ]),
        ui.row({ name: 'Gearbox', w: FILL, h: 32, gap: 12, align: 'center' }, [
          ui.text('4', {
            name: 'Gear',
            size: 24,
            weight: 700,
            face: 'mono',
            color: GOLD,
            bind: 'gear',
          }),
          ui.bar(62, { name: 'Revs', w: FILL, h: 12, color: HEALTH, bind: 'revs' }),
        ]),
        gauge(ui, 'Boost', 'boost', SHIELD, 50, 10),
      ],
    ),
  ],

  hudPlatformer: ui => [
    ui.row(
      {
        name: 'Top bar',
        at: 'top',
        y: MARGIN,
        w: percent(92),
        h: 64,
        align: 'center',
        justify: 'between',
      },
      [
        counter(ui, 'Lives', HEALTH, '3', 'lives'),
        counter(ui, 'Coins', GOLD, '25', 'coins'),
        stat(ui, 'Score', '001200', 'score'),
        stat(ui, 'World', '1-1', 'world'),
        stat(ui, 'Time', '300', 'time'),
      ],
    ),
  ],

  hudSurvival: ui => [
    ui.panel({ name: 'Aim dot', at: 'center', w: 4, h: 4, radius: 2, fill: INK }),
    ui.column({ name: 'Vitals', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 300, gap: 8 }, [
      gauge(ui, 'Health', 'health', HEALTH, 90, 10),
      gauge(ui, 'Hunger', 'hunger', '#e8963a', 60, 10),
      gauge(ui, 'Thirst', 'thirst', SHIELD, 45, 10),
      gauge(ui, 'Stamina', 'stamina', STAMINA, 75, 10),
    ]),
    ui.column({ name: 'Clock', at: 'topRight', x: -MARGIN, y: MARGIN, w: 240, align: 'end' }, [
      ui.text('Day 12', { name: 'Day', size: 24, weight: 700, bind: 'day' }),
      ui.text('18:40', { name: 'Time', size: 32, face: 'mono', bind: 'time' }),
      ui.text('-4 C', { name: 'Temperature', size: 18, color: SHIELD, bind: 'temperature' }),
    ]),
    hotbar(ui, 6, { at: 'bottom', y: -MARGIN }, 64),
  ],

  hudStrategy: ui => [
    plate(
      ui,
      { name: 'Resources', at: 'top', w: FILL, h: 52 },
      [
        ui.row({ name: 'Stocks', ...FULL, pad: [0, 24], gap: 32, align: 'center' }, [
          resource(ui, 'Gold', GOLD, '1250', 'gold'),
          resource(ui, 'Wood', '#a9763f', '640', 'wood'),
          resource(ui, 'Stone', MUTED, '320', 'stone'),
          resource(ui, 'Food', STAMINA, '480', 'food'),
          ui.spacer(),
          resource(ui, 'Population', ACCENT, '42 / 60', 'population'),
        ]),
      ],
      0.9,
    ),
    minimap(ui, MARGIN, 240),
    card(ui, { name: 'Selection', at: 'bottom', y: -MARGIN, w: 720, h: 168 }, [
      ui.row({ name: 'Selected unit', ...FULL, pad: 16, gap: 16, align: 'center' }, [
        ui.image({ name: 'Unit portrait', w: 128, h: 128, fill: RAISED, stroke: LINE, radius: 6 }),
        ui.column({ name: 'Unit details', w: FILL, gap: 8 }, [
          ui.text('Knight', { name: 'Unit name', size: 24, weight: 700, bind: 'unitName' }),
          ui.bar(70, { name: 'Unit health', w: FILL, h: 14, color: STAMINA, bind: 'unitHealth' }),
          ui.text('Attack 12   Armor 6   Speed 3', {
            name: 'Unit stats',
            size: 16,
            color: MUTED,
            bind: 'unitStats',
          }),
        ]),
      ]),
    ]),
  ],

  hudSports: ui => [
    card(ui, { name: 'Scoreboard', at: 'top', y: 24, w: 680, h: 64, radius: 6 }, [
      ui.row({ name: 'Score line', ...FULL, pad: [0, 12], gap: 16, align: 'center' }, [
        ui.panel({ name: 'Home colour', w: 8, h: 40, fill: ACCENT }),
        ui.text('HOME', { name: 'Home team', size: 24, weight: 700, bind: 'homeTeam' }),
        ui.spacer(),
        ui.text('2', {
          name: 'Home score',
          size: 36,
          weight: 700,
          face: 'mono',
          bind: 'homeScore',
        }),
        ui.text('-', { name: 'Score dash', size: 28, color: MUTED }),
        ui.text('1', {
          name: 'Away score',
          size: 36,
          weight: 700,
          face: 'mono',
          bind: 'awayScore',
        }),
        ui.spacer(),
        ui.text('AWAY', { name: 'Away team', size: 24, weight: 700, bind: 'awayTeam' }),
        ui.panel({ name: 'Away colour', w: 8, h: 40, fill: HEALTH }),
      ]),
    ]),
    ui.row({ name: 'Match clock', at: 'top', y: 96, h: 36, gap: 12, align: 'center' }, [
      ui.text('45:00', { name: 'Clock', size: 24, weight: 700, face: 'mono', bind: 'clock' }),
      ui.text('1st half', { name: 'Period', size: 18, color: MUTED, bind: 'period' }),
    ]),
  ],

  // The right-hand bar drains towards its outer edge as the left one does: what grows from the
  // left is the loss, so its "fill" is the dark colour and it reads the damage, not the health.
  hudFighting: ui => [
    ui.column({ name: 'Player 1', at: 'topLeft', x: MARGIN, y: MARGIN, w: percent(42), gap: 6 }, [
      ui.bar(85, {
        name: 'P1 health',
        w: FILL,
        h: 28,
        color: FIGHT_YELLOW,
        track: FIGHT_LOST,
        bind: 'p1Health',
      }),
      ui.row({ name: 'P1 details', w: FILL, h: 32, gap: 8, align: 'center' }, [
        ui.text('Player 1', { name: 'P1 name', size: 24, weight: 700, bind: 'p1Name' }),
        ui.spacer(),
        ui.panel({ name: 'P1 round 1', w: 16, h: 16, radius: 8, fill: GOLD }),
        ui.panel({ name: 'P1 round 2', w: 16, h: 16, radius: 8, stroke: GOLD }),
      ]),
    ]),
    ui.text('99', {
      name: 'Timer',
      at: 'top',
      y: MARGIN - 8,
      size: 72,
      weight: 700,
      face: 'mono',
      bind: 'time',
    }),
    ui.column({ name: 'Player 2', at: 'topRight', x: -MARGIN, y: MARGIN, w: percent(42), gap: 6 }, [
      ui.bar(25, {
        name: 'P2 damage',
        w: FILL,
        h: 28,
        color: FIGHT_LOST,
        track: FIGHT_YELLOW,
        bind: 'p2Damage',
      }),
      ui.row({ name: 'P2 details', w: FILL, h: 32, gap: 8, align: 'center' }, [
        ui.panel({ name: 'P2 round 1', w: 16, h: 16, radius: 8, stroke: GOLD }),
        ui.panel({ name: 'P2 round 2', w: 16, h: 16, radius: 8, stroke: GOLD }),
        ui.spacer(),
        ui.text('Player 2', { name: 'P2 name', size: 24, weight: 700, bind: 'p2Name' }),
      ]),
    ]),
  ],

  hudFlight: ui => [
    ui.panel({ name: 'Flight marker', at: 'center', w: 120, h: 40 }, [
      ui.panel({
        name: 'Marker ring',
        at: 'center',
        w: 28,
        h: 28,
        radius: 14,
        stroke: HUD_GREEN,
        strokeWidth: 2,
      }),
      ui.panel({ name: 'Marker left wing', at: 'left', w: 36, h: 2, fill: HUD_GREEN }),
      ui.panel({ name: 'Marker right wing', at: 'right', w: 36, h: 2, fill: HUD_GREEN }),
    ]),
    ui.column({ name: 'Heading readout', at: 'top', y: MARGIN, w: 200, align: 'center' }, [
      ui.text('HDG', { name: 'Heading label', size: 16, color: HUD_GREEN }),
      ui.text('270', {
        name: 'Heading',
        size: 36,
        face: 'mono',
        color: HUD_GREEN,
        bind: 'heading',
      }),
    ]),
    ui.column({ name: 'Speed readout', at: 'left', x: 180, w: 200, align: 'start' }, [
      ui.text('SPEED kt', { name: 'Speed label', size: 16, color: HUD_GREEN }),
      ui.text('320', { name: 'Speed', size: 48, face: 'mono', color: HUD_GREEN, bind: 'speed' }),
    ]),
    ui.column({ name: 'Altitude readout', at: 'right', x: -180, w: 240, align: 'end' }, [
      ui.text('ALT ft', { name: 'Altitude label', size: 16, color: HUD_GREEN }),
      ui.text('12400', {
        name: 'Altitude',
        size: 48,
        face: 'mono',
        color: HUD_GREEN,
        bind: 'altitude',
      }),
    ]),
    ui.column({ name: 'Engine', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 320, gap: 4 }, [
      ui.text('THROTTLE', { name: 'Throttle label', size: 14, color: HUD_GREEN }),
      ui.bar(70, {
        name: 'Throttle',
        w: FILL,
        h: 10,
        color: HUD_GREEN,
        track: BLACK,
        bind: 'throttle',
      }),
    ]),
    ui.column(
      { name: 'Systems', at: 'bottomRight', x: -MARGIN, y: -MARGIN, w: 240, align: 'end' },
      [
        ui.text('GEAR UP', {
          name: 'Gear',
          size: 20,
          face: 'mono',
          color: HUD_GREEN,
          bind: 'gear',
        }),
        ui.text('FLAPS 0', {
          name: 'Flaps',
          size: 20,
          face: 'mono',
          color: HUD_GREEN,
          bind: 'flaps',
        }),
      ],
    ),
  ],

  hudSpace: ui => [
    ui.panel(
      { name: 'Reticle', at: 'center', w: 72, h: 72, radius: 36, stroke: SHIELD, strokeWidth: 2 },
      [ui.panel({ name: 'Reticle dot', at: 'center', w: 4, h: 4, radius: 2, fill: SHIELD })],
    ),
    ui.column({ name: 'Ship', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 340, gap: 8 }, [
      gauge(ui, 'Shields', 'shields', SHIELD, 90, 10),
      gauge(ui, 'Hull', 'hull', HEALTH, 70, 10),
      gauge(ui, 'Energy', 'energy', GOLD, 55, 10),
    ]),
    ui.column({ name: 'Velocity', at: 'bottom', y: -MARGIN, w: 300, align: 'center', gap: 4 }, [
      ui.text('240 m/s', { name: 'Speed', size: 32, face: 'mono', weight: 700, bind: 'speed' }),
      ui.bar(60, { name: 'Throttle', w: FILL, h: 8, color: SHIELD, bind: 'throttle' }),
    ]),
    card(ui, { name: 'Target', at: 'topRight', x: -MARGIN, y: MARGIN, w: 340, h: 124 }, [
      ui.column({ name: 'Target details', ...FULL, pad: 14, gap: 6 }, [
        ui.text('Corsair', {
          name: 'Target name',
          size: 22,
          weight: 700,
          color: HEALTH,
          bind: 'targetName',
        }),
        ui.text('2.4 km', {
          name: 'Target distance',
          size: 16,
          face: 'mono',
          color: MUTED,
          bind: 'targetDistance',
        }),
        ui.bar(45, { name: 'Target hull', w: FILL, h: 10, color: HEALTH, bind: 'targetHull' }),
      ]),
    ]),
    ui.image({
      name: 'Radar',
      at: 'bottomRight',
      x: -MARGIN,
      y: -MARGIN,
      w: 240,
      h: 240,
      radius: 120,
      fill: SURFACE,
      stroke: SHIELD,
      strokeWidth: 2,
    }),
  ],

  hudTowerDefense: ui => [
    ui.row(
      { name: 'Stocks', at: 'topLeft', x: MARGIN, y: MARGIN, h: 48, gap: 32, align: 'center' },
      [counter(ui, 'Lives', HEALTH, '20', 'lives'), counter(ui, 'Gold', GOLD, '350', 'gold')],
    ),
    ui.column({ name: 'Wave', at: 'top', y: MARGIN, w: 420, align: 'center', gap: 6 }, [
      ui.text('Wave 3 / 20', { name: 'Wave number', size: 28, weight: 700, bind: 'wave' }),
      ui.bar(35, { name: 'Wave progress', w: FILL, h: 12, color: HEALTH, bind: 'waveProgress' }),
    ]),
    stat(ui, 'Next wave', '00:18', 'nextWave', {
      at: 'topRight',
      x: -MARGIN,
      y: MARGIN,
      w: 240,
      align: 'end',
    }),
  ],

  hudTycoon: ui => [
    plate(
      ui,
      { name: 'Economy', at: 'top', w: FILL, h: 64 },
      [
        ui.row({ name: 'Figures', ...FULL, pad: [0, 24], gap: 48, align: 'center' }, [
          ui.text('$ 125,400', {
            name: 'Money',
            size: 28,
            weight: 700,
            face: 'mono',
            color: STAMINA,
            bind: 'money',
          }),
          ui.text('12 Mar 1998', { name: 'Date', size: 20, color: MUTED, bind: 'date' }),
          ui.spacer(),
          resource(ui, 'Population', ACCENT, '8,240', 'population'),
          ui.column({ name: 'Happiness gauge', w: 240, gap: 2 }, [
            ui.text('Happiness', { name: 'Happiness label', size: 13, color: MUTED }),
            ui.bar(72, { name: 'Happiness', w: FILL, h: 10, color: GOLD, bind: 'happiness' }),
          ]),
        ]),
      ],
      0.9,
    ),
    plate(
      ui,
      { name: 'News ticker', at: 'bottom', w: FILL, h: 44 },
      [
        ui.text('A new factory opens downtown', {
          name: 'News',
          at: 'left',
          x: 24,
          size: 18,
          wrap: false,
          bind: 'news',
        }),
      ],
      0.8,
    ),
  ],

  hudStealth: ui => [
    ui.column({ name: 'Awareness', at: 'top', y: MARGIN, w: 360, align: 'center', gap: 6 }, [
      ui.text('Hidden', {
        name: 'Awareness state',
        size: 22,
        weight: 700,
        color: STAMINA,
        bind: 'awareness',
      }),
      ui.bar(20, { name: 'Detection', w: FILL, h: 8, color: GOLD, bind: 'detection' }),
    ]),
    ui.column({ name: 'Vitals', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 280 }, [
      gauge(ui, 'Health', 'health', HEALTH, 80, 8),
    ]),
    ui.column({ name: 'Noise', at: 'bottom', y: -MARGIN, w: 240, align: 'center', gap: 4 }, [
      ui.text('Noise', { name: 'Noise label', size: 14, color: MUTED }),
      ui.bar(15, { name: 'Noise level', w: FILL, h: 6, color: INK, bind: 'noise' }),
    ]),
    ui.column(
      { name: 'Gadgets', at: 'bottomRight', x: -MARGIN, y: -MARGIN, w: 240, align: 'end' },
      [
        ui.text('Smoke x2', { name: 'Gadget 1', size: 20, face: 'mono', bind: 'gadget1' }),
        ui.text('Darts x5', { name: 'Gadget 2', size: 20, face: 'mono', bind: 'gadget2' }),
      ],
    ),
  ],

  hudHorror: ui => [
    ui.column({ name: 'Lamp', at: 'bottomLeft', x: MARGIN, y: -MARGIN, w: 180, gap: 4 }, [
      ui.text('Battery', { name: 'Battery label', size: 13, color: MUTED, face: 'serif' }),
      ui.bar(40, {
        name: 'Battery',
        w: FILL,
        h: 6,
        color: '#d9c98a',
        track: BLACK,
        bind: 'battery',
      }),
    ]),
    ui.text('I should not have come here...', {
      name: 'Thought',
      at: 'bottom',
      y: -96,
      w: 900,
      size: 22,
      face: 'serif',
      align: 'center',
      color: MUTED,
      bind: 'thought',
    }),
  ],

  hudPuzzle: ui => [
    ui.row(
      { name: 'Top bar', at: 'top', y: MARGIN, w: 900, h: 72, align: 'center', justify: 'between' },
      [
        stat(ui, 'Level', '14', 'level'),
        stat(ui, 'Moves', '23', 'moves'),
        ui.column({ name: 'Goal', w: 300, gap: 4 }, [
          ui.text('Goal', { name: 'Goal label', size: 14, weight: 700, color: MUTED }),
          ui.bar(60, { name: 'Goal progress', w: FILL, h: 14, color: GOLD, bind: 'goal' }),
        ]),
        stat(ui, 'Score', '8450', 'score'),
      ],
    ),
  ],
} satisfies Record<string, Build>
