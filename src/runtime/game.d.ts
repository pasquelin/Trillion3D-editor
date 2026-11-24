/**
 * The game script API: what a script in `Scripts/*.ts` imports from `@game`.
 * One source of truth: the runtime implements it (`runtime/scripting.ts`) and the code editor
 * reads this very file for completion (`features/code/monacoSetup.ts`).
 *
 * ```ts
 * import { defineScript } from '@game'
 *
 * export default defineScript({
 *   props: { speed: 90 },
 *   onUpdate(self, game, dt) {
 *     self.rotate(0, self.props.speed * dt, 0)
 *   },
 * })
 * ```
 */
declare module '@game' {
  export type Vec3 = [number, number, number]
  export type PropValue = string | number | boolean | Vec3 | null

  /** One actor of the scene, as a script drives it. Angles in degrees, distances in metres. */
  export type ActorHandle = {
    readonly id: string
    readonly name: string
    readonly tags: readonly string[]
    /** This script's props: its defaults, overridden by the values set in the Details panel. */
    readonly props: Record<string, PropValue>
    /** False once destroyed: it still reads where it fell (its `material` and `ragdoll` null), and
     *  nothing written to it lands. */
    readonly alive: boolean
    getPosition(): Vec3
    setPosition(x: number, y: number, z: number): void
    /** Moves by an offset, in the scene's axes. */
    move(x: number, y: number, z: number): void
    getRotation(): Vec3
    setRotation(x: number, y: number, z: number): void
    /** Turns by angles in degrees. */
    rotate(x: number, y: number, z: number): void
    getScale(): Vec3
    setScale(x: number, y: number, z: number): void
    /** Turns the actor's -Z toward a point. */
    lookAt(x: number, y: number, z: number): void
    visible: boolean
    /** Paints a mesh actor's material. */
    setColor(hex: string): void
    /**
     * The material file this mesh actor wears (Details › Material file), its parameters to change
     * on this actor alone; null when it wears none.
     */
    readonly material: MaterialHandle | null
    /** Metres from another actor, or from the player when omitted: Infinity from the player once
     *  its scene ended. */
    distanceTo(other?: ActorHandle | PlayerHandle): number
    /** Physics bodies: a push, in newton-seconds. */
    impulse(x: number, y: number, z: number): void
    /** Physics bodies: speed in m/s, read or written. */
    getVelocity(): Vec3
    setVelocity(x: number, y: number, z: number): void
    hasTag(tag: string): boolean
    /** Removes the actor from the game (the scene file is untouched). */
    destroy(): void
    /**
     * Asks the character controller to walk this body (the Player Start the script sits on): a
     * DIRECTION relative to where the player looks, `walk(0, -1)` being straight ahead, as a
     * stick pushed forward reads. Gravity, slopes and walls still apply; the pace is the player
     * settings'. It REPLACES the keys for this frame: call it every frame to own the body, never
     * to leave it to the player; `walk(0, 0)` stands still.
     */
    walk(x: number, z: number): void
    /** Asks for a jump. It ADDS to the jump button: a script cannot stop a player from jumping. */
    jump(): void
    /** Drives THIS vehicle (the scene's avatar in vehicle mode): throttle and steering from −1 to 1. */
    drive(throttle: number, steer: number, handBrake?: boolean): void
    /** Flies THIS aircraft (the avatar in aircraft mode): stick and rudder −1 to 1, throttle a rate. */
    fly(pitch: number, roll: number, yaw: number, throttle: number): void
    /** What this actor plays, when it is a model: its clips, its graph, a cross-fade. */
    readonly anim: AnimHandle
    /** Its ragdoll, when it is a model whose Details › Ragdoll is on and has loaded; else null. */
    readonly ragdoll: RagdollHandle | null
    /**
     * Each wheel of THIS vehicle (Details › Physics › Machine), in the order of its wheels, as the
     * physics left it after its last step: what it presses on, how it slides, what it rolls on.
     * Empty for any other actor, and once destroyed.
     */
    readonly wheels: readonly WheelState[]
    /** The engine object itself, for anything the API does not cover; null once the frame the
     *  actor was destroyed in ends. */
    readonly object: unknown
  }

  /** What a vehicle's wheel tells after the physics' last step (`self.wheels`). */
  export type WheelState = {
    /** Whether it touches the ground. */
    readonly onGround: boolean
    /** How far its spring is pressed in, 0 at full droop to 1 at full bump. */
    readonly compression: number
    /** Its slip ratio along the tyre: 0 rolling, 1 locked; 0 on a tracked vehicle. */
    readonly longitudinalSlip: number
    /** Its slip angle, in radians, between where it heads and where it goes; 0 on a tracked
     *  vehicle. */
    readonly lateralSlip: number
    /** Its spin, in radians per second, positive rolling forward. */
    readonly angularVelocity: number
    /** Where it touches the ground, in the world; [0, 0, 0] while it touches none. */
    readonly contactPoint: Vec3
    /** The ground's normal where it touches it, in the world; [0, 0, 0] while it touches none. */
    readonly contactNormal: Vec3
    /** The weight its spring presses its tyre on the ground with, in newtons; 0 off the ground. */
    readonly load: number
    /** How fast its tread slides over the ground along the wheel, in m/s: above 0 spinning,
     *  below 0 braked or locked; a track's, at its sprocket. 0 off the ground. */
    readonly slideAlong: number
    /** How fast its tread slides over the ground across the wheel, in m/s, positive to the
     *  wheel's right; 0 off the ground. */
    readonly slideAcross: number
    /** What of a terrain it rolls on: 0 the terrain's own ground, 1 and up the paint layer that
     *  rules there (the first layer 1); −1 on any other ground, and off the ground. */
    readonly groundMaterial: number
  }

  /** A material parameter's value: a number, `#rrggbb`, [r, g, b, a] (linear), an image path, a switch. */
  export type MaterialValue = number | string | boolean | number[]

