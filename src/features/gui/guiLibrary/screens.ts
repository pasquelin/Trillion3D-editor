import type { UiElement } from '@shared/domain/ui'
import {
  ACCENT,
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
  SURFACE,
  backdrop,
  card,
  entry,
  footer,
  gauge,
  heading,
  line,
  percent,
  slot,
  stat,
  veil,
  type Build,
  type Kit,
  type Words,
  PRIMARY,
} from './kit'

/** The full screens a game goes through, those of a role-playing game, and those of a phone. */

const DIMMED: Words = { fill: SURFACE, color: MUTED }

/**
 * A screen's frame: an opaque backdrop, a title over a line, what it holds, what ends it. The body
 * takes the room the rest leaves, so a row told to `FILL` follows the height of the screen.
 */
const screen = (
  ui: Kit,
  title: string,
  body: readonly UiElement[],
  buttons: readonly UiElement[],
): readonly UiElement[] => [
  backdrop(ui, '#0d1117'),
  ui.column({ name: 'Screen', ...FULL, pad: [32, 96], gap: 12 }, [
    ...heading(ui, title),
    ui.column({ name: 'Body', w: FILL, h: FILL, gap: 12 }, body),
    footer(ui, buttons),
  ]),
]

const back = (ui: Kit): UiElement => ui.button('Back', 'back', { h: 52 })

const gold = (ui: Kit): UiElement =>
  ui.text('Gold 1250', { name: 'Gold', size: 22, face: 'mono', color: GOLD, bind: 'gold' })

const stars = (ui: Kit, name: string, earned: number): UiElement =>
  ui.row(
    { name, at: 'bottom', y: -16, h: 18, gap: 6, align: 'center' },
    [1, 2, 3].map(rank =>
      ui.panel({
        name: `${name} ${rank}`,
        w: 16,
        h: 16,
        radius: 8,
        fill: rank <= earned ? GOLD : undefined,
        stroke: GOLD,
      }),
    ),
  )

/** A level not reached yet shows so, and its presses do nothing until a script turns it on. */
const levelTile = (ui: Kit, level: number, earned: number, locked: boolean): UiElement =>
  ui.button(
    locked ? '' : `${level}`,
    `level${level}`,
    {
      name: `Level ${level}`,
      w: FILL,
      h: 200,
      size: 48,
      weight: 700,
      pad: 0,
      disabled: locked,
      ...(locked ? DIMMED : {}),
    },
    locked
      ? [ui.text('Locked', { name: `Level ${level} lock`, at: 'center', size: 18, color: MUTED })]
      : [stars(ui, `Level ${level} stars`, earned)],
  )

const saveRow = (ui: Kit, index: number, date: string, time: string, empty: boolean): UiElement =>
  ui.button('', `slot${index}`, { name: `Slot ${index}`, w: FILL, h: 112, pad: 0 }, [
    ui.row({ name: `Slot ${index} layout`, ...FULL, pad: [12, 16], gap: 20, align: 'center' }, [
      ui.image({ name: `Slot ${index} picture`, w: 156, h: 88, fill: SURFACE, stroke: LINE }),
      ui.column({ name: `Slot ${index} words`, w: FILL, gap: 2 }, [
        ui.text(empty ? 'Empty slot' : `Save ${index}`, {
          name: `Slot ${index} name`,
          size: 24,
          weight: 700,
          color: empty ? MUTED : INK,
        }),
        ui.text(date, { name: `Slot ${index} date`, size: 16, color: MUTED }),
        ui.text(time, { name: `Slot ${index} play time`, size: 16, face: 'mono', color: MUTED }),
      ]),
    ]),
  ])

const characterCard = (ui: Kit, index: number, words: string, role: string): UiElement =>
  ui.button('', `character${index}`, { name: `Character ${index}`, w: FILL, h: FILL, pad: 0 }, [
    ui.column({ name: `Character ${index} layout`, ...FULL, pad: 16, gap: 10 }, [
      ui.image({ name: `Character ${index} picture`, ...FULL, fill: SURFACE, stroke: LINE }),
      ui.text(words, { name: `Character ${index} name`, size: 26, weight: 700 }),
      ui.text(role, { name: `Character ${index} role`, size: 16, color: MUTED }),
    ]),
  ])

