import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'
import { READS_EVERY_FILE } from '@/testing/sourceScan-fixtures'

/**
 * A form is made of the shared components alone, never of code written in the feature: the
 * author's order of 2 December 2026, and the pattern `docs/fr/audit-formulaires.md` holds.
 *
 * Read off the syntax tree, as `no-hardcoded-text.test.ts` reads it: a comment naming `<label>`
 * is not a label, and a regular expression cannot tell them apart.
 *
 * - R1: no raw form element (`<input>`, `<select>`, `<label>`…).
 * - R2: no primitive of a field (`Input`, `Checkbox`, `PropertyLine`, `ResetButton`…): a field
 *   draws them, so every row of every form keeps the same columns.
 * - R3: every field a person sets carries its tooltip (`hint`, never empty, or a spread that may
 *   hold one).
 * - R4: no width, column or basis written on a form part, on the row that lays it out, on the box
 *   that wraps it alone, or on a `FLYOUT_FORM`.
 * - R5: no raw `<button>`. Mostly lists and tiles rather than forms: its own list.
 * - R6: no row laid out by hand: a box that sets a form part beside something, a field handed
 *   the caller's layout (`flex-1`, `min-w-0`, `gap-*`), a button as the control of a
 *   `PropertyRow`, a caption written over a field.
 *
 * It reads the features, the settings window's lines (`components/Setting`) and the generated
 * forms (`components/DynamicForm`). A component of the same file is a form part when its root is
 * one; one whose root is a row around `{children}` is read as that row around its caller's (what
 * the row breaks alone counted once, where it is written). A class constant is read at the top of
 * the file, or in the feature file it is imported from.
 *
 * Not seen: a width on a column of fields (`flex w-80 flex-col`), R4 holding rows and parts
 * alone; a component imported from another file; a renamed import; `createElement`; a size
 * handed under another prop; a constant declared in a function; six hand rows of the audit's
 * inventory no rule's shape fits, which its lots cure by name (`NewDocumentTemplateField.tsx` ~42,
 * `InputMapExpertGamepad.tsx` ~63, `GuiDetails.tsx` ~1003, `ShortcutsSettingsCommandRow.tsx` ~61,
 * `CollisionSection.tsx` ~212–224, `ModulesWindow.tsx` ~138).
 *
 * What a file still breaks is listed in `NOT_YET`, by file and rule with a count, never by line:
 * another edit in the file does not move it. The list only shrinks. A file that breaks a rule
 * more than its entry allows fails, with its lines and what to use instead: that is to cure, never
 * to paste. A count larger than what the file still breaks fails too, and prints the list lowered,
 * to paste over the one below: it can only lower or remove. With `FORM_GUARD_REBASE=1` the lists
 * fail on purpose, naming each entry a rebase would raise or add, then printing all that is found.
 */
const SOURCES: Record<string, string> = import.meta.glob(
  [
    './features/**/*.{ts,tsx}',
    './components/{Setting,DynamicForm}/**/*.tsx',
    '!./**/*{.test,-fixtures}.{ts,tsx}',
  ],
  { query: '?raw', import: 'default', eager: true },
)

type Files = Readonly<Record<string, string>>

type Rule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6'