  /**
   * The material file a mesh actor wears, changed on this actor alone: its scalar, vector, colour,
   * texture and switch parameters set per actor. The file and the other actors wearing it are
   * untouched; a change lasts until `reset` or the end of the game. A number or a colour of a
   * graph parameter is written at once and costs nothing, every frame if need be; an image, a
   * switch or a plain material's attribute builds the material again (a switch compiles it). A
   * name the file does not have is a warning.
   */
  export type MaterialHandle = {
    /** The `.mtlx` worn, `Materials/Rock.mtlx`. */
    readonly file: string
    /** Its parameters' names: the graph's parameter nodes, or a plain material's attributes
     *  (`color`, `roughness`…); empty until the file is read, a moment after the game starts. */
    readonly parameters: readonly string[]
    /** A parameter's value as this actor draws it; undefined for a name it does not have. */
    get(name: string): MaterialValue | undefined
    setScalar(name: string, value: number): void
    /** A vector parameter: [r, g, b, a], linear. */
    setVector(name: string, value: [number, number, number, number]): void
    /** A colour, `#rrggbb`: a vector parameter's (its alpha kept), or a plain material's colour. */
    setColor(name: string, hex: string): void
    /** An image of the project, `Images/Rust.png`, for a texture parameter. */
    setTexture(name: string, path: string): void
    /** A static switch: the material is compiled again. */
    setSwitch(name: string, on: boolean): void
    /** Gives every parameter back to the file. */
    reset(): void
  }

  /** How `anim.play` plays a clip. */
  export type AnimPlayOptions = {
    /** Starts over at the end; true by default. */
    loop?: boolean
    /** 2 plays it twice as fast, 0 holds the pose; 1 by default, 4 at most. */
    rate?: number
    /** Seconds into the clip it starts from; 0 by default. */
    start?: number
    /** Seconds the clip playing until now fades out over this one; 0 cuts at once. */
    fade?: number
  }

  /**
   * What a model actor plays, as a script drives it — play a clip, set its rate, stop, as AI
   * Desktop Studio's `self.anim` does. A clip is named as Details › Animation names it: one the
   * model ships (`'Walk'`), a motion file of the project (`'Animations/Run.glb'`), or a clip of
   * the editor's library (`'Jump'`), retargeted onto the model. Notifies and graph markers go on
   * the bus: `game.on('Footstep', …)`, and `game.on('AnimationEvent', e => …)` with
   * `{ actor, clip | state, event }`; a clip that does not loop ends with `AnimationFinished`.
   * While the project switches the animation module off, no model plays: its handle is still —
   * `state` `''`, `time` 0, `playing` false, no `clips`, `speed` kept as set and changing nothing,
   * every call doing nothing —, nothing thrown, but a clip played with `loop: false` ends at the
   * next frame with `AnimationFinished`, as it would have.
   */
  export type AnimHandle = {
    /** The clip playing, or in graph mode the state the graph stands in; `''` for none. */
    readonly state: string
    /** Seconds into that clip (cycles of a blended state). */
    readonly time: number
    readonly playing: boolean
    /** The clips the model's own file carries. */
    readonly clips: readonly string[]
    /** Multiplies every rate: 0.5 plays everything at half speed. 1 by default. */
    speed: number
    /** Plays a clip; in graph mode, a state of the graph by its id is forced instead, until `stop`. */
    play(name: string, options?: AnimPlayOptions): void
    /** Plays a clip, fading the one playing until now out over `seconds`. */
    crossfade(name: string, seconds: number, options?: AnimPlayOptions): void
    /** Stops the clip (fading it out to the rest pose over `fade` seconds); in graph mode, hands
     *  the body back to its graph. */
    stop(fade?: number): void
    /** Holds the pose where it is. */
    pause(): void
    resume(): void
    /** Jumps to a time in seconds of the clip playing. */
    seek(seconds: number): void
    /** Writes a parameter of the graph (one of its own); it stays until written again. */
    set(param: string, value: number | boolean): void
  }