const difficultyRow = (ui: Kit, action: string, words: string, about: string): UiElement =>
  ui.button('', action, { name: words, w: FILL, h: 112, pad: 0 }, [
    ui.column({ name: `${words} words`, ...FULL, pad: [14, 28], gap: 2 }, [
      ui.text(words, { name: `${words} name`, size: 28, weight: 700 }),
      ui.text(about, { name: `${words} about`, size: 18, color: MUTED }),
    ]),
  ])

const scoreRow = (ui: Kit, rank: number, who: string, score: string, you = false): UiElement =>
  ui.panel(
    {
      name: `Rank ${rank}`,
      w: FILL,
      h: 56,
      fill: you ? RAISED : undefined,
      stroke: you ? GOLD : undefined,
    },
    [
      ui.row({ name: `Rank ${rank} line`, ...FULL, pad: [0, 24], gap: 24, align: 'center' }, [
        ui.text(`${rank}`, {
          name: `Rank ${rank} place`,
          w: 48,
          size: 24,
          face: 'mono',
          color: GOLD,
        }),
        ui.text(who, { name: `Rank ${rank} name`, size: 24, bind: `rank${rank}Name` }),
        ui.spacer(),
        ui.text(score, {
          name: `Rank ${rank} score`,
          size: 24,
          face: 'mono',
          bind: `rank${rank}Score`,
        }),
      ]),
    ],
  )

const summaryLine = (ui: Kit, name: string, value: string, key: string): UiElement =>
  line(
    ui,
    `${name} line`,
    [ui.text(name, { name: `${name} label`, size: 22, color: MUTED })],
    [ui.text(value, { name, size: 24, weight: 700, face: 'mono', bind: key })],
    44,
  )

/** The title and the words of a result screen, and its buttons. */
const resultScreen = (
  ui: Kit,
  title: string,
  color: string,
  body: readonly UiElement[],
  buttons: readonly UiElement[],
): readonly UiElement[] => [
  veil(ui, 0.8),
  ui.column({ name: 'Result', at: 'center', w: 760, gap: 16, align: 'center' }, [
    ui.text(title, { name: 'Title', size: 96, weight: 700, color }),
    ui.column({ name: 'Figures', w: 560, gap: 4 }, body),
    ui.row({ name: 'Result buttons', h: 64, gap: 12, align: 'center' }, buttons),
  ]),
]

const shopRow = (ui: Kit, index: number, name: string, price: string): UiElement =>
  ui.panel({ name: `Item ${index}`, w: FILL, h: 72, fill: RAISED, stroke: LINE, radius: 6 }, [
    ui.row({ name: `Item ${index} line`, ...FULL, pad: [0, 16], gap: 16, align: 'center' }, [
      ui.image({
        name: `Item ${index} icon`,
        w: 56,
        h: 56,
        fill: SURFACE,
        stroke: LINE,
        radius: 4,
      }),
      ui.text(name, { name: `Item ${index} name`, size: 22 }),
      ui.spacer(),
      ui.text(price, { name: `Item ${index} price`, size: 20, face: 'mono', color: GOLD }),
      ui.button('Buy', `buy${index}`, { name: `Buy item ${index}`, h: 48, size: 18 }),
    ]),
  ])

const listChoice = (ui: Kit, name: string, words: string, action: string): UiElement =>
  entry(ui, words, action, { name, h: 60, size: 20 })

const questStep = (ui: Kit, index: number, words: string, done: boolean): UiElement =>
  ui.row({ name: `Step ${index} line`, w: FILL, h: 36, gap: 12, align: 'center' }, [
    ui.panel({
      name: `Step ${index} mark`,
      w: 16,
      h: 16,
      radius: 2,
      stroke: GOLD,
      fill: done ? GOLD : undefined,
    }),
    ui.text(words, { name: `Step ${index}`, size: 20, color: done ? MUTED : INK }),
  ])

const attribute = (ui: Kit, name: string, value: string): UiElement =>
  line(
    ui,
    `${name} line`,
    [ui.text(name, { name: `${name} label`, size: 20, color: MUTED })],
    [ui.text(value, { name, size: 22, weight: 700, face: 'mono', bind: name.toLowerCase() })],
    40,
  )

const skillNode = (ui: Kit, index: number, words: string, learned: boolean): UiElement =>
  ui.button(words, `skill${index}`, {
    name: `Skill ${index}`,
    w: FILL,
    h: 96,
    size: 18,
    pad: 8,
    radius: 8,
    ...(learned ? { stroke: GOLD, strokeWidth: 2 } : DIMMED),
  })