const RULES: readonly Rule[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']

const READ_MORE = 'docs/fr/audit-formulaires.md (§6, §7), docs/fr/regles-panneaux.md'

/** R1: the elements a form is made of, which the shared fields and primitives alone write. */
const FORM_ELEMENTS: Record<string, string> = {
  input: 'the field of its kind: TextField, NumberField, ToggleField, SliderField, ColorField',
  select: 'SelectField, or ChoiceRow',
  option: 'the options of a SelectField or a ChoiceRow',
  optgroup: 'the options of a SelectField or a ChoiceRow',
  textarea: 'TextField (TextAreaField to come, audit §7)',
  label: "the field's own label",
  fieldset: 'PropertySection',
  legend: "PropertySection's title",
}

/** R2: what a field is drawn with. A feature asks for the field, never for its parts. */
const PRIMITIVES: Record<string, string> = {
  Input: 'TextField, or NumberField',
  Select: 'SelectField, or ChoiceRow',
  Checkbox: 'ToggleField, or ToggleRow',
  Toggle: 'ToggleField, or ToggleRow',
  Radio: 'SelectField, or ChoiceRow (RadioGridField to come, audit §7)',
  Slider: 'SliderField',
  TextArea: 'TextField (TextAreaField to come, audit §7)',
  ColorSwatch: 'ColorField, or ColorRow',
  PropertyLabel: "the field's own label",
  PropertyLine: 'PropertyRow for a value read only, else the field of its kind',
  FieldActions: "the field's actions",
  ResetButton: "the field's onReset",
}

/** R3: the fields a person sets, the rows of `rows.tsx` over them, and the shared controls. */
const FIELDS = new Set(
  `SelectField AssetField NumberField SliderField SliderFieldShell RangeField ToggleField
  ColorField CurveField TextField VectorField SpanField JsonField DraftNameField SearchField
  ChoiceRow NumberRow ToggleRow ColorRow TextRow Vec3Field Vec2Field PropertyControl
  TitleBarSelect`.split(/\s+/),
)

/** A field the guard does not list by name — a feature's own, `MaterialFileField` — by its name. */
const NAMED_LIKE_A_FIELD = /^[A-Z]\w*Field$/

/** The shared parts that take no hint: the row, the pickers that are a field (`onChange`). */
const PARTS = new Set(['PropertyRow', 'FolderPicker', 'ModelPicker'])

/** The buttons that stand as a row's control where a field should (`ActionField`, audit §7). */
const BUTTONS = new Set(['Button', 'ToolButton'])
const ROWS = new Set(['PropertyRow', 'PropertyLine'])

/**
 * The parts beside which a box is no hand row: a bar's search is the bar's pattern (`HEADER_SEARCH`),
 * `FieldActions` by a block's heading the actions column itself, which R2 counts already.
 */
const NOT_A_ROW = new Set(['SearchField', 'FieldActions'])

const INSTEAD: Record<string, string> = {
  R3: 'give it a hint that explains it (HINT_LEFT, or rowState(hint, blocked))',
  R4: "the row's own columns: PropertyRow, the field's layout, never a width of its own",
  search: 'HEADER_SEARCH (@/components/headerSearch) as its whole className, never a width',
  flyout:
    "FLYOUT_FORM (@/components/styles) as its whole className: the flyout is as wide as its longest name. No shared width exists yet (FLYOUT_FORM's named widths are to come, audit §7, lot L6): if the flyout truly needs one, add this place to the file's NOT_YET entry and name it under lot L6 in docs/fr/audit-formulaires.md §9, never a way around it",
  R5: 'Button, ToolButton, Row or MediaTile',
  R6: "a field on its own row (PropertyRow; a button beside it in the field's actions)",
  layout: 'nothing: the row gives the field its room',
  button:
    "nothing yet: no shared row takes a button as its control (PropertyRow's actions act on its value, never stand for it). ActionField is to come (audit §7, lot L4a): add this place to the file's NOT_YET entry and name it under lot L4a in docs/fr/audit-formulaires.md §9, never a way around it",
  caption: "the field's own label",
}

/**
 * A width, a column or a basis, read on one class after its variants (`md:`, `[&>*]:`, `!`). Not
 * sizes: `min-w-0`, `max-w-full`, `max-w-none`, which the shared rows ask for too; `grid-cols-1`.
 */
const SIZED =
  /^(?:w-(?:\d|\[|\(|(?:px|fit|max|screen|[23]?xs|sm|md|lg|[2-7]?xl)$)|size-(?:\d|\[|\(|px$)|min-w-(?:[1-9]|\[|\(|(?:px|[23]?xs|sm|md|lg|[2-7]?xl)$)|max-w-(?!full$|none$)|basis-|grid-cols-(?!1$|none$)|\[(?:width|min-width|max-width|inline-size|min-inline-size|max-inline-size|flex|flex-basis|grid-template-columns):)/

/** A size class cut by a substitution: `` `w-${n}` ``. */
const SIZED_CUT = /(?:^|[\s:!])(?:w|size|min-w|max-w|basis|grid-cols)-$/

/** What a caller lays a field out with, which its row gives it already. */
const LAYOUT =
  /^(?:flex-(?:1|auto|initial|none)$|grow|shrink|min-w-0$|gap-|col-span-|row-span-|self-|justify-self-|order-)/

/** The `style` keys that size a box. */
const STYLE_SIZES =
  /^(?:width|minWidth|maxWidth|inlineSize|minInlineSize|maxInlineSize|flex|flexBasis|gridTemplateColumns)$/

/** The constant a bar's flyout form wears, whose width is the flyout's own, never its caller's. */
const FLYOUT_FORM = 'FLYOUT_FORM'

/** What stays, each with its reason, counted like the list below, refused once no longer needed. */
const EXCEPTIONS: Record<string, { rules: Partial<Record<Rule, number>>; reason: string }> = {
  'features/image/components/ImageText.tsx': {
    rules: { R1: 1 },
    reason: 'the text being typed laid over the canvas, at the place and size of the layer',
  },
  'features/image/components/ImageColors.tsx': {
    rules: { R2: 2, R4: 2 },
    reason: 'the foreground and background pair of the image editor: a widget, not a row',
  },
}

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement
type Opening = ts.JsxOpeningLikeElement

const openingOf = (node: Jsx | Opening) => (ts.isJsxElement(node) ? node.openingElement : node)
const tagOf = (node: Jsx | Opening): string => openingOf(node).tagName.getText()
const intrinsic = (tag: string): boolean => /^[a-z]/.test(tag)
const isJsx = (node: ts.Node): node is Jsx =>
  ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)

const attribute = (element: Opening, name: string): ts.JsxAttribute | undefined =>
  element.attributes.properties.find(
    (one): one is ts.JsxAttribute => ts.isJsxAttribute(one) && one.name.getText() === name,
  )

/** The string an attribute holds, written `"x"`, `{'x'}` or `` {`x`} ``. */
function stringOf(found: ts.JsxAttribute | undefined): string | undefined {
  const value = found?.initializer
  const inner = value && ts.isJsxExpression(value) ? value.expression : value
  if (inner && (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)))
    return inner.text
}

/** Spreads known to carry no tooltip: the two ends of an edit's gesture. */
const SPREADS_NO_HINT = new Set(['EDIT_GESTURE'])

/** Whether a `hint` says nothing: `hint`, `hint=""`, `hint={undefined}`, `` hint={``} ``. */
const emptyHint = (found: ts.JsxAttribute): boolean =>
  stringOf(found) === '' || /^(\{\s*(undefined)?\s*\})?$/.test(found.initializer?.getText() ?? '')

/**
 * Whether the element names its tooltip, or spreads what may hold one (`rowState(…)`), save the
 * spreads known to hold none: a blind spot, which the tooltip's type, once required, closes.
 */
function hasHint(element: Opening): boolean {
  return element.attributes.properties.some(one =>
    ts.isJsxSpreadAttribute(one)
      ? !SPREADS_NO_HINT.has(one.expression.getText())
      : one.name.getText() === 'hint' && !emptyHint(one),
  )
}

/** What a class list is written with: its utilities, the names it uses, a size cut by `${}`. */
type Classes = { utilities: string[]; names: Set<string>; cutSize: boolean }

/** A constant a class list names, read where it is used: its value, with its own file's names. */
type Consts = (name: string) => { value: ts.Expression; consts: Consts } | undefined

/** The functions and the constants at the top of a file, each `const` on its own. */
const topLevel = (source: ts.SourceFile): ts.Node[] =>
  source.statements.flatMap<ts.Node>(one =>
    ts.isVariableStatement(one) ? [...one.declarationList.declarations] : [one],
  )

/** The feature file an import names, by its path (`./x`, `@/features/x`); any other is shared. */
function importedFile(from: string, spec: string, files: Files): string | undefined {
  const base = spec.startsWith('.')
    ? new URL(spec, `file:///${from}`).pathname.slice(1)
    : spec.replace('@/', '')
  if (!base.startsWith('features/')) return undefined
  return ['.ts', '.tsx', '/index.ts', '/index.tsx'].map(x => `./${base}${x}`).find(x => x in files)
}

const parse = (path: string, code: string): ts.SourceFile =>
  ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true)

/**
 * The constants at the top of a file, and the names it imports from a feature file (none read
 * twice on one way, an import cycle). A name declared twice in the file is unknown: its scope's.
 */
function constsOf(source: ts.SourceFile, files: Files, seen = new Set<string>()): Consts {
  const read = new Set([...seen, source.fileName.replace(/^\.\//, '')])
  const names: string[] = []
  const declared = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) || ts.isImportSpecifier(node))
      names.push(node.name.getText())
    ts.forEachChild(node, declared)
  }
  declared(source)
  const own = new Map<string, ts.Expression>()
  const imported = new Map<string, string>()
  for (const node of topLevel(source))
    if (ts.isVariableDeclaration(node) && node.initializer)
      own.set(node.name.getText(), node.initializer)
    else if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const path = importedFile(source.fileName, node.moduleSpecifier.text, files)
      const bindings = node.importClause?.namedBindings
      if (path && bindings && ts.isNamedImports(bindings))
        for (const one of bindings.elements)
          if (!one.propertyName) imported.set(one.name.text, path)
    }
  const consts: Consts = name => {
    const value = own.get(name)
    const path = imported.get(name)
    if (names.indexOf(name) !== names.lastIndexOf(name)) return undefined
    if (value) return { value, consts }
    if (path === undefined || read.has(path.slice(2))) return undefined
    return constsOf(parse(path, files[path] ?? ''), files, read)(name)
  }
  return consts
}

/** Every string under the element's `className`, through `cn(…)`, conditions and constants. */
function classesOf(element: Opening, consts: Consts): Classes {
  const found: Classes = { utilities: [], names: new Set(), cutSize: false }
  const read = (literal: string) =>
    found.utilities.push(...literal.split(/\s+/).filter(Boolean).map(utilityOf))
  const visit = (node: ts.Node, scope: Consts): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) read(node.text)
    else if (ts.isTemplateExpression(node)) {
      const chunks = [node.head.text, ...node.templateSpans.map(span => span.literal.text)]
      chunks.forEach(read)
      if (chunks.slice(0, -1).some(chunk => SIZED_CUT.test(chunk))) found.cutSize = true
      node.templateSpans.forEach(span => visit(span.expression, scope))
    } else if (ts.isIdentifier(node)) {
      if (found.names.has(node.text)) return
      found.names.add(node.text)
      const held = scope(node.text)
      if (held) visit(held.value, held.consts)
    } else ts.forEachChild(node, child => visit(child, scope))
  }
  const initializer = attribute(element, 'className')?.initializer
  if (initializer) visit(initializer, consts)
  return found
}

/** A class after its variants and its `!`: `md:w-40`, `[&>*]:w-40`, `!w-40` are `w-40`. */
function utilityOf(token: string): string {
  let [depth, start] = [0, 0]
  for (let at = 0; at < token.length; at++) {
    const char = token[at]
    if (char === '[' || char === '(') depth++
    else if (char === ']' || char === ')') depth--
    else if (char === ':' && depth === 0) start = at + 1
  }
  return token.slice(start).replace(/^!|!$/g, '')
}

/** The keys of the element's `style={{…}}`, written out. */
function styleKeys(element: Opening): string[] {
  const style = attribute(element, 'style')?.initializer
  const object = style && ts.isJsxExpression(style) ? style.expression : undefined
  if (!object || !ts.isObjectLiteralExpression(object)) return []
  return object.properties.flatMap(property => property.name?.getText() ?? [])
}

/** The size the element is given, as a class, a cut class or a `style`, if any. */
function sizeOf(element: Opening, classes: Classes): string | undefined {
  const sized = classes.utilities.find(utility => SIZED.test(utility))
  if (sized !== undefined) return `"${sized}"`
  if (classes.cutSize) return 'a size built in a template'
  const key = styleKeys(element).find(one => STYLE_SIZES.test(one))
  return key && `style ${key}`
}

/** Whether the element lays its children side by side: a row, not a column (a bare grid is one). */
function sideBySide(element: Opening, consts: Consts): boolean {
  const said = ` ${classesOf(element, consts).utilities.join(' ')} `
  if (/ (inline-)?grid /.test(said))
    return (
      / (grid-flow-col|grid-cols-(?!1 |none )\S+|\[grid-template-columns:\S+) /.test(said) ||
      styleKeys(element).includes('gridTemplateColumns')
    )
  return / flex-row /.test(said) || (/ (inline-)?flex /.test(said) && !/ flex-col/.test(said))
}

/** The `<input type="file">` always hidden a button opens the disk through: excused from all. */
function isHiddenFileChooser(element: Opening, consts: Consts): boolean {
  if (tagOf(element) !== 'input' || stringOf(attribute(element, 'type')) !== 'file') return false
  const hidden = attribute(element, 'hidden')
  if (hidden && [undefined, '{true}'].includes(hidden.initializer?.getText())) return true
  return classesOf(element, consts).utilities.some(one => one === 'hidden' || one === 'sr-only')
}

/** The elements written as the node's direct children: through `{…}`, maps and fragments. */
function directChildren(children: readonly ts.Node[]): Jsx[] {
  const found: Jsx[] = []
  const visit = (node: ts.Node): void => {
    if (isJsx(node)) {
      const tag = tagOf(node)
      if (ts.isJsxElement(node) && (tag === 'Fragment' || tag === 'React.Fragment'))
        node.children.forEach(visit)
      else found.push(node)
    } else if (ts.isJsxFragment(node)) node.children.forEach(visit)
    else ts.forEachChild(node, visit)
  }
  children.forEach(visit)
  return found
}

/** The children a box writes, blanks and empty `{}` left out. */
const writtenIn = (children: readonly ts.Node[]): ts.Node[] =>
  children.filter(one =>
    ts.isJsxText(one)
      ? !one.containsOnlyTriviaWhiteSpaces
      : !ts.isJsxExpression(one) || one.expression,
  )

/** The `{children}` a wrapper of the file sets its caller's children in. */
const isSlot = (node: ts.Node) =>
  ts.isJsxExpression(node) && node.expression?.getText() === 'children'

/** A text written by hand, alone in its box: `<span>{t('…')}</span>`. */
function isCaption(node: Jsx): boolean {
  if (!ts.isJsxElement(node) || !['span', 'div'].includes(tagOf(node))) return false
  return writtenIn(node.children).length > 0 && directChildren(node.children).length === 0
}

/** Whether a node hands an element on unchanged: `( )`, `a ? b : c`, `a && b`. */
const handsOn = (one: ts.Node): boolean =>
  ts.isParenthesizedExpression(one) || ts.isConditionalExpression(one) || ts.isBinaryExpression(one)

const holdsJsx = (node: ts.Node): boolean =>
  isJsx(node) || ts.isJsxFragment(node) || ts.forEachChild(node, holdsJsx) === true

/** Whether a child hands on one element at a time: `<X />`, `{a && <X />}`, never a `.map`. */
const single = (node: ts.Node): boolean =>
  isJsx(node) ||
  ((ts.isJsxExpression(node) || handsOn(node)) &&
    ts.forEachChild(node, one => (single(one) || !holdsJsx(one) ? undefined : true)) === undefined)

/** A `ResetButton` naming what it takes back (a row's ↺ never does) resets a section: no part. */
const resetsASection = (element: Opening): boolean =>
  attribute(element, 'label') !== undefined && attribute(element, 'description') !== undefined

type Hit = { rule: Rule; line: number; what: string; instead: string }

/** What a component returns at its root: through `memo(…)`, `?:`, `&&` and parentheses. */
function rootsOf(component: ts.Node): Jsx[] {
  let body = ts.isVariableDeclaration(component) ? component.initializer : component
  while (body && ts.isCallExpression(body)) body = body.arguments[0]
  const roots: Jsx[] = []
  const take = (node: ts.Node): void => {
    if (isJsx(node)) roots.push(node)
    else if (handsOn(node)) ts.forEachChild(node, take)
  }
  const returns = (node: ts.Node): void => {
    if (ts.isReturnStatement(node)) ts.forEachChild(node, take)
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, returns)
  }
  if (body && ts.isArrowFunction(body) && !ts.isBlock(body.body)) take(body.body)
  else if (body) ts.forEachChild(body, returns)
  return roots
}

/** What one file reads as: its constants, its form parts, and the rows it lays out by hand. */
function partsOf(source: ts.SourceFile, files: Files) {
  const consts = constsOf(source, files)
  const components = new Map<string, Jsx[]>()
  for (const node of topLevel(source)) {
    const name = (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name
    if (name) components.set(name.getText(), rootsOf(node))
  }
  const drawing = new Set<string>()
  const isPart = (node: Jsx | Opening): boolean => {
    const [element, tag] = [openingOf(node), tagOf(node)]
    if (tag in FORM_ELEMENTS) return !isHiddenFileChooser(element, consts)
    if (tag === 'ResetButton') return !resetsASection(element)
    const named = FIELDS.has(tag) || PARTS.has(tag) || NAMED_LIKE_A_FIELD.test(tag)
    return named || tag in PRIMITIVES || drawing.has(tag)
  }
  /** The part the child is, or the one a plain box holds alone: a field wrapped to be sized. */
  const carried = (child: Jsx): string | undefined => {
    if (isPart(child)) return tagOf(child)
    if (!ts.isJsxElement(child) || !intrinsic(tagOf(child))) return undefined
    if (sideBySide(child.openingElement, consts)) return undefined
    if (writtenIn(child.children).length !== 1) return undefined
    const inner = directChildren(child.children).find(isPart)
    return inner && tagOf(inner)
  }
  const rowBox = (box: Opening): boolean =>
    intrinsic(tagOf(box)) && !(tagOf(box) in FORM_ELEMENTS) && sideBySide(box, consts)
  /** The form parts a box lays side by side: none when it is no row. */
  const heldIn = (box: Opening, children: readonly ts.Node[]): string[] =>
    rowBox(box) ? directChildren(children).flatMap(child => carried(child) ?? []) : []
  /** The part a row sets beside another child: one element alone, even under `?:`, is no row. */
  const rowPartOf = (held: string[], children: readonly ts.Node[]): string | undefined => {
    const [only, ...more] = writtenIn(children)
    const alone = !more.length && only !== undefined && single(only)
    return alone ? undefined : held.find(one => !NOT_A_ROW.has(one))
  }
  const isRow = (root: Jsx): boolean =>
    ts.isJsxElement(root) &&
    rowPartOf(heldIn(root.openingElement, root.children), root.children) !== undefined
  // A component whose root is a part, or a row of one, is a part; a section or a list is not.
  for (let grew = true; grew;) {
    const more = [...components].filter(
      ([name, roots]) => !drawing.has(name) && roots.some(root => isPart(root) || isRow(root)),
    )
    more.forEach(([name]) => drawing.add(name))
    grew = more.length > 0
  }
  // A component whose root is a row around `{children}` is read, at its call, as that row.
  const wrappers = new Map<string, ts.JsxElement>()
  for (const [name, roots] of components)
    for (const root of roots)
      if (ts.isJsxElement(root) && root.children.some(isSlot) && rowBox(root.openingElement))
        wrappers.set(name, root)
  return { consts, isPart, heldIn, rowPartOf, wrappers }
}

/** What one file breaks, rule by rule, with the line and the cure of each for the message. */
function hitsIn(path: string, code: string, files: Files = SOURCES): Hit[] {
  const source = parse(path, code)
  const { consts, isPart, heldIn, rowPartOf, wrappers } = partsOf(source, files)
  const hits: Hit[] = []
  const note = (rule: Rule, node: ts.Node, what: string, instead = INSTEAD[rule] ?? '') => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1
    hits.push({ rule, line, what, instead })
  }
  /** A caption written by hand right before a field: two branches of a `?:` are never one. */
  const readCaptions = (children: readonly ts.Node[]): void => {
    const written = children.filter(isJsx)
    written.forEach((child, at) => {
      const next = written[at + 1]
      const what = next && `<${tagOf(child)}> written as the caption of <${tagOf(next)}>`
      if (isCaption(child) && next && isPart(next) && !NOT_A_ROW.has(tagOf(next)))
        note('R6', child, what ?? '', INSTEAD.caption)
    })
  }
  /** What a box breaks by its room: a size on a form part or its box, a row of parts by hand. */
  const boxOf = (box: Opening, laid: readonly ts.Node[], part: boolean, named: Opening) => {
    const flyout = classesOf(named, consts).names.has(FLYOUT_FORM)
    const held = heldIn(box, laid)
    const inside = directChildren(laid)
    const wrapped = inside.length === 1 ? inside.filter(isPart).map(tagOf) : []
    const sized = part ? [tagOf(box)] : held.length > 0 ? held : wrapped
    const size = sizeOf(box, classesOf(box, consts))
    const shown = size !== undefined && (sized.length > 0 || flyout)
    return { size: shown ? size : undefined, sized, rowPart: rowPartOf(held, laid) }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxFragment(node)) readCaptions(node.children)
    if (isJsx(node)) {
      const opening = openingOf(node)
      const tag = tagOf(opening)
      const own = ts.isJsxElement(node) ? node.children : []
      const part = isPart(opening)
      const classes = classesOf(opening, consts)
      if (tag in FORM_ELEMENTS && part) note('R1', opening, `<${tag}>`, FORM_ELEMENTS[tag])
      if (tag in PRIMITIVES && part) note('R2', opening, `<${tag}>`, PRIMITIVES[tag])
      if (FIELDS.has(tag) && !hasHint(opening)) note('R3', opening, `<${tag}> without a hint`)
      if (tag === 'button') note('R5', opening, '<button>')
      // A wrapper of the file is read as its own root, around the caller's children and its own:
      // what the root breaks alone is counted where it is written, never again at each call.
      const root = wrappers.get(tag)
      const laid = root ? root.children.flatMap(one => (isSlot(one) ? [...own] : one)) : own
      const box = root?.openingElement ?? opening
      const alone = root && boxOf(box, root.children, isPart(root), box)
      const counted = !alone || (alone.size ?? alone.rowPart) === undefined
      const { size, sized, rowPart } = boxOf(box, laid, part, opening)
      if (counted && size !== undefined) {
        const search = sized.length > 0 && sized.every(one => one === 'SearchField')
        const why = classes.names.has(FLYOUT_FORM) ? 'flyout' : search ? 'search' : 'R4'
        note('R4', opening, `<${tag}> ${size}`, INSTEAD[why])
      } else if (counted && rowPart !== undefined)
        note('R6', opening, `<${tag}> lays out <${rowPart}> beside its neighbours by hand`)
      else if (part && !intrinsic(tag) && !(tag in PRIMITIVES) && !NOT_A_ROW.has(tag)) {
        const layout = classes.utilities.find(utility => LAYOUT.test(utility))
        if (layout !== undefined)
          note('R6', opening, `<${tag}> laid out by its caller "${layout}"`, INSTEAD.layout)
      }
      if (ROWS.has(tag))
        for (const child of directChildren(own))
          if (BUTTONS.has(tagOf(child)))
            note('R6', child, `<${tagOf(child)}> as the control of <${tag}>`, INSTEAD.button)
      if (ts.isJsxElement(node)) readCaptions(node.children)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return hits
}

type Counts = Record<string, Partial<Record<Rule, number>>>

/** What the features still break of R1 to R4 and R6: the baseline the lots shrink (audit §9). */
const NOT_YET: Counts = {
  'components/DynamicForm/DynamicFormControl.tsx': { R2: 1 },
  'components/Setting/SettingLine.tsx': { R1: 1, R6: 1 },
  'components/Setting/SettingRowColorControl.tsx': { R1: 1, R4: 1 },
  'components/Setting/SettingRowTextControl.tsx': { R2: 1, R4: 1 },
  'features/animation/components/AnimationGraphConditionRow.tsx': { R2: 1, R3: 4 },
  'features/animation/components/AnimationGraphExpert.tsx': { R3: 1 },
  'features/animation/components/AnimationGraphStateForm.tsx': { R3: 4 },
  'features/animation/components/AnimationGraphTransitionForm.tsx': { R3: 1 },
  'features/character/components/CharacterMapping.tsx': { R4: 1 },
  'features/character/components/CharacterMappingRow.tsx': { R6: 2 },
  'features/character/components/CharacterNotifies.tsx': { R2: 2 },
  'features/character/components/CharacterTransport.tsx': { R2: 1, R4: 1 },
  'features/compile/ModelOptionsForm.tsx': { R2: 1, R6: 1 },
  'features/content/BulkRenameDialog.tsx': { R1: 2, R2: 2, R4: 1, R6: 1 },
  'features/details/CollisionSection.tsx': { R2: 3, R4: 1 },
  'features/details/ComponentsSection.tsx': { R2: 1 },
  'features/details/EngineSections.tsx': { R3: 1 },
  'features/details/LightGroupsRow.tsx': { R1: 1, R2: 2, R6: 1 },
  'features/details/ScenePartitionSection.tsx': { R6: 1 },
  'features/document/NewDocument/NewDocumentChoiceField.tsx': { R1: 3, R2: 1 },
  'features/document/NewDocument/NewDocumentForm.tsx': { R6: 1 },
  'features/document/NewDocument/NewDocumentNameField.tsx': { R1: 1, R2: 1, R6: 1 },
  'features/foliage/FoliageDetails.tsx': { R1: 2, R2: 4, R6: 1 },
  'features/foliage/FoliagePanel.tsx': { R2: 1 },
  'features/gameMode/GameModePanel.tsx': { R2: 1, R6: 1 },
  'features/gui/GuiDetails.tsx': { R2: 1 },
  'features/gui/GuiFields.tsx': { R2: 2, R4: 2 },
  'features/image/components/ImageToolOptions.tsx': { R4: 1 },
  'features/input/components/InputMapExpertBinding.tsx': { R3: 1 },
  'features/input/components/InputMapExpertGamepad.tsx': { R3: 1 },
  'features/input/components/InputMapExpertKeyboard.tsx': { R3: 1 },
  'features/landscape/WorldToolsCreate.tsx': { R2: 1 },
  'features/landscape/WorldToolsMask.tsx': { R2: 1 },
  'features/landscape/WorldToolsRamp.tsx': { R2: 1 },
  'features/landscape/WorldToolsRegion.tsx': { R2: 1 },
  'features/landscape/WorldToolsScatterAssets.tsx': { R2: 1 },
  'features/landscape/WorldToolsSpline.tsx': { R2: 1 },
  'features/material/components/PostMaterialsSection.tsx': { R6: 1 },
  'features/modules/ModulesWindow.tsx': { R2: 1 },
  'features/particles/components/ParticleGradientField.tsx': { R2: 1 },
  'features/particles/components/ParticleLink.tsx': { R2: 1 },
  'features/particles/components/ParticleModuleBlock.tsx': { R2: 1 },
  'features/quality/QualityPresetSection.tsx': { R2: 1, R6: 1 },
  'features/quality/QualityResolutionSection.tsx': { R2: 1 },
  'features/settings/AccountSettings/AccountSettingsRowEditor.tsx': { R6: 1 },
  'features/settings/Setting/SettingRowControl.tsx': { R1: 1, R2: 3, R4: 2, R6: 1 },
  'features/settings/SettingSchemaList.tsx': { R1: 2, R2: 3, R4: 2 },
  'features/shell/Dialogs.tsx': { R1: 1, R2: 1, R6: 1 },
  'features/viewport/snap/ViewportLensControl.tsx': { R4: 1 },
  'features/viewport/snap/ViewportSnapSurfaceMenu.tsx': { R4: 1 },
  'features/viewport/snap/ViewportSpeedMenu.tsx': { R2: 1, R6: 1 },
}

/** The raw `<button>` (R5), mostly list rows, tiles and links rather than forms: cured apart. */
const BUTTONS_NOT_YET: Counts = {
  'features/character/components/CharacterNotifies.tsx': { R5: 1 },
  'features/character/components/CharacterRetargetControls.tsx': { R5: 1 },
  'features/code/Problems.tsx': { R5: 1 },
  'features/compile/CompileWindowRow.tsx': { R5: 1 },
  'features/content/FileInfoWindow/FileInfoWindowBody.tsx': { R5: 1 },
  'features/content/FileInfoWindow/SizeMap.tsx': { R5: 1 },
  'features/document/NewDocument/NewDocumentNoProject.tsx': { R5: 1 },
  'features/document/NewDocument/NewDocumentTemplateTile.tsx': { R5: 1 },
  'features/history/UndoHistory.tsx': { R5: 2 },
  'features/material/components/MaterialGraphNode.tsx': { R5: 1 },
  'features/particles/components/ParticleEmitterList.tsx': { R5: 1 },
  'features/sequenceEditor/components/Sequence/Headers/SequenceHeadersBinding.tsx': { R5: 1 },
  'features/sequenceEditor/components/SequenceView.tsx': { R5: 1 },
  'features/settings/SettingsWindow/SettingsWindowResultRow.tsx': { R5: 1 },
  'features/settings/SettingsWindow/SettingsWindowSearchResults.tsx': { R5: 1 },
  'features/shell/Documents/RecentDocuments.tsx': { R5: 1 },
  'features/shell/EngineReadout.tsx': { R5: 1 },
  'features/shell/LicencesWindow.tsx': { R5: 1 },
  'features/shell/MenuBar.tsx': { R5: 1 },
  'features/shell/StatusBar.tsx': { R5: 1 },
  'features/timeline/components/Timeline/Row/TimelineRowGrip.tsx': { R5: 1 },
  'features/viewport/PaneGrid/ViewportPaneGridMenu.tsx': { R5: 1 },
}

type List = { name: string; rules: readonly Rule[]; entries: Counts }

/** The two lists, each with the rules it counts and the name it is written under. */
const LISTS: List[] = [
  { name: 'NOT_YET', rules: ['R1', 'R2', 'R3', 'R4', 'R6'], entries: NOT_YET },
  { name: 'BUTTONS_NOT_YET', rules: ['R5'], entries: BUTTONS_NOT_YET },
]

type Hits = Record<string, Hit[]>

const timesIn = (hits: readonly Hit[], rule: Rule): number =>
  hits.filter(hit => hit.rule === rule).length

/** How many times the file breaks the rule, its named exception taken off. */
const countOf = (hits: Hits, path: string, rule: Rule): number =>
  Math.max(0, timesIn(hits[path] ?? [], rule) - (EXCEPTIONS[path]?.rules[rule] ?? 0))

/** A list as Prettier writes it, sorted: one line per file, or three where one passes 100. */
function written(entries: Counts, name: string, rules: readonly Rule[]): string {
  const lines = Object.keys(entries)
    .sort()
    .flatMap(path => {
      const held = rules.filter(rule => (entries[path]?.[rule] ?? 0) > 0)
      if (held.length === 0) return []
      const said = held.map(rule => `${rule}: ${entries[path]?.[rule]}`)
      const line = `  '${path}': { ${said.join(', ')} },`
      if (line.length <= 100) return [line]
      return [`  '${path}': {`, ...said.map(one => `    ${one},`), '  },']
    })
  return lines.length === 0
    ? `const ${name}: Counts = {}`
    : `const ${name}: Counts = {\n${lines.join('\n')}\n}`
}

/**
 * What a list says: its errors, the list lowered to paste when one only asks to lower (never
 * letting a file break more), and for a rebase every count found and each entry it would raise.
 */
function verdict(hits: Hits, list: List) {
  const [errors, risen]: string[][] = [[], []]
  const [lowered, all]: Counts[] = [{}, {}]
  for (const [path, entry] of Object.entries(list.entries)) {
    const said = list.rules.filter(rule => entry[rule] !== undefined)
    const stray = Object.keys(entry).filter(rule => !list.rules.some(one => one === rule))
    if (!(path in hits)) {
      errors.push(`${path} is no longer read (renamed, moved or deleted): remove its entry`)
    } else if (stray.length > 0) {
      const home = LISTS.find(other => other.rules.some(one => one === stray[0]))?.name
      errors.push(`${path} lists ${stray.join(', ')} in ${list.name}: it belongs in ${home}`)
    } else if (said.length === 0 || said.some(rule => entry[rule] === 0)) {
      errors.push(`${path} has an entry of 0: remove it, the list holds only what still breaks`)
    }
  }
  let lower = errors.length > 0
  for (const path of Object.keys(hits).sort())
    for (const rule of list.rules) {
      const now = countOf(hits, path, rule)
      const allowed = list.entries[path]?.[rule] ?? 0
      all[path] = { ...all[path], [rule]: now }
      if (Math.min(now, allowed) > 0)
        lowered[path] = { ...lowered[path], [rule]: Math.min(now, allowed) }
      if (now < allowed) {
        lower = true
        errors.push(`${path} breaks ${rule} ${now} times now, ${allowed} written: lower it`)
      }
      if (now <= allowed) continue
      risen.push(`${path} ${rule}: ${allowed} → ${now}`)
      const found = (hits[path] ?? []).filter(hit => hit.rule === rule)
      const excused = EXCEPTIONS[path]?.rules[rule] ?? 0
      const why =
        excused > 0
          ? `, ${excused} of the ${found.length} found excused (${EXCEPTIONS[path]?.reason})`
          : ''
      errors.push(
        [
          `${path} breaks ${rule} ${now} times, ${allowed} allowed${why}. Cure it, never raise the entry save where a line says no shared way exists yet:`,
          ...found.map(hit => `  line ${hit.line} ${hit.what}: use ${hit.instead}`),
          `  read ${READ_MORE}`,
        ].join('\n'),
      )
    }
  return { errors, paste: lower ? written(lowered, list.name, list.rules) : null, risen, all }
}

describe('the forms of the editor', READS_EVERY_FILE, () => {
  let hits: Hits = {}
  // Read before the tests, so a crash of the reading fails them by name within the timeout. A file
  // that does not parse is read as far as the parser recovers: the type check refuses it.
  beforeAll(() => {
    hits = Object.fromEntries(
      Object.entries(SOURCES)
        .filter(([raw]) => raw.endsWith('.tsx'))
        .map(([raw, code]) => [raw.slice(2), hitsIn(raw.slice(2), code)]),
    )
  }, READS_EVERY_FILE.timeout)

  it('finds the files at all, so the rules below cannot pass on an empty list', () => {
    const paths = Object.keys(hits)
    expect(paths.filter(path => path.startsWith('features/')).length).toBeGreaterThan(300)
    expect(paths.some(path => path.startsWith('components/Setting/'))).toBe(true)
    expect(paths.some(path => path.startsWith('components/DynamicForm/'))).toBe(true)
  })

  it.each(LISTS)('break no more than $name allows, which only shrinks', list => {
    const { errors, paste, risen, all } = verdict(hits, list)
    if (import.meta.env.FORM_GUARD_REBASE === '1')
      expect.fail(
        `FORM_GUARD_REBASE=1 fails on purpose. It would accept, beyond ${list.name}:\n${risen.join('\n') || '(nothing)'}\nBelow is every break found today, NEW ONES INCLUDED: paste it only for a rebase the lead decided, then run again without the variable.\n${written(all, list.name, list.rules)}`,
      )
    const message = paste ? `\nLowered, to paste over ${list.name}:\n${paste}\n` : undefined
    expect(errors, message).toEqual([])
  })

  it('still needs each exception it names', () => {
    const stale = Object.entries(EXCEPTIONS).flatMap(([path, { rules }]) => {
      const found = hits[path]
      if (found === undefined) return [`${path} is no longer read: remove its exception`]
      return RULES.filter(rule => (rules[rule] ?? 0) > timesIn(found, rule)).map(
        rule => `${path} breaks ${rule} less than its exception says: lower it`,
      )
    })
    expect(stale).toEqual([])
  })
})

describe('the reading of a form', () => {
  const PANEL = 'function Panel() { return <PropertySection><XField /></PropertySection> };\n'
  const PAIR = 'const Pair = memo(() => <div className="flex"><XField /><X /></div>);\n'
  const SHELL = 'function Shell({ children }) { return <p className="flex">{children}<X /></p> };\n'
  const IMPORT = (f: string) => `import { BAR } from '${f}';\n<p className={BAR}><XField /></p>`
  const FILES = {
    './features/a/s.ts': "const B = 'flex-col'\nexport const BAR = cn(B, 'w-80')",
    './features/a/i/index.ts': "export const BAR = 'w-80'",
    './features/a/c1.ts': "import { C } from './c2'",
    './features/a/c2.ts': "import { C } from './c1'",
  }
  const SIZES =
    'md:w-40 !w-40 w-40! [&>*]:w-40 size-40 [flex-basis:1px] w-sm min-w-xs w-fit w-max w-screen max-w-40 basis-1/2'
  const RESETS = '<R />|a && <R />|a ? <R /> : 0|<><R /></>|<p className="flex"><R /><X /></p>'
  const HIDDEN = 'className="hidden"|hidden|hidden={true}'
  const RESET = '<ResetButton label={l} description={d} />'
  const reset = (r: string) =>
    `<PropertySection actions={${r.replace('<R', RESET.slice(0, -3))}} />`
  const ROW = (box: string) =>
    `function Row({ children }) { return <div className="flex ${box}"><XField />{children}</div> };\n`
  const F = (body: string) => `function F() { ${body} };\n<p className="w-4"><F /></p>`
  const DETAILS = `<div className="flex h-full"><aside className="w-60"><Collection /></aside><div className="flex min-w-0 flex-1 flex-col gap-2"><TextField hint={h} /><NumberField hint={h} /></div></div>`

  // What a code breaks, its rules sorted: `XField` is a form part, `X` is not.
  it.each([
    ['R1 R2', `<label>{t('x')}<Checkbox /></label>`],
    ['R3', '<SelectField label="x" />'],
    ['R4', '<div className="grid grid-cols-2"><XField /><X /></div>'],
    ['R5', '<button type="button" />'],
    ['', `<div className="w-80">{/* a <label> */}<XField /><span className="w-24" /></div>`],
    ['', '<div className="min-w-0 max-w-full flex-1"><NumberField hint={h} /><X /></div>'],
    // C2: a row laid out by hand; a bar's search, a heading's actions, two branches are not.
    ['R6', '<div className="flex"><div className="min-w-0 flex-1"><XField /></div><X /></div>'],
    ['R6', '<SelectField className="min-w-0 flex-1" hint={h} />'],
    ['R6', '<PropertyRow label="x"><Button>x</Button></PropertyRow>'],
    ['R6', `<div className="flex flex-col"><span>{t('x')}</span><FolderPicker /></div>`],
    ['R2 R6', '<span className="flex">{n}<ResetButton /></span>'],
    ['R6', '<div className="flex">{list.map(one => <XField key={one} />)}</div>'],
    ['', '<div className="flex"><X /><SearchField hint={h} className={HEADER_SEARCH} /></div>'],
    ['R2', `<div className="flex"><span className={LABEL}>{t('x')}</span><FieldActions /></div>`],
    ['', '<div className="flex flex-col">{a ? <span>{b}</span> : <PropertyRow />}</div>'],
    // C3: a width written another way; C4: a palette is no form, a flyout's width is.
    ...SIZES.split(' ').map(size => ['R4', `<XField className="${size}" />`]),
    ['R4', '<XField style={{ minWidth: 40 }} />'],
    ['R4', `const W = 'w-40';\n<XField className={W} />`],
    ['R4', '<XField className={`w-${n}`} />'],
    ['', '<XField className={cn(FIELD_ROW, W)} />'],
    ['', '<div className="flex w-60 flex-col"><SearchField hint={h} /><Rows /></div>'],
    ['R4', `<div className={cn(FLYOUT_FORM, 'w-80')}><Rows /></div>`],
    // C5: an empty hint; C6: the shared fields that take one; C7: a file chooser always hidden.
    ['R3', '<NumberField hint="" />'],
    ['R3', '<NumberField hint={undefined} />'],
    ['R3', '<PropertyControl label="x" />'],
    ['R3', '<TitleBarSelect label="x" />'],
    ...HIDDEN.split('|').map(one => ['', `<input type={'file'} ${one} />`]),
    ['R1', '<input type="file" hidden={!show} />'],
    ['R1', '<input type="file" />'],
    ['', '<div className="grid grid-cols-2"><input type="file" className="sr-only" /></div>'],
    // D1: a component of the file is a part when its root is one; D2: a feature file's constant.
    ['', `${PANEL}<div className="flex h-full"><Panel /><X /></div>`],
    ['', `${PANEL}<aside className="w-72"><Panel /></aside>`],
    ['R4', 'function Rows() { return <XField /> };\n<div className="w-40"><Rows /></div>'],
    ['R4 R6', `${PAIR}<div className="w-40"><Pair /></div>`],
    ['R4', IMPORT('./a/s')],
    ['R4', IMPORT('@/features/a/s')],
    ['', IMPORT('@/components/s')],
    // D3: a bare grid is a column, one element alone no row; D4: a section's reset however written.
    ['', '<div className="grid gap-2"><XField /><X /></div>'],
    ['R6', '<div className="grid grid-flow-col"><XField /><X /></div>'],
    ['', '<div className="flex justify-end"><XField /></div>'],
    ...RESETS.split('|').map(one => ['', reset(one)]),
    // D5 a picker named, D6 a constant declared twice, D7 a wrapper's row, D8 a bar's search.
    ['', '<div className="flex"><CharacterMotionPicker /><X /></div>'],
    ['R6', '<div className="flex"><ModelPicker /><X /></div>'],
    ['', `const W = 'flex'\nfunction A() { const W = 'w-40' };\n<XField className={W} />`],
    ['R6', `${SHELL}<Shell><XField /></Shell>`],
    ['', '<SearchField hint={h} className="min-w-0 flex-1" />'],
    // E1 a column of fields beside a list, E2 one child under a condition, E3 a reset hoisted.
    ['', DETAILS],
    ['', '<div className="flex justify-end">{show && <XField />}</div>'],
    ['', '<div className="flex">{a ? <XField /> : <YField />}</div>'],
    ['', `const r = a ? ${RESET} : null;\n<PropertySection actions={r} />`],
    ['R2', '<ResetButton label={l} />'],
    // E4 a wrapper counted once, its call's own classes read; E5 grids; E7 an import cycle.
    ['R6', `${ROW('gap-2')}<Row />`],
    ['R4 R6', `${ROW('w-40')}<><Row /><Row className="flex-1" /></>`],
    ['R4', '<div className="grid [grid-template-columns:auto_1fr]"><XField /><X /></div>'],
    ['R4', `<div className="grid" style={{ gridTemplateColumns: 'a' }}><XField /><X /></div>`],
    ...['1', 'none'].map(n => ['', `<div className="grid grid-cols-${n}"><XField /><X /></div>`]),
    ['', "import { C } from './a/c1';\n<XField className={C} />"],
    // E9 a root under a condition, not an inner function's; a part seen on a second pass.
    ['R4', F('return a ? (<XField />) : null')],
    ['', F('const r = () => { return <XField /> }; return <X />')],
    ['R4', `${F('return <G />')};\nfunction G() { return <XField /> }`],
    ['R3', '<NumberField {...EDIT_GESTURE} />'],
    ['R6', `<><span>{t('x')}</span><XField /></>`],
    ['R2', '<Checkbox className="flex-1" />'],
    ['R4', IMPORT('./a/i')],
  ])('sees "%s" in %s', (expected, code) => {
    const found = hitsIn('features/p.tsx', code, FILES).map(hit => hit.rule)
    expect(found.sort().join(' ')).toBe(expected)
  })
})

describe('the verdict of a list', () => {
  const list = { name: 'NOT_YET', rules: ['R1', 'R2'] satisfies Rule[] }
  const hit = (rule: Rule, line: number): Hit => ({ rule, line, what: '<x>', instead: 'X' })

  it('C1 prints to paste only what lowers, and reports what grows (E8: a rebase too)', () => {
    const hits = { 'a.tsx': [hit('R1', 3), hit('R1', 4), hit('R1', 5)], 'c.tsx': [hit('R1', 9)] }
    const found = verdict(
      { ...hits, 'b.tsx': [] },
      { ...list, entries: { 'a.tsx': { R1: 2 }, 'b.tsx': { R2: 1 } } },
    )
    expect(found.paste).toBe(`const NOT_YET: Counts = {\n  'a.tsx': { R1: 2 },\n}`)
    expect(found.errors.join('\n')).toMatch(/a\.tsx .*R1.*3.*2 allowed[\s\S]*line 5/)
    expect(found.errors.join('\n')).toMatch(/c\.tsx .*R1/)
    expect(found.risen).toEqual(['a.tsx R1: 2 → 3', 'c.tsx R1: 0 → 1'])
  })

  it('C8 says to remove an entry of a file gone, and refuses an entry of 0', () => {
    const found = verdict(
      { 'z.tsx': [] },
      { ...list, entries: { 'gone.tsx': { R1: 1 }, 'z.tsx': { R1: 0 } } },
    )
    expect(found.errors.join('\n')).toMatch(/gone\.tsx.*remove its entry/)
    expect(found.errors.join('\n')).toMatch(/z\.tsx.*0.*remove/)
    expect(found.paste).toBe('const NOT_YET: Counts = {}')
    const r5 = verdict({ 'z.tsx': [] }, { ...list, entries: { 'z.tsx': { R5: 1 } } })
    expect(r5.errors.join('\n')).toMatch(/z\.tsx.*R5.*belongs in BUTTONS_NOT_YET/)
  })

  it('C8 says how many hits an exception excuses, and what to use instead', () => {
    expect(hitsIn('p.tsx', 'const p = <Select />')[0]?.instead).toMatch(/SelectField/)
    const path = 'features/image/components/ImageColors.tsx'
    const hits = { [path]: [hit('R2', 1), hit('R2', 2), hit('R2', 3)] }
    const found = verdict(hits, { ...list, entries: {} })
    expect(found.errors.join('\n')).toMatch(/R2 1 times, 0 allowed, 2 of the 3 found excused/)
  })

  it('E6 names the one cure of each width or button, and says where none exists yet', () => {
    const instead = (code: string) => hitsIn('features/p.tsx', code)[0]?.instead
    expect(instead('<XField className="w-40" />')).toMatch(/^the row's own columns/)
    expect(instead('<SearchField hint={h} className="w-40" />')).toMatch(/^HEADER_SEARCH .*whole/)
    const [flyout, button] = [
      `<p className={cn(FLYOUT_FORM, 'w-80')} />`,
      '<PropertyRow><Button /></PropertyRow>',
    ]
    expect(instead(flyout)).toMatch(/^FLYOUT_FORM .*longest name.*lot L6.*NOT_YET/)
    expect(instead(button)).toMatch(/^nothing yet.*ActionField.*lot L4a.*NOT_YET/)
  })

  it('C8 prints a list Prettier keeps: empty, or a long path on three lines', () => {
    expect(written({}, 'NOT_YET', ['R1'])).toBe('const NOT_YET: Counts = {}')
    const long = `features/${'x'.repeat(80)}.tsx`
    expect(written({ [long]: { R1: 1 } }, 'NOT_YET', ['R1'])).toBe(
      `const NOT_YET: Counts = {\n  '${long}': {\n    R1: 1,\n  },\n}`,
    )
  })
})