  /**
   * A model's ragdoll in play: its body knocked over, pushed, let go and stood up again, with
   * muscles that pull it toward its animation and reflexes that catch it. Every event the engine
   * lists for it (`RAGDOLL_EVENTS`) goes on the bus with its `RagdollEventData`, named `Ragdoll`
   * and the event: `RagdollStumbled` (a step to catch a push), `RagdollFallen`, `RagdollGotUp`,
   * `RagdollGrabbed` (a hand grips), `RagdollTorn` (a part torn off), `RagdollStruck` (a moving
   * body's blow, heard only while a script listens to it)…
   */
  export type RagdollHandle = {
    /** `'animated'` follows the animation and pushes what it meets; `'active'` is pulled toward
     *  the animation by its muscles and reacts to hits; `'limp'` falls as a rag doll. */
    mode: 'animated' | 'active' | 'limp'
    /** Every muscle's strength at once, 0 to 4: higher resists hits better in `'active'`. */
    strength: number
    /** In `'active'`, how firmly the body is held where the animation puts it, 0 to 1. */
    hold: number
    /** Its reflexes, each 0 (off) to 1, live: `self.ragdoll.reflexes.getUp = 0` keeps it down. */
    readonly reflexes: RagdollReflexes
    /** Down: its root below half its standing height. */
    readonly fallen: boolean
    /** Every part at rest. */
    readonly settled: boolean
    /** Goes limp at once. */
    fall(): void
    /** Gets up: back to the animation, the pose blended over `seconds` (0.5 by default). */
    recover(seconds?: number): void
    /** Pushes the part nearest `point` (world, metres) — or the part of rank `part` — by `impulse`
     *  (N·s, world); the rank of the part struck. An `'animated'` ragdoll turns `'active'` first: a
     *  body struck reacts. */
    hit(point: Vec3, impulse: Vec3, part?: number): number
    /** A bullet: as `hit`, and the body reacts as a shot one — `reactions` (each 0 to 1: its arms,
     *  a fall to its knees, its head looking, its guts, a spin, a snap) over the defaults. */
    shot(point: Vec3, impulse: Vec3, reactions?: Record<string, unknown>, part?: number): number
    /** Asks an act (32 of them, `engine.schema ragdoll=true`: `'lean'`, `'crouch'`, `'curl'`,
     *  `'shiver'`, `'dodge'`, `'drag'`, `'blast'`, `'health'`…) with its options — numbers, words
     *  and points `[x, y, z]`; an `object` option is an actor, its handle or its name —; `null`
     *  lets go of it. Several at once, each eased in and out. */
    act(name: string, options?: Record<string, unknown> | null): void
    /** Whether the act `name` is held. */
    acting(name: string): boolean
    /** Plays a behaviour of the catalogue (97 of them, `engine.schema ragdoll=true`: a catch step,
     *  a fall over a wall, a stagger…) with its parameters; `object` is an actor, its handle or its
     *  name, for a behaviour that holds a weapon or anchors on something. */
    perform(id: string, params?: Record<string, unknown>): void
    /** Whether it is in a state: `'standing'`, `'stumbling'`, `'teetering'`, `'lostBalance'`,
     *  `'braced'`, `'kneeling'`, `'overWall'`, `'fallen'`, `'faceDown'`, `'settled'`, `'gripping'`,
     *  `'acting'`, `'floating'`, `'hanging'`, `'pulled'`, `'broken'`, `'animated'`. */
    is(state: string): boolean
    /** Turns its head toward `point` (world), until `null`. */
    lookAt(point: Vec3 | null): void
    /** Points the arm on `side` (-1 left, 1 right, 0 both) at `point`, until `null`. */
    aim(point: Vec3 | null, side?: -1 | 0 | 1): void
    /** Reaches for `point` with its hands and grips it once one touches. Options: `object` (the
     *  actor, handle or name, whose body carries the point), `hands` (-1, 0, 1), `strength`
     *  (newtons past which it lets go) and `pull` (0 to 1). */
    grab(point: Vec3, options?: Record<string, unknown>): void
    /** Lets go of what the hand on `side` grips (0, both, by default). */
    release(side?: -1 | 0 | 1): void
    /** Whether a hand grips. */
    readonly gripping: boolean
    /** Its tuning, group by group (`fall`, `step`, `fracture`…), each value in its unit: read
     *  whole, frozen: a change in place throws (`TypeError`); written as a patch:
     *  `self.ragdoll.tuning = { fall: { land: 0.6 } }`. */
    get tuning(): Readonly<Record<string, Readonly<Record<string, number>>>>
    set tuning(patch: Record<string, Record<string, number>>)
    /** Forgets every tuning value the scripts set. */
    resetTuning(): void
  }

  /**
   * A grid of a world-grid model, as its compile made it: the cells of the model stream by
   * its loading range. Live: a write shows from the next frame.
   */
  export type StreamingGridHandle = {
    /** Its name (what a streaming source targets it by), or null for a model compiled before
     *  grids were named. */
    readonly name: string | null
    /** Its rank among the model's grids: the main grids first, then the HLOD ones. */
    readonly rank: number
    /** Whether objects stream on it (a main grid), not HLOD actors. */
    readonly main: boolean
    /** The HLOD level of the actors it streams, 0 for a main grid. */
    readonly level: number
    /** Its finest cell's side, metres. */
    readonly cellSize: number
    /** The priority its cells load by, the lower the sooner. */
    readonly priority: number
    /** Metres from a source within which its cells load, above 0; read and written at run time,
     *  `null` gives back the compiled one. */
    get loadingRange(): number
    set loadingRange(range: number | null)
  }

  /** A cell of a world-grid model that loaded, showed, hid or was let go. */
  export type StreamingCellEvent = {
    /** The model actor whose cell it is; null for a cell of a model no actor of the game holds. */
    readonly actor: ActorHandle | null
    /** `'loaded'` (its objects are placed), `'shown'` (drawn), `'hidden'`, `'unloaded'` (let go). */
    readonly state: 'loaded' | 'unloaded' | 'shown' | 'hidden'
    /** `'cell'`: a cell file of a main grid; `'hlod'`: the HLOD actor standing for a cell. */
    readonly kind: 'cell' | 'hlod'
    /** Its rank in the partition (a cell) or in the HLOD chain. */
    readonly cell: number
    /** The rank of its grid among the model's (`StreamingGridHandle.rank`). */
    readonly grid: number
    /** Its level on its grid, 0 the finest. */
    readonly level: number
    /** `[level, x, z]` on its grid; null for an HLOD cell. */
    readonly coordinates: readonly number[] | null
    /** `[minX, minY, minZ, maxX, maxY, maxZ]`, metres of the model's frame. */
    readonly bounds: readonly number[]
  }

  /**
   * The streaming of the world's cells, for a scene whose models were compiled with a partition:
   * the cells load around the streaming sources (Streaming Source components) and the camera.
   * The engine fetches this code on first use: until `whenReady()` has resolved, `isComplete`
   * says false and `grids` says none. Listeners are released when the scene ends.
   */
  export type GameStreaming = {
    /** Resolves true once the streaming can be asked (false if the engine cannot provide it). */
    whenReady(): Promise<boolean>
    /**
     * Whether everything the sources wish is in the state they ask: every cell they reach shown
     * (or loaded, where they ask only that) and no page waiting. With `actors` (handles or names),
     * the sources standing at those actors only — true when none of them carries one. A source
     * added or moved waits a frame; true when no model is partitioned.
     */
    isComplete(actors?: (ActorHandle | string)[]): boolean
    /**
     * Hears each cell load, show, hide or unload: first, at once, those another listener already
     * heard loaded; then each change from the next frame. Nothing is followed while no script
     * listens, so the first listener hears the changes only. Returns what stops it.
     */
    onCell(listener: (event: StreamingCellEvent) => void): () => void
    /** The grids of a model actor (handle or name), the main grids first; none for a model
     *  compiled without a partition, one not yet loaded, or before `whenReady()`. */
    grids(actor: ActorHandle | string): StreamingGridHandle[]
  }