const ingredient = (ui: Kit, index: number, words: string, count: string): UiElement =>
  line(
    ui,
    `Ingredient ${index} line`,
    [
      ui.image({
        name: `Ingredient ${index} icon`,
        w: 44,
        h: 44,
        fill: RAISED,
        stroke: LINE,
        radius: 4,
      }),
      ui.text(words, { name: `Ingredient ${index}`, size: 20 }),
    ],
    [ui.text(count, { name: `Ingredient ${index} count`, size: 20, face: 'mono', color: MUTED })],
    56,
  )

/** A thumb's key, against one side of its pad; `radius` is what tells a pad from face buttons. */
const thumbKey = (
  ui: Kit,
  name: string,
  value: string,
  action: string,
  at: 'top' | 'bottom' | 'left' | 'right',
  radius: number,
): UiElement =>
  ui.button(value, action, {
    name,
    at,
    w: 56,
    h: 56,
    size: 20,
    weight: 700,
    pad: 0,
    radius,
    fill: SURFACE,
  })

export const GAME_SCREENS = {
  // The whole screen is one button, on top, so that any press goes on.
  splash: ui => [
    backdrop(ui),
    ui.column({ name: 'Studio', at: 'center', y: -32, w: 640, gap: 24, align: 'center' }, [
      ui.image({ name: 'Logo', w: 320, h: 180, stroke: LINE }),
      ui.text('Studio name', { name: 'Studio name', size: 36, face: 'serif' }),
    ]),
    ui.text('Press to continue', {
      name: 'Press prompt',
      at: 'bottom',
      y: -64,
      size: 20,
      color: MUTED,
    }),
    ui.button('', 'continue', {
      ...FULL,
      name: 'Continue',
      fill: undefined,
      stroke: undefined,
      pad: 0,
    }),
  ],

  loading: ui => [
    backdrop(ui),
    ui.image({ ...FULL, name: 'Background art' }),
    ui.text('Loading', { name: 'Title', at: 'bottomLeft', x: 96, y: -168, size: 56, weight: 700 }),
    ui.text('Tip: the shortest road is rarely the safest.', {
      name: 'Tip',
      at: 'bottomLeft',
      x: 96,
      y: -128,
      size: 22,
      color: MUTED,
      bind: 'loadTip',
    }),
    ui.bar(35, {
      name: 'Progress',
      at: 'bottom',
      y: -72,
      w: percent(90),
      h: 10,
      color: ACCENT,
      bind: 'loadProgress',
    }),
  ],

  gameOver: ui =>
    resultScreen(
      ui,
      'GAME OVER',
      HEALTH,
      [summaryLine(ui, 'Score', '12400', 'score'), summaryLine(ui, 'Best', '18250', 'bestScore')],
      [
        ui.button('Retry', 'retry', { w: 220, h: 60, ...PRIMARY }),
        ui.button('Main menu', 'menu', { w: 220, h: 60 }),
      ],
    ),

  victory: ui =>
    resultScreen(
      ui,
      'VICTORY',
      GOLD,
      [
        summaryLine(ui, 'Time', '03:42', 'time'),
        summaryLine(ui, 'Score', '24800', 'score'),
        summaryLine(ui, 'Coins', '86 / 100', 'coins'),
      ],
      [
        ui.button('Next level', 'next', { w: 220, h: 60, ...PRIMARY }),
        ui.button('Replay', 'retry', { w: 220, h: 60 }),
        ui.button('Main menu', 'menu', { w: 220, h: 60 }),
      ],
    ),

  credits: ui => [
    backdrop(ui),
    ui.column({ name: 'Credits', at: 'center', w: 900, gap: 8, align: 'center' }, [
      ui.text('Credits', { name: 'Title', size: 64, face: 'serif', weight: 700 }),
      ui.panel({ name: 'Title rule', w: 200, h: 2, fill: GOLD }),
      ...[
        ['Directed by', 'First Name'],
        ['Written by', 'Second Name'],
        ['Music by', 'Third Name'],
        ['Art by', 'Fourth Name'],
      ].flatMap(([role = '', who = '']) => [
        ui.text(role, { name: role, size: 20, color: MUTED }),
        ui.text(who, { name: `${role} name`, size: 32, face: 'serif' }),
      ]),
    ]),
    ui.button('Back', 'back', { name: 'Back', at: 'bottomRight', x: -MARGIN, y: -MARGIN, h: 52 }),
  ],

  levelSelect: ui =>
    screen(
      ui,
      'Select a level',
      [
        ui.grid({ name: 'Levels', w: FILL, columns: 6, gap: 16 }, [
          levelTile(ui, 1, 3, false),
          levelTile(ui, 2, 3, false),
          levelTile(ui, 3, 2, false),
          levelTile(ui, 4, 1, false),
          levelTile(ui, 5, 0, false),
          levelTile(ui, 6, 0, true),
          levelTile(ui, 7, 0, true),
          levelTile(ui, 8, 0, true),
          levelTile(ui, 9, 0, true),
          levelTile(ui, 10, 0, true),
          levelTile(ui, 11, 0, true),
          levelTile(ui, 12, 0, true),
        ]),
      ],
      [back(ui)],
    ),

  saveSlots: ui =>
    screen(
      ui,
      'Save slots',
      [
        saveRow(ui, 1, '12 March, 21:14', '12:40:08', false),
        saveRow(ui, 2, '9 March, 18:02', '08:12:51', false),
        saveRow(ui, 3, '2 March, 10:47', '02:03:17', false),
        saveRow(ui, 4, 'Nothing saved here', '--:--:--', true),
      ],
      [ui.button('Delete', 'delete', { h: 52 }), back(ui)],
    ),

  characterSelect: ui =>
    screen(
      ui,
      'Choose your character',
      [
        ui.row({ name: 'Characters', w: FILL, h: FILL, gap: 20 }, [
          characterCard(ui, 1, 'Aria', 'Knight'),
          characterCard(ui, 2, 'Bram', 'Ranger'),
          characterCard(ui, 3, 'Cyra', 'Mage'),
          characterCard(ui, 4, 'Dorn', 'Thief'),
        ]),
      ],
      [back(ui), ui.button('Confirm', 'confirm', { h: 52, ...PRIMARY })],
    ),

  difficultySelect: ui =>
    screen(
      ui,
      'Select difficulty',
      [
        difficultyRow(ui, 'easy', 'Easy', 'For those who came for the story'),
        difficultyRow(ui, 'normal', 'Normal', 'The game as it was meant to be played'),
        difficultyRow(ui, 'hard', 'Hard', 'Fewer resources, smarter enemies'),
        difficultyRow(ui, 'nightmare', 'Nightmare', 'One life, no mercy'),
      ],
      [back(ui)],
    ),

  leaderboard: ui =>
    screen(
      ui,
      'Leaderboard',
      [
        ui.column({ name: 'Ranks', w: FILL, gap: 4 }, [
          scoreRow(ui, 1, 'Alex', '98420'),
          scoreRow(ui, 2, 'Noa', '91200'),
          scoreRow(ui, 3, 'Kim', '87950'),
          scoreRow(ui, 4, 'You', '80310', true),
          scoreRow(ui, 5, 'Sam', '76040'),
          scoreRow(ui, 6, 'Lou', '70800'),
          scoreRow(ui, 7, 'Ben', '65120'),
          scoreRow(ui, 8, 'Ida', '60090'),
        ]),
      ],
      [ui.button('Retry', 'retry', { h: 52 }), back(ui)],
    ),

  roundSummary: ui => [
    veil(ui, 0.85),
    card(ui, { name: 'Summary', at: 'center', w: 820, h: 620 }, [
      ui.column({ name: 'Summary layout', ...FULL, pad: 40, gap: 12 }, [
        ...heading(ui, 'Round complete'),
        summaryLine(ui, 'Kills', '14', 'kills'),
        summaryLine(ui, 'Deaths', '3', 'deaths'),
        summaryLine(ui, 'Accuracy', '42%', 'accuracy'),
        summaryLine(ui, 'Score', '3250', 'score'),
        ui.spacer(),
        gauge(ui, 'Experience', 'xp', GOLD, 65, 16),
        footer(ui, [ui.button('Continue', 'continue', { h: 52, ...PRIMARY })]),
      ]),
    ]),
  ],
} satisfies Record<string, Build>