  /** What a ragdoll's event hands its listeners (`game.on('RagdollStruck', data => …)`). */
  export type RagdollEventData = {
    /** The name of the actor whose ragdoll told it. */
    readonly actor: string
    /** The part it tells of, for an event about one: torn off (`RagdollTorn`), struck
     *  (`RagdollStruck`). */
    readonly part?: RagdollPartInfo
    /** The name of the actor that struck, for a blow an actor dealt (`RagdollStruck`). */
    readonly by?: string
  }

  /** A part of a ragdoll, as its events name it. */
  export type RagdollPartInfo = {
    /** Its key: its bone's name, `name#rank` where several bones of the body bear it, its bone's
     *  rank for a bone with none. */
    readonly key: string
    /** The rank of the bone it moves in the skeleton. */
    readonly bone: number
    /** What it is in the body: `'pelvis'`, `'thigh'`, `'head'`… */
    readonly role: string
    /** -1 on the body's left, 1 on its right, 0 in its middle. */
    readonly side: -1 | 0 | 1
  }

  /** What catches a ragdoll, each 0 (off) to 1, as the engine names them (`engine.schema`
   *  ragdoll=true, `reflexes`). */
  export type RagdollReflexes = {
    /** In `'active'`, keeps its weight over its feet, stepping to catch a push; past it, falls. */
    balance: number
    /** Falling, reaches its hands for where it will strike. */
    brace: number
    /** Falling head first or hit on the head, arms beside the head. */
    protectHead: number
    /** Once down, moves weakly where it lies for a few seconds. */
    writhe: number
    /** In `'active'`, at rest after a fall, gets up by itself. */
    getUp: number
    /** A hit makes the part struck yield, and the balance steps to catch it. */
    stagger: number
    /** At a drop's edge, held back, leaning away, arms out, until it steadies or goes over. */
    teeter: number
    /** Its balance lost against a low wall, goes over it, trunk bent across the top. */
    overWall: number
    /** In a long fall, or held back at an edge, its arms circle the way its body turns. */
    windmill: number
  }

  /** Who is played: the character on the Player Start, or the vehicle or aircraft (avatar). */
  export type PlayerHandle = {
    readonly exists: boolean
    getPosition(): Vec3
    setPosition(x: number, y: number, z: number): void
    /** Back to the Player Start. */
    respawn(): void
  }

  export type Input = {
    /** Held now. Keys by `KeyboardEvent.code` (`KeyE`, `Space`, `ArrowUp`) or by letter (`e`). */
    down(key: string): boolean
    /** Went down since the last frame. */
    pressed(key: string): boolean
    /** Went up since the last frame. */
    released(key: string): boolean
    /**
     * A named one-dimensional action of the active control maps (`Controls/*.input.json`):
     * `axis('steer')`, `axis('throttle')`, −1 to 1, 0 when no active context names it. Keyboard
     * and gamepad alike; rebinding is a line of the map, not of the script.
     */
    axis(action: string): number
    /** -1, 0 or 1 from two keys: `axis('KeyA', 'KeyD')`. */
    axis(negative: string, positive: string): number
    /** A named two-dimensional action: `axis2('move')`, ahead being negative on y, as a stick. */
    axis2(action: string): Readonly<{ x: number; y: number }>
    /** Whether a named button action is held: `button('jump')`, `button('interact')`. */
    button(action: string): boolean
    /** Activates a context declared by a control map (`menu` for `menu.input.json`). */
    pushContext(id: string): void
    popContext(id: string): void
    /** Mouse buttons: 0 left, 1 middle, 2 right. */
    mouseDown(button?: number): boolean
    mousePressed(button?: number): boolean
  }

  /** The world's bloom pass, live: a write shows on the next frame. */
  export type BloomPass = {
    /** Multiplier of the glow, 0 or more; 0 is off. */
    intensity: number
    /** The luminance past which a pixel glows. */
    threshold: number
    /** Multiplier of the glow's spread. */
    sizeScale: number
  }

  /** The scene's depth of field (Scene settings › Post), live. */
  export type DepthOfFieldPass = {
    /** Metres in focus; 0 is off. */
    focusDistance: number
    /** The lens' f-stop, 1 to 32: the larger, the more is in focus. */
    aperture: number
  }

  /** The picture's look, as the scene's post settings left it: scripts may animate it. */
  export type Post = {
    /** A multiplier of the light, or `auto` when the engine meters it. */
    exposure: number | 'auto'
    /** 0 none. */
    vignette: number
    /** 0 to 10. */
    sharpness: number
    readonly bloom: BloomPass | null
    /** Null when the scene's post has no depth of field. */
    readonly depthOfField: DepthOfFieldPass | null
  }

  export type Anchor =
    | 'top-left'
    | 'top'
    | 'top-right'
    | 'left'
    | 'center'
    | 'right'
    | 'bottom-left'
    | 'bottom'
    | 'bottom-right'

  /** What an interface element holds while the game runs: its words, a bar's value, a box ticked. */
  export type UiValue = string | number | boolean

  /** A gesture on an interface element: a button pressed, a slider let go, a box ticked, Enter. */
  export type UiActionEvent = {
    /** The interface, by its file: `GUI/MainMenu.ui.json`. */
    readonly gui: string
    /** The element's id, and the name its author gave it. */
    readonly element: string
    readonly name: string
    /** The word in its Interaction › Action: `play`, `quit`, `resume`… */
    readonly action: string
    /** A slider's number, a checkbox's state, a field's text; null for a button. */
    readonly value: UiValue | null
  }