export const RPG_SCREENS = {
  inventory: ui =>
    screen(
      ui,
      'Inventory',
      [
        ui.row({ name: 'Inventory layout', w: FILL, gap: 32 }, [
          ui.grid(
            { name: 'Items', w: 678, columns: 7, gap: 8 },
            Array.from({ length: 35 }, (_, index) =>
              ui.button(
                '',
                `item${index + 1}`,
                { name: `Item ${index + 1}`, w: 90, h: 90, pad: 0, fill: SURFACE },
                [ui.image({ ...FULL, name: `Item ${index + 1} icon` })],
              ),
            ),
          ),
          card(ui, { name: 'Details', w: FILL, h: 482 }, [
            ui.column({ name: 'Details layout', ...FULL, pad: 24, gap: 12 }, [
              ui.image({
                name: 'Item picture',
                w: 160,
                h: 160,
                fill: RAISED,
                stroke: LINE,
                radius: 6,
              }),
              ui.text('Iron sword', { name: 'Item name', size: 28, weight: 700, bind: 'itemName' }),
              ui.text('A plain blade, well balanced, with a nick near the guard.', {
                name: 'Item words',
                w: FILL,
                size: 18,
                color: MUTED,
                bind: 'itemText',
              }),
              ui.spacer(),
              footer(ui, [
                ui.button('Drop', 'drop', { h: 48, size: 18 }),
                ui.button('Use', 'use', { h: 48, size: 18, ...PRIMARY }),
              ]),
            ]),
          ]),
        ]),
      ],
      [gold(ui), ui.spacer(), back(ui)],
    ),

  shop: ui =>
    screen(
      ui,
      'Shop',
      [
        ui.column({ name: 'Items', w: FILL, gap: 10 }, [
          shopRow(ui, 1, 'Health potion', '50 g'),
          shopRow(ui, 2, 'Mana potion', '75 g'),
          shopRow(ui, 3, 'Iron sword', '320 g'),
          shopRow(ui, 4, 'Leather armor', '280 g'),
          shopRow(ui, 5, 'Rope', '15 g'),
          shopRow(ui, 6, 'Lantern', '40 g'),
        ]),
      ],
      [gold(ui), ui.spacer(), back(ui)],
    ),

  questLog: ui =>
    screen(
      ui,
      'Quest log',
      [
        ui.row({ name: 'Quests layout', w: FILL, h: FILL, gap: 32 }, [
          ui.column({ name: 'Quests', w: 460, gap: 8 }, [
            listChoice(ui, 'Quest 1', 'The lost key', 'quest1'),
            listChoice(ui, 'Quest 2', 'A debt to the miller', 'quest2'),
            listChoice(ui, 'Quest 3', 'Light the beacon', 'quest3'),
            listChoice(ui, 'Quest 4', 'The hollow king', 'quest4'),
            listChoice(ui, 'Quest 5', 'Songs of the old road', 'quest5'),
          ]),
          card(ui, { name: 'Quest details', w: FILL, h: FILL }, [
            ui.column({ name: 'Quest details layout', ...FULL, pad: 28, gap: 12 }, [
              ui.text('The lost key', {
                name: 'Quest name',
                size: 36,
                face: 'serif',
                weight: 700,
                bind: 'questName',
              }),
              ui.text('The harbour master lost the key to the sea gate near the lighthouse.', {
                name: 'Quest words',
                w: FILL,
                size: 20,
                color: MUTED,
                bind: 'questText',
              }),
              questStep(ui, 1, 'Speak to the harbour master', true),
              questStep(ui, 2, 'Search the lighthouse', false),
              questStep(ui, 3, 'Open the sea gate', false),
              ui.spacer(),
              footer(ui, [ui.button('Track', 'track', { h: 48, size: 18, ...PRIMARY })]),
            ]),
          ]),
        ]),
      ],
      [back(ui)],
    ),

  characterSheet: ui =>
    screen(
      ui,
      'Character',
      [
        ui.row({ name: 'Sheet layout', w: FILL, h: FILL, gap: 32 }, [
          ui.image({
            name: 'Character picture',
            w: 340,
            h: FILL,
            fill: SURFACE,
            stroke: LINE,
            radius: 8,
          }),
          ui.column({ name: 'Attributes', w: FILL, gap: 4 }, [
            ui.text('Aria of the Bay', {
              name: 'Character name',
              size: 30,
              weight: 700,
              bind: 'playerName',
            }),
            gauge(ui, 'Experience', 'xp', GOLD, 40, 12),
            attribute(ui, 'Strength', '18'),
            attribute(ui, 'Agility', '12'),
            attribute(ui, 'Wisdom', '9'),
            attribute(ui, 'Endurance', '15'),
            attribute(ui, 'Charisma', '11'),
          ]),
          ui.column({ name: 'Equipment', w: 300, gap: 10 }, [
            ui.text('Equipment', { name: 'Equipment title', size: 20, weight: 700, color: GOLD }),
            ui.grid({ name: 'Equipment slots', w: FILL, columns: 3, gap: 8 }, [
              slot(ui, 'Head', 'H', 92),
              slot(ui, 'Chest', 'C', 92),
              slot(ui, 'Hands', 'G', 92),
              slot(ui, 'Legs', 'L', 92),
              slot(ui, 'Feet', 'F', 92),
              slot(ui, 'Weapon', 'W', 92),
            ]),
          ]),
        ]),
      ],
      [back(ui)],
    ),

  skillTree: ui =>
    screen(
      ui,
      'Skills',
      [
        ui.text('3 points to spend', {
          name: 'Skill points',
          size: 22,
          color: GOLD,
          bind: 'skillPoints',
        }),
        ui.row({ name: 'Skills layout', w: FILL, h: FILL, gap: 32 }, [
          ui.grid({ name: 'Skills', w: 680, columns: 3, gap: 20 }, [
            skillNode(ui, 1, 'Strike', true),
            skillNode(ui, 2, 'Guard', true),
            skillNode(ui, 3, 'Focus', true),
            skillNode(ui, 4, 'Cleave', true),
            skillNode(ui, 5, 'Parry', false),
            skillNode(ui, 6, 'Heal', false),
            skillNode(ui, 7, 'Whirlwind', false),
            skillNode(ui, 8, 'Riposte', false),
            skillNode(ui, 9, 'Revive', false),
          ]),
          card(ui, { name: 'Skill details', w: FILL, h: 328 }, [
            ui.column({ name: 'Skill details layout', ...FULL, pad: 28, gap: 12 }, [
              ui.text('Cleave', { name: 'Skill name', size: 32, weight: 700, bind: 'skillName' }),
              ui.text('A wide swing that strikes every enemy in front of you.', {
                name: 'Skill words',
                w: FILL,
                size: 20,
                color: MUTED,
                bind: 'skillText',
              }),
              ui.spacer(),
              footer(ui, [ui.button('Learn', 'learn', { h: 48, size: 18, ...PRIMARY })]),
            ]),
          ]),
        ]),
      ],
      [ui.button('Reset', 'reset', { h: 52 }), back(ui)],
    ),

  crafting: ui =>
    screen(
      ui,
      'Crafting',
      [
        ui.row({ name: 'Crafting layout', w: FILL, h: FILL, gap: 32 }, [
          ui.column({ name: 'Recipes', w: 460, gap: 8 }, [
            listChoice(ui, 'Recipe 1', 'Iron sword', 'recipe1'),
            listChoice(ui, 'Recipe 2', 'Leather armor', 'recipe2'),
            listChoice(ui, 'Recipe 3', 'Health potion', 'recipe3'),
            listChoice(ui, 'Recipe 4', 'Campfire', 'recipe4'),
            listChoice(ui, 'Recipe 5', 'Rope', 'recipe5'),
          ]),
          card(ui, { name: 'Recipe', w: FILL, h: FILL }, [
            ui.column({ name: 'Recipe layout', ...FULL, pad: 28, gap: 10 }, [
              ui.text('Iron sword', {
                name: 'Recipe name',
                size: 36,
                weight: 700,
                bind: 'recipeName',
              }),
              ui.text('Needs', { name: 'Needs label', size: 16, weight: 700, color: GOLD }),
              ingredient(ui, 1, 'Iron ingot', '3 / 2'),
              ingredient(ui, 2, 'Leather strip', '1 / 1'),
              ingredient(ui, 3, 'Coal', '0 / 1'),
              ui.spacer(),
              footer(ui, [ui.button('Craft', 'craft', { h: 52, ...PRIMARY })]),
            ]),
          ]),
        ]),
      ],
      [back(ui)],
    ),

  worldMap: ui => [
    backdrop(ui, '#0d1117'),
    ui.image({
      name: 'Map',
      at: 'left',
      x: MARGIN,
      w: percent(72),
      h: percent(94),
      fill: SURFACE,
      stroke: LINE,
      radius: 8,
    }),
    ui.column(
      { name: 'Legend', at: 'right', x: -MARGIN, w: percent(22), h: percent(94), gap: 12 },
      [
        ui.text('Old Harbour', {
          name: 'Area',
          size: 36,
          face: 'serif',
          weight: 700,
          bind: 'area',
        }),
        ui.text('A quiet port, under a curfew since the fleet came.', {
          name: 'Area words',
          w: FILL,
          size: 20,
          color: MUTED,
          bind: 'areaText',
        }),
        ui.spacer(),
        entry(ui, 'Fast travel', 'travel'),
        entry(ui, 'Place a marker', 'marker'),
        entry(ui, 'Close', 'close'),
      ],
    ),
  ],
} satisfies Record<string, Build>