  /**
   * The game's interfaces (`.ui.json`, made in the GUI editor). An interface is named by its file
   * name (`'HUD'` for `GUI/HUD.ui.json`) or its project path; an element by its name or
   * its id. Without `gui`, an element is looked for in the open interfaces, topmost first.
   */
  export type GameGui = {
    /** Shows an interface above those already open. One holding a button frees the cursor. */
    open(gui: string): void
    /** Takes one interface off the screen, or every one when no name is given. */
    close(gui?: string): void
    isOpen(gui: string): boolean
    /** What an element shows: a text's words, a bar's or a slider's value, a box, a field. */
    set(element: string, value: UiValue, gui?: string): void
    /** What an element holds now: what was set, typed, dragged or ticked, else its own value. */
    get(element: string, gui?: string): UiValue | null
    setVisible(element: string, visible: boolean, gui?: string): void
    /** A disabled element (and what it holds) answers no gesture. */
    setEnabled(element: string, enabled: boolean, gui?: string): void
  }

  export type Ui = GameGui & {
    /** Shows or updates a line of text on screen, by id. */
    text(id: string, text: string, anchor?: Anchor): void
    /** A big message in the middle of the screen, for `seconds` (2 by default). */
    message(text: string, seconds?: number): void
    /** Removes one text, or every text when no id is given. */
    clear(id?: string): void
  }

  export type SpawnOptions = {
    position?: Vec3
    rotation?: Vec3
    scale?: Vec3
    color?: string
    name?: string
    tags?: string[]
    physics?: 'none' | 'static' | 'dynamic' | 'kinematic'
    /** Kilograms of a physics body; 1 by default, so an `impulse` of a few N·s throws it. */
    mass?: number
    /** Shape size, as in the Details panel: `{ radius: 0.3 }`. */
    size?: Record<string, number>
  }

  /**
   * A Level Sequence (`Sequences/*.seq.json`, made in the Sequence editor) as a script plays it: play,
   * pause, stop, seek. While one of its camera cuts is on air, the game is seen through that
   * camera; between cuts, once stopped and once finished, through the game's own again. At its end
   * the actors keep their last pose. Its events go on the bus: `game.on('OpenDoor', …)`; one the
   * Sequence editor says opens a scene or plays a sequence « then » does it too, no script needed.
   * While the project switches the animation module off, no sequence plays: every handle is still,
   * the same one for a name — `playing` false, `time` and `duration` 0, `loop` kept as set and
   * changing nothing, `pause` and `seek` doing nothing —, nothing thrown, and nothing waits on it
   * for ever: `play`, `skip` and a `game.playSequence` end it at the next frame, its `onFinished`
   * listeners called then, what its `atEnd` asks done after (a scene opened, a sequence played,
   * which ends so too), unless `stop` is called first; the game mode's start sequence, and a
   * « Sequence Player » where it would play (with the scene, its trigger, its event), end so too.
   */
  export type SequenceHandle = {
    /** The file name: `'Intro'` for `Sequences/Intro.seq.json`. */
    readonly name: string
    readonly playing: boolean
    /** Seconds from the start of its playback range, as `seek` takes them. */
    readonly time: number
    /** Seconds from the start of its playback range to its end. */
    readonly duration: number
    /**
     * Starts over at the end instead of stopping. At first its Sequence Player's « Loop », off
     * for a sequence no Sequence Player plays.
     */
    loop: boolean
    /** Plays from where it stands; from the start once it has finished. */
    play(): void
    /** Holds the pose and the camera where they are. */
    pause(): void
    /** Back to the start, not playing, the game's camera given back. */
    stop(): void
    /**
     * Jumps to a time in seconds from the start of its playback range and shows that frame,
     * playing or not.
     */
    seek(seconds: number): void
    /**
     * Skips it, as its skip key does: its head runs to its end, telling the events it passes and
     * doing what they do then, and it ends as if it had finished — a loop too, a paused play as
     * well —, what it does at its end included. Nothing while it does not play.
     */
    skip(): void
    /** Called each time it reaches its end without looping; the result stops listening. */
    onFinished(listener: () => void): () => void
  }

  /**
   * How `game.playSequence` plays a sequence: a « Sequence Player » actor's settings, each left
   * out at that actor's default.
   */
  export type PlaySequenceOptions = {
    /** Starts over at its end instead of finishing; only a skip then ends it. Off by default. */
    loop?: boolean
    /**
     * How fast its head runs, above 0 and up to 16: 2 plays twice as fast, the sounds too; 1 by
     * default.
     */
    playRate?: number
    /**
     * Holds its last frame at its end, its camera cut kept on air, until `stop()`; off by
     * default.
     */
    pauseAtEnd?: boolean
    /**
     * While it plays, the player's controls do nothing — walk, jump, look, drive —; scripts still
     * read the keys. Off by default.
     */
    lockControls?: boolean
    /** While it plays, the player's avatar is hidden; off by default. */
    hidePlayer?: boolean
    /**
     * While it plays, the HUD's texts and messages are hidden, the interfaces kept; off by
     * default.
     */
    hideHud?: boolean
    /**
     * Plays on through a change of scene (`game.loadScene`, `game.restart`) instead of stopping
     * with the scene: once the next scene starts it plays on from where its head stood, the actors
     * it carries and its cuts to them going on, its Player binding on that scene's avatar, its
     * bindings to the scene it was begun in playing nothing elsewhere — back in that scene, its
     * actors as before. A Sequence Player of the next scene starting with it the same sequence goes
     * on from that head, one play with its own settings. What it holds is held there too, given
     * back at its end; `game.sequence` reaches it there. A new game (`game.newGame`) begins with
     * nothing playing on. Off by default.
     */
    carryOver?: boolean
    /**
     * A key that skips it while it plays, by `KeyboardEvent.code` (`'Space'`, `'Enter'`), as
     * `skip()` does; the press of the frame it began on skips nothing. None by default.
     */
    skipKey?: string
    /**
     * Once it has finished or was skipped, not stopped: nothing (the default), `'openScene'`
     * takes the player to `endScene`, `'playSequence'` plays `endSequence` as `game.sequence`
     * finds it.
     */
    atEnd?: 'nothing' | 'openScene' | 'playSequence'
    /**
     * `atEnd: 'openScene'`: the scene, by its name or project path, and the label of the Player
     * Start the player arrives at.
     */
    endScene?: { scene: string; start?: string }
    /**
     * `atEnd: 'playSequence'`: the sequence played next — its file name, its project path, or a
     * Sequence Player's name.
     */
    endSequence?: string
  }

  /** A user parameter's value: a number, a vector `[x, y, z]` or a colour `'#rrggbb'`. */
  export type EffectValue = number | Vec3 | string

  /**
   * A particle effect as a script drives it: an « Effet de particules » actor of the scene
   * (`game.effect`), or one `game.spawnEffect` made.
   */
  export type EffectHandle = {
    readonly name: string
    /** Its particle system's project path: `Effects/Fire.particles.json`. */
    readonly system: string
    /** Spawning now. */
    readonly active: boolean
    /** Nothing spawns any more and every particle has died. */
    readonly finished: boolean
    /** Starts spawning; with `reset`, the particles alive go first and every loop starts over. */
    activate(reset?: boolean): void
    /** Stops spawning; the particles alive finish their lives. */
    deactivate(): void
    /** Sets a user parameter of its system (`User.Rate`, `User.Color`…), live. */
    setParameter(name: string, value: EffectValue): void
    getParameter(name: string): EffectValue | null
    /** Spawns `count` particles now, in every emitter or in the one named. */
    burst(count: number, emitter?: string): void
    getPosition(): Vec3
    setPosition(x: number, y: number, z: number): void
    /** Takes it out of the game: it stops at once (the scene file is untouched). */
    destroy(): void
  }

  export type SpawnEffectOptions = {
    position?: Vec3
    /** Degrees: aims the emitters' cones. */
    rotation?: Vec3
    /** User parameter values over the system's own. */
    parameters?: Record<string, EffectValue>
    /** Starts spawning at once; true by default. */
    autoActivate?: boolean
    /** Removed once nothing spawns and every particle died; true by default. */
    autoDestroy?: boolean
  }

  /** A sound class: Music, SFX or Voice, children of Master (Project Settings › Audio). */
  export type SoundGroup = 'music' | 'sfx' | 'voice'

  /** How a fade travels: in a straight line, logarithmically, along an S curve or a sine. */
  export type FadeCurve = 'linear' | 'logarithmic' | 'sCurve' | 'sin'

  /**
   * How a sound fades with distance, in metres and degrees. Each absent field takes its default.
   */
  export type SoundAttenuation = {
    /** Fades with distance; true. */
    attenuate?: boolean
    /** Heard from where it stands, left or right, ahead or behind; true. */
    spatialize?: boolean
    /** `sphere` (default), `capsule` (upright), `box` or `cone` (toward its -Z). */
    shape?: 'sphere' | 'capsule' | 'box' | 'cone'
    /** Metres at full volume: the sphere, the capsule's radius, the cone's length; 4. */
    radius?: number
    /** Capsule: metres from its centre to each end; 4. */
    halfHeight?: number
    /** Box: half sizes in metres; [4, 4, 4]. */
    extent?: Vec3
    /** Cone: degrees off its axis at full volume; 30. */
    coneAngle?: number
    /** Cone: degrees past `coneAngle` it fades over; 30. */
    coneFalloffAngle?: number
    /** Cone: metres behind the sound its apex sits; 0. */
    coneOffset?: number
    /** Metres past the shape over which it falls to silence; 36. */
    falloffDistance?: number
    /** The curve of the fall: `linear` (default), `logarithmic`, `inverse`, `logReverse`, `naturalSound`. */
    curve?: 'linear' | 'logarithmic' | 'inverse' | 'logReverse' | 'naturalSound'
    /** `naturalSound`: decibels at the end of the falloff, -60 to 0; -60. */
    dbAtMax?: number
    /** `naturalSound` past the falloff: `continues` (default), `silent` or `hold`. */
    falloffMode?: 'continues' | 'silent' | 'hold'
    /** Air absorption: a low-pass filter closing with distance; false. */
    airAbsorption?: boolean
    lpfDistanceMin?: number
    lpfDistanceMax?: number
    lpfFrequencyAtMin?: number
    lpfFrequencyAtMax?: number
    /** Muffled and lowered while something drawn stands between it and the listener; false. */
    occlusion?: boolean
    occlusionLowPass?: number
    occlusionVolume?: number
    occlusionInterpolation?: number
    /** Heard through the Audio Volume the listener stands in; true. */
    reverbSend?: boolean
  }

  /**
   * A sound as a script drives it: a « Son ambiant » actor of the scene (`game.sound`), or one
   * `game.playSound` started. The listener is `world.listener.node`, the game's camera when it is
   * unset or detached.
   */
  export type SoundHandle = {
    readonly name: string
    /** Its file: `Audio/Wind.ogg`. */
    readonly sound: string
    /** Its sound class; null for Master alone. */
    readonly group: SoundGroup | null
    /** Playing, or loading to play. */
    readonly playing: boolean
    /** Volume Multiplier, 0 or more, live; 1 as the file is. */
    volume: number
    /** Pitch Multiplier, 0.125 to 4, live: 2 plays an octave up and twice as fast. */
    pitch: number
    /** Plays from `startTime` seconds in (its own start time by default); one playing starts over. */
    play(startTime?: number): void
    stop(): void
    /** Starts silent and rises to `level` (1) over `seconds`, from `startTime` (0). */
    fadeIn(seconds: number, level?: number, startTime?: number, curve?: FadeCurve): void
    /** Falls to `level` (0) over `seconds`, then stops. */
    fadeOut(seconds: number, level?: number, curve?: FadeCurve): void
    /** Brings its volume to `level` over `seconds`, playing on. */
    adjustVolume(seconds: number, level: number, curve?: FadeCurve): void
    /** Where it is heard from; null for a 2D sound. */
    getPosition(): Vec3 | null
    /** Moves an Ambient Sound's actor, or the point a sound was played at. */
    setPosition(x: number, y: number, z: number): void
    /** Called each time it ends or is stopped; the result stops listening. */
    onFinished(listener: () => void): () => void
  }