/** On a phone's own canvas, its keys as large as a thumb needs. */
export const PHONE_TEMPLATES = {
  virtualGamepad: ui => [
    ui.panel({ name: 'Direction pad', at: 'bottomLeft', x: 24, y: -24, w: 180, h: 180 }, [
      thumbKey(ui, 'Up', '^', 'up', 'top', 10),
      thumbKey(ui, 'Down', 'v', 'down', 'bottom', 10),
      thumbKey(ui, 'Left', '<', 'left', 'left', 10),
      thumbKey(ui, 'Right', '>', 'right', 'right', 10),
    ]),
    ui.panel({ name: 'Action buttons', at: 'bottomRight', x: -24, y: -24, w: 180, h: 180 }, [
      thumbKey(ui, 'Button Y', 'Y', 'y', 'top', 28),
      thumbKey(ui, 'Button A', 'A', 'a', 'bottom', 28),
      thumbKey(ui, 'Button X', 'X', 'x', 'left', 28),
      thumbKey(ui, 'Button B', 'B', 'b', 'right', 28),
    ]),
    ui.button('II', 'pause', {
      name: 'Pause',
      at: 'top',
      y: 12,
      w: 56,
      h: 40,
      size: 18,
      weight: 700,
      pad: 0,
      fill: SURFACE,
    }),
  ],

  phoneHud: ui => [
    ui.row({ name: 'Top bar', at: 'top', y: 12, w: 796, h: 48, gap: 16, align: 'center' }, [
      ui.column({ name: 'Health gauge', w: 220, gap: 2 }, [
        ui.text('Health', { name: 'Health label', size: 12, weight: 700, color: MUTED }),
        ui.bar(80, { name: 'Health', w: FILL, h: 12, color: HEALTH, bind: 'health' }),
      ]),
      ui.spacer(),
      ui.text('250', {
        name: 'Coins',
        size: 24,
        weight: 700,
        face: 'mono',
        color: GOLD,
        bind: 'coins',
      }),
      ui.spacer(),
      ui.text('01:30', { name: 'Time', size: 24, weight: 700, face: 'mono', bind: 'time' }),
    ]),
    stat(
      ui,
      'Score',
      '1200',
      'score',
      { at: 'bottomRight', x: -24, y: -12, w: 200, align: 'end' },
      24,
    ),
    ui.column({ name: 'Energy gauge', at: 'bottomLeft', x: 24, y: -12, w: 220, gap: 2 }, [
      ui.text('Energy', { name: 'Energy label', size: 12, weight: 700, color: MUTED }),
      ui.bar(60, { name: 'Energy', w: FILL, h: 8, color: MANA, bind: 'energy' }),
    ]),
  ],

  phoneMenu: ui => [
    ui.text('Game', { name: 'Title', at: 'top', y: 120, size: 64, weight: 700 }),
    ui.column({ name: 'Menu', at: 'center', y: 72, w: 310, gap: 14 }, [
      ui.button('Play', 'play', { w: FILL, h: 72, size: 26, ...PRIMARY }),
      ui.button('Shop', 'shop', { w: FILL, h: 64, size: 22 }),
      ui.button('Settings', 'settings', { w: FILL, h: 64, size: 22 }),
      ui.button('Leaderboard', 'leaderboard', { w: FILL, h: 64, size: 22 }),
    ]),
    ui.text('v1.0', { name: 'Version', at: 'bottom', y: -24, size: 14, color: MUTED }),
  ],
} satisfies Record<string, Build>