  export type PlaySoundOptions = {
    /** Where it is heard from, a point in the world. */
    position?: Vec3
    /** The actor it follows, a handle or a name. */
    attachTo?: ActorHandle | string
    /** Volume Multiplier; 1. */
    volume?: number
    /** Pitch Multiplier, 0.125 to 4; 1. */
    pitch?: number
    /** Seconds into the sound it starts from; 0. */
    startTime?: number
    /** Starts over at its end; false. */
    loop?: boolean
    /** Its sound class; absent, Master alone. */
    group?: SoundGroup
    /** Seconds it fades in over; 0. */
    fadeIn?: number
    /** How it fades with distance, when it has a place. */
    attenuation?: SoundAttenuation
    /** An interface sound (a button's click): it plays at real time, whatever `game.timeDilation`
     *  makes of the world's; false. It is held with the rest while the game is paused. */
    ui?: boolean
  }

  /**
   * The ground at a point of a terrain, as a hit reads its physical material: the paint layer most
   * painted there, as Landscape mode's Layer Info names it.
   */
  export type GroundSurface = {
    /** The terrain's name. */
    readonly terrain: string
    /** Its height there, in metres. */
    readonly height: number
    /** The paint layer most painted there, past its Layer Info's minimum weight; null for none. */
    readonly layer: 'r' | 'g' | 'b' | 'a' | null
    /** That layer's share of the ground there, 0 to 1. */
    readonly weight: number
    /** That layer's physical material, as its Layer Info names it (`'Gravel'`); null for none. */
    readonly physicalMaterial: string | null
  }

  /**
   * The sound classes, live: volume overrides over Project Settings › Audio.
   * An override lasts until it is cleared or the game ends. While the project switches the audio
   * module off nothing is heard, yet `getVolume` answers the project's volume under the overrides,
   * and an override set or cleared then holds once the audio is back.
   */
  export type GameAudio = {
    /** The volume a class plays at now, 0 to 1: `master`, `music`, `sfx` or `voice`. */
    getVolume(group: SoundGroup | 'master'): number
    /** Brings a class's volume to `volume` over `seconds` (1), over the project's until cleared. */
    setVolume(group: SoundGroup | 'master', volume: number, seconds?: number): void
    /** Every class back to the project's volume over `seconds` (1). */
    clearVolumes(seconds?: number): void
    /** Stops every sound of the game; the Ambient Sounds' actors stay, silent. */
    stopAll(): void
  }

  /** What a cell of a data table holds. An asset column's is a project path, or null for none. */
  export type DataValue = string | number | boolean | null

  /** A row of a data table: its key under `Name`, then a field per column. Read-only. */
  export type DataRow = { readonly Name: string; readonly [column: string]: DataValue }

  /** A data table of the game (`.table.json`). Read-only. */
  export type DataTableHandle = {
    /** Every row, in the table's order. */
    rows(): readonly DataRow[]
    /** The row of that name, or undefined. */
    row(key: string): DataRow | undefined
    /** Every row's name, in the table's order. */
    keys(): readonly string[]
  }

  /**
   * The game's data, read before its scripts start, and read-only. A file is named by its file name
   * (`'Items'` for `Data/Items.table.json`) or its project path.
   */
  export type GameData = {
    /** A data table, or undefined when the game has none of that name. */
    table(name: string): DataTableHandle | undefined
    /** A plain JSON file of the Data folder, parsed, or undefined when there is none of that name. */
    json(name: string): unknown
  }

  /**
   * Values kept from one scene to the next, and from one visit to the next: a score, an inventory,
   * a door already opened. Kept in the browser (`localStorage`), the editor's Play apart from the
   * exported game; the editor forgets its own on demand (the `play.clearSave` action).
   */
  export type SavedData = {
    /** A copy of the value saved under `key`, or undefined when none is. */
    get(key: string): unknown
    /** Saves a JSON value — a number, a text, a boolean, a list or an object of those — at once. */
    set(key: string, value: unknown): void
    delete(key: string): void
    keys(): string[]
    /** Forgets every value, and the scene the next visit would resume on. */
    clear(): void
  }

  export type LoadSceneOptions = {
    /** The label of the scene's Player Start to arrive at; absent, the start the scene names. */
    start?: string
  }

  export type Game = {
    /** Seconds since the game started. */
    readonly time: number
    readonly input: Input
    readonly ui: Ui
    readonly player: PlayerHandle
    /** Exposure, vignette, sharpening, bloom and depth of field, live. */
    readonly post: Post
    /**
     * State shared by every script of the scene: a score, a key found… It starts empty in each
     * scene; what must outlast the scene goes in `saved`.
     */
    readonly state: Record<string, unknown>
    /** Values kept between scenes and visits (`SavedData`). */
    readonly saved: SavedData
    /** The game's data tables and JSON files, read-only. */
    readonly data: GameData
    find(name: string): ActorHandle | null
    findAll(tag: string): ActorHandle[]
    /** Creates a shape actor in the game. Asked once its scene ended (a late timer or promise),
     *  nothing is built: the handle given back is already destroyed (`alive` false). */
    spawn(
      shape: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'capsule',
      options?: SpawnOptions,
    ): ActorHandle
    /** Writes to the editor's Output Log (and the browser console in an exported game). */
    log(...values: unknown[]): void
    emit(event: string, data?: unknown): void
    on(event: string, listener: (data: unknown) => void): () => void
    /** Starts the scene again from its file, running even if it was paused. */
    restart(): void
    /**
     * Takes the player to another scene — its name (`'Maison'` for `Scenes/Maison.scene.json`) or
     * its project path — between two frames: this scene's scripts stop, the other's start, and
     * the player arrives at `options.start`. A name the game does not know, or that two scenes
     * share, is said in the log and nothing changes. An exported game remembers the scene, and a
     * new visit resumes there.
     */
    loadScene(scene: string, options?: LoadSceneOptions): void
    /**
     * Forgets every saved value and starts the game again on its start scene, as Play begins it:
     * no sequence plays on into it (`carryOver`), and the game mode's start sequence plays.
     */
    newGame(): void
    /** Whether the game is paused (`pause`). */
    readonly paused: boolean
    /**
     * Pauses the game: `game.time`, `onUpdate`, `game.after`, the player, the physics, the
     * animations, the sequences, the particle effects and every sound stand still until `resume`.
     * The interfaces go on, and their gestures still reach the scripts (`onUiAction`,
     * `game.on('UiAction' | 'UiOpened' | 'UiClosed')`): a pause menu's button resumes the game.
     */
    pause(): void
    resume(): void
    /**
     * How fast the game's time runs against the real one: 0.25 is a slow motion, 2 twice as fast,
     * from 0.0001 to 20; 1 again after a change of scene. A script gets the dilated `dt` of one
     * frame, and a moving emitter's bursts of one frame share its place (see « Le ralenti » in
     * scripts.md for what follows it).
     */
    timeDilation: number
    /** Runs `callback` once, `seconds` from now. */
    after(seconds: number, callback: () => void): void
    /**
     * A sequence of the game by its file name (`'Intro'`) or project path: the play of the first
     * « Sequence Player » actor of the scene that plays it, with that actor's settings (one
     * starting with the scene is already playing), else the play the game runs of it — the game
     * mode's start sequence, one carried on from the scene before (`carryOver`) —, else the
     * sequence on its own — once, at the clock's pace. A name no sequence has may be a Sequence
     * Player's own name, of this scene, else of the one a carried play came from. Null when none
     * answers. The same handle each time, but for a play a `playSequence` call replaced. While the
     * project switches the animation module off, a still handle (`SequenceHandle`) for any name,
     * the same each time, never null.
     */
    sequence(name: string): SequenceHandle | null
    /**
     * Plays a sequence of the game from its start, as a « Sequence Player » with these settings
     * would, found as `game.sequence` finds it — by its file name (`'Intro'`) or project path,
     * else a Sequence Player's own name —, the scene's actors standing in for its bindings as the
     * Sequence Player found says. While it plays it holds what its options ask — the controls, the
     * avatar, the HUD —, given back at its end, a stop, a skip, a change of scene (unless it carries
     * over, `carryOver`) and the end of the game. A second call for the same sequence stops the
     * play the last one began, whose handle then does nothing, and begins its own. Null, said in
     * the log, when no sequence answers or an option is not one of these. While the project
     * switches the animation module off, nothing plays and nothing is said: the name's still
     * handle, which ends at the next frame, what `atEnd` asks done then (`SequenceHandle`).
     */
    playSequence(name: string, options?: PlaySequenceOptions): SequenceHandle | null
    /** The scene's particle effect actor of that name, or null. The same handle each time. */
    effect(name: string): EffectHandle | null
    /**
     * Plays a particle system at a place: its project path (`'Effects/Sparks.particles.json'`) or
     * its name in `Effects/` (`'Sparks'`).
     */
    spawnEffect(system: string, options?: SpawnEffectOptions): EffectHandle
    /** The sound classes' volumes, live. */
    readonly audio: GameAudio
    /** The scene's « Son ambiant » actor of that name, or null. The same handle each time. */
    sound(name: string): SoundHandle | null
    /**
     * Plays a sound — its project path (`'Audio/Boom.wav'`) or its file name in `Audio/`
     * (`'Boom.wav'`): at `position`, on `attachTo`, or 2D (heard the same everywhere) with neither.
     * While the project switches the audio module off, nothing is heard: the sound ends as it
     * starts, and nothing is thrown. A sound playing as the audio is switched off stops then, its
     * `onFinished` called, as one asked while it is off; an Ambient Sound plays again once back.
     */
    playSound(sound: string, options?: PlaySoundOptions): SoundHandle
    /**
     * The ground under world x, z — its terrain, height, paint layer and physical material, for a
     * footstep's sound or a tyre's grip; null off every terrain.
     */
    surfaceAt(x: number, z: number): GroundSurface | null
    /** The streaming of the world's cells: completeness, cell events, grid ranges. */
    readonly streaming: GameStreaming
    /** The Trillion3D world and engine module, for anything the API does not cover. */
    readonly world: unknown
    readonly engine: unknown
  }

  export type ScriptDefinition<P extends Record<string, PropValue> = Record<string, PropValue>> = {
    /** Defaults of the values the Details panel lets a designer set per actor. */
    props?: P
    onStart?(self: ActorHandle & { readonly props: P }, game: Game): void
    onUpdate?(self: ActorHandle & { readonly props: P }, game: Game, dt: number): void
    /** The player entered this actor's trigger box (trigger actors only). */
    onTriggerEnter?(
      self: ActorHandle & { readonly props: P },
      game: Game,
      other: PlayerHandle,
    ): void
    onTriggerLeave?(
      self: ActorHandle & { readonly props: P },
      game: Game,
      other: PlayerHandle,
    ): void
    /** A physics body touched this one (`physics` other than none). */
    onCollision?(
      self: ActorHandle & { readonly props: P },
      game: Game,
      other: ActorHandle | null,
    ): void
    onDestroy?(self: ActorHandle & { readonly props: P }, game: Game): void
    /**
     * An interface element was acted on (every script hears it; also `game.on('UiAction')`).
     * `event.action` is the word the element's Interaction › Action holds.
     */
    onUiAction?(self: ActorHandle & { readonly props: P }, game: Game, event: UiActionEvent): void
  }

  export function defineScript<P extends Record<string, PropValue>>(
    definition: ScriptDefinition<P>,
  ): ScriptDefinition<P>
}
