# Roadmap — Hassassin PCB

Nine phases (including 3.5), and every one of them now has a first version you can try. Each phase
ends with something usable in the browser. The order follows the dependencies: the **rule engine**
and the **command layer** come first, because the renderer, DRC, collaboration and AI all build on them.

| Phase | Name | What you can try |
|---|---|---|
| **0** ✅ | Foundation & viewer | Open a `.kicad_pcb` in the browser; WebGL2 pan/zoom; layers on/off; object tree; *Computed vs Specified* inspector backed by the rule engine |
| **1** ✅ | Basic PCB editor | Select/move/rotate parts, manual routing, vias, ratsnest, undo/redo, save/open our own format |
| **2** ✅ | Electrically correct | Incremental DRC (clearance, unrouted, overlap), copper pours, Review panel, Gerber/drill/BOM/pick-and-place export |
| **3** ✅ | Schematic + project flow | Schematic editor, netlist, ERC, schematic → PCB sync (one source of truth), requirements document, stages with gates |
| **3.5** ✅ | Agent access | `hassassin` CLI + MCP server (stdio) over `.hpcb`/KiCad files: query, inspect, change rules, add parts, wire, update PCB, DRC/ERC, refill pours, export fab — for Claude Code, Codex or any MCP client |
| **4** ✅ | Collaboration | Real-time multi-user editing, collaborator cursors, pinned comments, version history & restore, fork/clone, Edit/Comment/View access; **live MCP** (agents edit a project that is open) |
| **5** ✅ | Library & parts | Parts as reusable documents, generic parametric parts, KiCad library import, price & stock |
| **6** ✅ | AI agent | Chat and agent mode with a task list, AI guidance per project stage, the same tool definitions as the CLI/MCP (phase 3.5), DRC/ERC fixing, AI-assisted placement and routing |
| **7** ✅ (first version) | Advanced | Autorouter, 3D view, stackup & impedance, differential pairs / length tuning, flex / rigid-flex |

## The project-flow layer (across phases)

The engine is built from the bottom up (phases 0–2), but people work from the top down:
requirements → schematic → components → layout → review → fabrication. This layer joins the two.
Its interface is our own design (not modelled on another product's onboarding cards).

| Stage | Contents | Gate before moving on | Phase |
|---|---|---|---|
| 1. Requirements | Specification: purpose, supply, current, interfaces, size, environment, production quantity | Required fields filled in | 3 (document), 6 (AI asks and fills in) |
| 2. Schematic | Circuit blocks, netlist | ERC clean | 3 |
| 3. Components | Parts with MPN, footprint, stock/price | Every part has a footprint and an MPN | 5 |
| 4. Layout | Placement, routing, pours | DRC clean, ratsnest 0 | 1–2 |
| 5. Review | Collaborator comments + AI review (EMC, DFM) | No open comment marked as blocking | 4, 6 |
| 6. Fabrication | Gerber, drill, BOM, pick-and-place | Every gate above is green (or *overridden* with a reason) | 2 |

Principles:
- **The specification is data**, not just text: values such as the current on a net can become
  rules (for example a minimum trace width) and context for the AI.
- **Traceability**: parts and rules can record which requirement they satisfy.
- **Gates do not lock you in**: you can move on with a recorded reason.
- The AI (phase 6) works stage by stage with a visible task list, through the same command layer.

## Phase 0 — plan

**Goal:** the data and display foundation, no editing yet.

1. **Monorepo** — pnpm workspace, strict TypeScript, Vite, Vitest.
2. **`@hassassin/core`**
   - Document tree: typed nodes with UIDs (`root`, `layout`, `element`, `footprint`,
     `pad`, `trace`, `via`, `fill`, `zone`, `net`, `text`, `line`, …), properties, children.
   - Units: parsing and conversion of lengths (`mm`, `mil`, `in`, `um`) and angles (`deg`, `rad`).
   - Selectors: parser and matcher (type, `#designator`, `[prop]`, `[prop=v]`, `*`,
     descendant, child `>`, `:not()`), specificity.
   - Rule resolver: system defaults per type → rulesets (specificity, order) →
     rules on the object → `!important`; inheritance for rules marked inheritable;
     returns **the effective value and where it came from**.
3. **`@hassassin/kicad-import`** — S-expression parser and conversion of `.kicad_pcb`
   (outline, footprints, pads, traces, vias, zones, nets, text) into the document tree.
   The format is read from KiCad's public file-format documentation, not from KiCad's code.
4. **`apps/web`** — our own WebGL2 renderer (thick lines, circles, polygons, per layer with
   colours), pan/zoom, layer panel, object tree, inspector.

**Done when:** a real KiCad board opens and looks right, and selecting an object shows its
computed and specified values together with the rule they come from.

## Phase 1 — what was built

- **Command layer** (`core/commands.ts`): every change is a list of small invertible operations
  (`setRule`, `setProp`, `setName`, `add`, `remove`, `setRulesets`); `History` with undo/redo,
  merging of drag steps, and rollback when one operation fails. Collaboration (phase 4) and the AI
  agent (phase 6) use the same path.
- **Component frames**: footprint pads, graphics and text are stored relative to the component,
  so moving or rotating a component carries its contents.
- **Connectivity & ratsnest** (`core/connectivity.ts`): copper islands per net (pads, traces, vias,
  pours), then a minimum spanning tree between islands. A fully routed board gives 0.
- **Editor**: select, move (grid snap, Alt = free), rotate (R / Shift+R), delete, undo/redo.
- **Routing**: X, click a pad/via/trace to start, 45° preview (`/` changes the corner style,
  Shift = any angle), click to place a segment, V = via and change layer, L = change layer,
  Esc / right click = stop. New traces and vias carry **no** size of their own: they inherit it from
  their net (including the power/ground net-class defaults), so rulesets keep applying.
- **`.hpcb` format** (versioned JSON) for save/open, plus local autosave and a restore button.
- **Cascade changes**: parent default values are inherited too, and specificity applies between
  default rulesets (for example `net[netClass=ground]` beats `net`).

Not included (moved to phase 2): DRC / collision prevention while routing, push-and-shove,
rubber-band traces while moving parts, flipping parts to the bottom side.

## Phase 2 — what was built

- **Shared copper shapes** (`core/copper.ts`): pads, traces, vias and pours per layer as segments
  with a radius plus areas; the board outline is chained from Edge.Cuts. Used by DRC, pours and Gerber.
- **DRC** (`core/drc.ts`): shorts, clearance (keepOut per object type), distance to the board edge,
  copper outside the board, part bodies outside the board (warning), minimum trace width, minimum hole,
  unrouted connections. Every limit is read from rules (so rulesets control it). Spatial grid for
  candidates. Solar board (KiCad-clean): 0 violations, about 0.15–0.35 s.
- **Pours** (`core/pour.ts`): filled from the zone or board outline, other nets' copper cut out with
  clearance, thermal relief (spokes / solid / none from a rule), narrow necks and unconnected islands
  removed. A net can request a pour with the `pourLayers` rule → a pour node is created automatically.
  Polygon engine: Clipper 6 (WASM, `js-angusj-clipper`, MIT). Refilling the solar board's pours takes
  about 0.1–0.3 s and gives DRC 0 and ratsnest 0.
- **Fabrication** (`packages/fab`): Gerber RS-274X with X2 attributes (copper, mask, paste, silk,
  outline), Excellon PTH/NPTH (G85 slots), BOM CSV, pick-and-place CSV, a README, wrapped in a ZIP.
  Drill output compared with `kicad-cli`: 54/54 PTH and 4/4 NPTH holes match (one differs by 1 µm of rounding).
- **UI**: Review tab (grouped by kind, click = zoom and select), markers on the canvas, Pour button (B),
  Export fab.

Notes and known limitations:
- **Panel** (2026-12-27): the board several times in one piece, set in the Board panel (*Panel for fabrication*, with a
  drawing) or with `set_panel`, kept with the project (`meta.panel`); *Export fab* then writes the whole panel. V-cut for
  rectangles with square corners (own Gerber, file function Vcut), or slots and tabs with mouse bites for any shape: the
  tabs look for straight edge without copper, holes or parts, and a panel that would fall apart is refused with the side
  that has no room. Slots end round, as the cutter leaves
  them. Slot ends, tabs per side, tab width and mouse bites can be set by hand; left alone, the panel takes what fits.
  Rails with three fiducials and four tooling holes. The placement file comes for one board and for
  every board of the panel. Notes: copper or capacitors close to a V-cut, parts over the edge. Files read back and drawn
  with a separate small Gerber reader; not sent to a maker yet. Not built: boards turned or different boards in one panel, cross-hatched
  copper on the rails, the panel in 3D.
- Gerbers have not yet been checked in a third-party Gerber viewer; only structure validation and drill vs KiCad.
- Silkscreen text is not in the Gerbers yet (needs a vector font).
- Pours of different nets on the same layer do not yet yield to each other (no pour priority).
- DRC runs on the main thread (about 1 s after refilling the solar board's pours); to move to a Web Worker later.
- Not yet: collision prevention while routing, push-and-shove, rubber-banding, flipping parts to the bottom side.
- The `clipper2-js` library was tried and dropped: its union created false holes (shorts in the
  pour result) and its offset was very slow.

## Phase 3 — what was built

- **Schematic model** in the same document tree as the PCB: `schematic`, `sheet`, `block`
  (sub-sheet symbol), `sheetPin`, `symbol`, `pin`, `wire`, `label` (local / global / hierarchical /
  power / flag), `junction`, `noconnect`. Symbols are placed with position / rotation / mirror as rules.
- **Netlist** (`core/netlist.ts`): geometric connections per sheet + local / hierarchical labels per
  sheet, global and power labels across the design, hierarchical labels ↔ sheet pins. Automatic net
  naming is our own.
- **`.kicad_sch` import** (hierarchical, embedded library symbols, `extends`, power symbols, PWR_FLAG).
  Verified on two real projects: a solar MPPT charger (3 sheets, 154 pins) matches KiCad's `netlist.xml`
  100 % and the pad nets in the PCB; a GPS tracker (130 pins, power symbols + sub-sheets) matches its PCB.
- **ERC** (`core/erc.ts`): unconnected pins, no-connect on a connected pin, two outputs driving each other,
  power inputs without a source, dangling wire ends, dangling labels, duplicate references.
  Solar MPPT: 0 findings, the same as KiCad's ERC report.
- **Schematic → PCB sync** (`core/sync.ts`): pad nets updated, PCB nets *renamed* so traces follow,
  new nets created, empty nets removed, new parts get a footprint next to the board, parts that exist
  only on the PCB are reported (not deleted). A real board's ratsnest is unchanged after syncing.
- **Built-in symbols** (R, C, L, D, LED, connector, generic N-pin IC), power symbols (ground, supply
  rails, PWR_FLAG), and an empty new project.
- **Schematic editor** (Canvas 2D): switch sheets, select / move / rotate / delete, wires (W, L-shaped
  corners), labels (L, `*` = global), add parts, enter a sub-sheet (double click) / go up (U), ERC markers,
  cross-probing to PCB components, Tab to switch Schematic ↔ Layout, **Update PCB** button.
- **Project flow**: the Project tab holds the requirements document (stored as project metadata,
  undoable) and the 6 stages with automatic gates (requirements, ERC, components, DRC + routing,
  review, fabrication) plus reasoned *overrides*. ERC shows in the Review tab.

Known limitations:
- Multi-unit symbols are imported per unit; the editor cannot switch units yet. Buses are not supported.
- Automatic net names do not always match KiCad's (the connectivity is the same).
- No back-annotation PCB → schematic yet (for example pin / gate swaps).

## Phase 3.5 — what was built

See [03-agents.md](03-agents.md). `packages/tools` (tools with schemas and descriptions for agents; the
stage-gate logic moved here), the `hassassin` CLI (JSON, `--fail-on-error` for CI), and an MCP server over
stdio written without an SDK (initialize, tools/list, tools/call, ping). The core packages run directly in
Node (erasable TypeScript syntax only). Tested end to end: an LED circuit from an empty project to a
fabrication ZIP through the CLI, and an MCP session over stdio (including undo within the session).

## Phase 4 — what was built

- **Sync model**: the server decides the order of transactions (an operation log from the command
  layer). A client applies its own edit immediately and sends it; when someone else's transaction
  arrives it rolls back its unconfirmed edits → applies the remote transaction → re-applies its own.
  The result is identical on every client and the server (tested with simultaneous edits to the same object).
- **`packages/sync`**: protocol, role rules, `SyncClient` (optimistic, rebase, reject, reconnect with
  replay of offline edits, presence, `flush()`).
- **`apps/server`**: HTTP API + WebSocket (`ws`); storage as a snapshot + JSONL log + a checkpoint every
  200 transactions; automatic versions (every 100 transactions / 10 minutes) and named ones; restore (the
  current state is saved first); fork (with history) and clone; links per role (edit / comment / view) +
  public access; it can also serve the built web app (`pnpm start`).
- **Web**: Share button + link dialog, avatars and live status, collaborators' cursors and selection in
  layout and schematic, pinned comments (C) with replies / resolve / blocking, Comments and History tabs,
  roles enforced in the UI; the "Review" gate is computed from open blocking comments.
- **Live MCP/CLI**: `project` can be a share link; the agent appears as an *agent* collaborator.
- Tested: 6 server/live tests (convergence, roles, versions / restore / fork, restart, live CLI and MCP) +
  a two-tab browser test (moving parts, cursors, comments, an MPN set by a CLI agent, restore, view-only).

Known limitations:
- No accounts / login yet: access is by the token in the link (anyone with the link can join).
- Conflicts are resolved "last to reach the server wins" per operation; no character-level merging of text.
- Undo after someone else's edit can be refused when the object has changed since (a message is shown).
- A single server without horizontal scaling; file-based storage.

## Phase 5 — what was built

- **Footprints as data** (`core/footprints.ts`): `FootprintSpec` + our own parametric generators
  (chip 0201–2512, SOD/SMA/SMB/SMC, SOT-23/-5/-6, SOIC, TSSOP, MSOP, QFN with exposed pad, DIP, 1×N/2×N
  headers, 5.08 terminals, M2–M3 holes). Common KiCad names map to a generic equivalent when the library
  is not available.
- **Parts** (`core/parts.ts`): symbol (multi-unit), footprint + alternatives, properties (MPN,
  manufacturer, datasheet, LCSC), supplier offers (stock, MOQ, price breaks, date). Generic parametric
  parts (`generic:resistor?value=4k7&package=chip-0402`). A project keeps a copy of every part and
  footprint it uses (`meta["part:…"]`, `meta["fp:…"]`), so the project file is self-contained and safe
  for simultaneous editing.
- **KiCad library import**: `.kicad_sym` (units, `extends`, power symbols skipped) and `.kicad_mod`.
  The CLI and server read the installed KiCad libraries automatically (about 22,800 symbols and 15,400
  footprints on the development machine) through a cached index (built once in about 0.6 s). The libraries
  are not bundled.
- **Schematic → PCB sync**: new parts get their footprint from the library straight away; a changed
  footprint or a placeholder is rebuilt in place (position / rotation kept, nets follow); part properties
  are copied.
- **BOM & sourcing**: grouped by MPN / value / footprint, priced for N boards (the cheapest offer with
  enough stock), CSV import from a distributor's BOM-tool export, manual entry. The "3 · Components" gate
  uses this.
- **Team library** on the server (`/api/library/*`): search (team + installed KiCad), fetch a part or
  footprint, publish a part from a project (needs an edit link), versioned.
- **New tools** for the CLI / MCP / agent: `search_parts`, `get_part`, `search_footprints`, `place_part`,
  `assign_footprint`, `set_part_info`, `bom`, `import_offers`, `set_offer`, `import_kicad_library`.
- **Web**: *Parts* tab (search, symbol + footprint preview, place, publish to the team), the project's
  parts list with editable footprint / MPN, cost for N boards, CSV and KiCad library import; *Library*
  button (P).

Known limitations:
- Price and stock are **not fetched live** from distributors: their APIs need account keys. Data comes
  in by CSV or by hand and is dated. Distributor API connectors will follow once keys are available.
- Generic land-pattern dimensions are our own nominal values; for production, choose footprints from
  the manufacturer's datasheet or library.
- No 3D models yet, and no pin ↔ pad mapping other than equal numbers.

## Phase 6 — what was built

- **Agent loop** (`tools/agent.ts`): Claude (`claude-opus-5-5`, adaptive thinking, streaming, automatic
  prompt caching, server-side *fallback* when the model declines) using **the same tool definitions**
  as the CLI / MCP. The conversation history is append-only, all tool results of one turn are sent in one
  message, tool errors go back as `is_error` so the model can correct itself, and there is a step limit
  per request.
- **Subscription backends** (`apps/server/src/cliAgents.ts`): the agent can also run on the Claude Code
  CLI (Claude subscription) or the Codex CLI (ChatGPT subscription), with the Hassassin MCP server bound
  to the open project, built-in CLI tools off (Claude) or a read-only sandbox (Codex). Sign-in is started
  from the Agent tab. Only for a server on the user's own machine.
- **Visible task list** (`update_tasks` tool) and **stage guidance**: every message carries the latest
  project status (stage gates, ERC/DRC results, requirements); the system prompt describes how to work
  in each stage, sets the schematic style (wires between parts, power symbols for every rail, labels only
  between blocks), and forbids inventing MPNs, prices or stock.
- **Agent / Ask modes**: Ask only gets read tools; view / comment links are always Ask.
- **Server** (`/api/agent/:id`, SSE): the agent joins the shared project as an "AI agent (for …)"
  collaborator, so its edits are live, undoable and in the history. API keys stay on the server. Stop
  button. Every agent conversation is mirrored to everyone who has the project open, with the transcript
  available to people who join later.
- **Web**: *Agent* tab laid out like a chat app: Markdown replies, tool steps folded into one expandable
  row per run with inputs and results, a task card with progress, a composer that grows as you type,
  token usage, a suggested prompt for the next stage. Side panels can be resized by dragging their edge.
- **CLI**: `hassassin agent <project | link> "request" [--mode ask]`.
- Tested with a scripted model (loop, tool errors, Ask mode, server + SSE + edits reaching the shared
  project), with fake Claude Code / Codex event streams, and live with Claude Code and Codex
  subscriptions. The Claude API backend has not been exercised against the real API yet.

Known limitations:
- The API backend needs Anthropic credentials on the server machine (`ANTHROPIC_API_KEY` in `.env`); API use is billed.
- Chat history is kept in the server's memory (lost on restart); no compaction for very long chats yet.

## Phase 7 — what was built (first version)

- **Autorouter** (`core/autoroute.ts`): A* on a grid per copper layer (8 directions → 45° traces),
  through vias, each net's clearance kept (a "copper core" grid + a "clearance zone" grid), traces neck
  down automatically on fine-pitch pads narrower than the trace, vias never on or touching a pad, other
  nets' pours ignored (refilled afterwards). Connections it cannot finish are reported, never forced.
  One undo step. Tested on the real solar board (0.4 mm QFN): rip up every signal net, then autoroute →
  41/60 connections, **0 DRC errors** after refilling pours, about 14 seconds.
- **Autoplacer** (`core/autoplace.ts`): parts outside the board are moved in, connected parts are kept
  close, courtyards do not overlap, distance to the board edge is kept.
- **Board outline tools**: `set_board_outline` (rectangle with optional rounded corners, or any polygon)
  and `get_board_outline` (size, area and simplified points).
- **Stackup & impedance** (`core/stackup.ts`): default 1/2/4/6+ layer stackups or custom ones (thickness,
  material, Er), a flex preset (polyimide + coverlay). Microstrip impedance (Hammerstad–Jensen), symmetric
  and offset stripline (IPC-2141), edge-coupled differential pairs, width for a target impedance.
- **Lengths & differential pairs** (`core/lengths.ts`): routed length per net, differential pairs by name
  (`_P/_N`, `+/-`, `DP/DM`) with skew, length-match groups (net property `lengthGroup`), automatic
  serpentines to match lengths (undone automatically if they cause DRC errors).
- **3D view** (three.js, loaded when opened): the board extruded to the stackup thickness with its
  holes; copper and pours under the solder mask, bare pads, plated holes and the silkscreen on both sides; soft shadows
  and reflections; solder joints shaped from the leads of the parts (fillets on pads, cones round pins; a picture, it
  says nothing about the quality of a joint); a cube in the corner that shows the direction
  of view (drag it to turn the board, click a face to look from there); the solder mask in seven
  colours, kept with the project (`set_stackup mask_color`; Gerber files hold no colour); *With parts / Without parts* and *Save picture* (PNG); component bodies from their 3D models (docs/09, K13) or as boxes from their courtyards. **3D** button / key `3`.
- **Routing seen live**: while an agent routes a shared project (in the app, over MCP or the CLI), everyone who has it open
  sees the routes held so far, faint, and how far it is; the board changes once, at the end, after the DRC check.
- **Top view / Bottom view** in the layout; the bottom is mirrored, as the board turned over in the hand (`F`).
- **New tools**: `auto_place`, `autoroute`, `get_board_outline`, `set_board_outline`, `delete`, `add_power`,
  `get_stackup`, `set_stackup`, `impedance`, `net_lengths`, `tune_length` (CLI, MCP and agent).
  **Web**: *Board* tab.

Known limitations:
- The autorouter has no rip-up-and-retry and no push-and-shove; on a dense board some connections are
  left to route by hand. No coupled routing of differential pairs yet (routed as two nets).
- Impedance formulas are estimates (±5–10 %); use the fabricator's calculator for production.
- Simple serpentines (90° corners) on the longest straight segment only.
- Flex / rigid-flex is limited to the stackup (polyimide material); no bend zones or per-area stackups yet.

## End-to-end test: an RGB sleep lamp from a requirements prompt

A real project (an ESP8266 RGB lamp with a 20 V → 5 V buck, a 3.3 V LDO, a level-shifted WS2812B
output and three sensor modules; the owner's own KiCad design is the reference) was rebuilt by the
agent through Claude Code from a prompt that describes requirements only — no part numbers, values or
netlist:

- **Schematic**: 52 parts, ERC 0, power symbols and wires as required, flash pins of the ESP module
  correctly marked no-connect. The agent found and fixed one wiring mistake of its own.
- **Layout** inside the original curved board outline (71.5 × 78.8 mm): everything routed, GND poured
  on both sides with a cut-out under the antenna, **DRC 0 errors**.
- The test exposed tool gaps that were then fixed: no way to resize the board, no delete tool, the
  outline could not be read back, part bodies outside the board went unnoticed, and the autorouter could
  put vias in pads.

## Schematic improvements, milestone M1 (v0.0.2)

Done under the work agreement [docs/04-schematic-improvements.md](04-schematic-improvements.md)
(S1–S6), so the schematic editor is comfortable for manual work:

- **Wires follow** moved, rotated (R) and mirrored (X / Y) symbols and stay at right angles; the wire
  chain from a moved pin is re-routed around symbol bodies and other nets. Every result is checked
  against the netlist: an edit that would still change connections is refused (rotate / mirror /
  `move_symbol`) or warned about (drag).
- **Box selection** (left→right: inside, right→left: touching; Shift adds). Panning moved to the middle
  button, Space + drag and two-finger trackpad scroll. A selection moves, rotates, mirrors and deletes as
  one undo step.
- **Copy, paste, duplicate** (Cmd/Ctrl+C / V / D) with new references; the paste follows the mouse.
  `duplicate` tool for agents.
- **Wire editing and junctions:** drag a single segment and its neighbours stretch; wires can end on the
  middle of another wire; junction dots are added and removed automatically by every edit and tool.
- **In-place editing:** double-click a reference or value; a Part form in the inspector (reference,
  value, MPN, manufacturer, datasheet, footprint, DNP). Renaming a reference renames the board
  component too.
- **Annotation:** renumber references in reading order (whole design or one sheet, keep or reset),
  from the toolbar or the `annotate` tool; Update PCB then renames nets and routed copper follows.

| Box selection (left → right) | Duplicate following the mouse | Annotate |
|---|---|---|
| ![Box selection around an LED and its ground symbol](media/m1-box-select.jpg) | ![A duplicated LED with its ground symbol following the mouse before it is dropped](media/m1-duplicate.jpg) | ![The Annotate dialog: scope and numbering options](media/m1-annotate.jpg) |

Known limitations:
- Telling a trackpad scroll from a mouse wheel is a heuristic; Ctrl / pinch always zooms.
- When a symbol's pins have to swap sides (for example after flipping it), the re-routed wires go
  around the part; tidier routing is item S7 of milestone M2.
- Next: milestone M2 (wires that avoid symbols, compact layout, sheet frame, PDF / SVG export,
  sub-sheets, multi-unit switching, symbol editor, footprint generator, pin ↔ pad check, KiCad libraries
  on demand).

## Schematic improvements, milestone M2 (v0.0.3)

Done under the work agreement [docs/04-schematic-improvements.md](04-schematic-improvements.md)
(S7–S12, S16, S19–S21), so schematics come out tidy and can be shared, and parts missing from every
library can be made in the app:

- **Wires that avoid symbols and pins (S7):** `connect_pins` and the wire tool route at right angles
  around symbol bodies and never touch pins, wires or labels of other nets; with no clean path they say so
  and suggest a label. ERC warns about a pin in the middle of a wire and a wire through a part body.
- **Compact, aligned layout (S8):** align / distribute for a selection, `place_relative` (for example
  decoupling capacitors below U1), `compact_blocks` packs blocks into rows, `tidy_wires` moves small parts
  so jogs straighten, texts never overlap, and a configurable schematic grid (pin grid 1.27 / 2.54 /
  5.08 mm, wire grid). On the RGB sleep lamp benchmark the sheet area dropped 49.8 % and short jogs 90 %
  against v0.0.1, with no overlapping texts and a clean ERC.
- **Sheet frame, title block, notes and group boxes (S9)**, and **vector PDF / SVG export (S10):** one
  page per sheet, light, black-and-white or dark, fit to A4 … A0.
- **Hierarchical sub-sheets created in the editor (S11):** sheet pins follow hierarchical labels; ERC
  checks labels against pins.
- **Multi-unit parts (S12):** switch a placed unit, place the missing ones; ERC reports a missing power
  unit.
- **Symbol editor (S16):** paste a datasheet pin table, choose sides and order, split units, live
  preview; stored in the project, publishable to the team library.
- **Footprint generator (S19):** two-row, four-side, grid, castellated module and free pad lists, from the
  land pattern or from lead dimensions; exposed pads with thermal vias, mounting holes, courtyard,
  silkscreen and fab layers. Standard packages match the KiCad library footprints within 0.1 mm.
- **Pin ↔ pad check (S20):** ERC, Review and Update PCB report pins without a pad and pads without a pin;
  mechanical pads can be listed per part.
- **Official KiCad libraries on demand (S21):** without a KiCad install, the symbol and footprint
  libraries can be downloaded into a local cache after the user agrees, or installed from archives
  fetched in a browser (`hassassin kicad-libraries install`). KiCad 10's one-file-per-symbol sources are
  joined at install. Every part shows its source and license.

| Benchmark schematic, A3 frame and title block (PDF / SVG export) | Symbol editor from a pin table | Footprint generator |
|---|---|---|
| ![The RGB sleep lamp schematic made by the agent, compacted, with power symbols, an A3 frame and title block, exported as SVG](media/m2-schematic-frame.jpg) | ![New symbol dialog: a pasted TPS54302 pin table, pin types and sides, and the live preview](media/m2-symbol-editor.jpg) | ![New footprint dialog: a QFN-24 4 × 4 mm with exposed pad and 3 × 3 thermal vias, with dimensions in the preview](media/m2-footprint-generator.jpg) |

Known limitations:
- gitlab.com refuses the automatic library download from Node (`406`); the app then explains how to
  fetch the two archives in a browser and install them. How the download should identify itself is
  still open.
- Two wires crossing a part body were fixed after the last agent re-run (S8); not yet confirmed by a new
  agent run.
- Wires keep their place when a unit is switched (as in KiCad), so they may need re-drawing.
- Next: milestone M3 (KiCad netlist and `.kicad_sch` export, buses, configurable ERC, PCB → schematic
  back-annotation).

## Schematic improvements, milestone M3 (v0.1.0)

Done under the work agreement [docs/04-schematic-improvements.md](04-schematic-improvements.md)
(S13–S15, S17, S18), so schematics travel to and from KiCad and the checks can be tuned per project.
KiCad itself (kicad-cli 10.0.7) was the judge throughout:

- **KiCad netlist export (S13):** File → Export KiCad netlist (.net), `export_netlist`. Generic footprints
  map to KiCad library footprints. Unnamed nets are now named as KiCad names them. On 16 local KiCad
  projects our netlist equals kicad-cli's (components, net names, pins, pin types); the RGB sleep lamp's
  netlist imports into KiCad's PCB editor with 0 warnings and 0 errors (53 footprints, 35 nets).
- **`.kicad_sch` export (S14):** one file per sheet with symbols, wires, labels, power symbols, sheets,
  notes, group boxes, paper and title block, plus a project file and a bundled symbol library. Symbols
  imported from KiCad and unchanged are written back exactly. The 16 projects, imported and exported
  again, give kicad-cli the same netlist and the same ERC as the originals.
- **Buses (S15):** `DATA[0..7]` and `I2C{SDA SCL}` buses with bus entries; members connect as KiCad
  connects them (by label, in order through sheet pins, everywhere through a global bus label), checked
  on eight probe schematics. Bus (B) and Entry (E) tools; ERC `netNotBusMember`.
- **Configurable ERC (S17):** a pin-type matrix per project whose defaults equal KiCad's on all 78 pairs
  of the 12 pin types; per-check error / warning / ignore; power symbols that need a source (KiCad's
  rule) as an option; waivers with a recorded reason, listed apart in Review.
- **Back-annotation (S18):** Update from PCB writes board changes back: references renamed on the board,
  pin swaps within a part's swap groups and gate swaps of identical units; anything else is listed.

| A bus `DATA[0..3]` with entries and member labels | ERC settings: pin-type matrix and checks | Exported schematic as KiCad draws it |
|---|---|---|
| ![An MCU's four data pins on a bus DATA[0..3]; four bus entries with wires to four LEDs labelled DATA0 to DATA3](media/m3-bus.jpg) | ![The ERC settings dialog: the 12 × 12 pin-type matrix, the power-symbol option and the list of checks](media/m3-erc-settings.jpg) | ![The RGB sleep lamp schematic exported from Hassassin and plotted by kicad-cli](media/m3-s14-kicad-render.jpg) |

Known limitations:
- The KiCad Schematic Editor window and KiCad 9 were not checked by hand (kicad-cli 10.0.7, which uses
  the same file reader, was).
- Board swaps are made with the `swap_pads` / `swap_gates` tools or come from KiCad; the layout editor has
  no swap command yet.
- Swap groups are a part property (`swapGroups`); the symbol editor does not show them yet.
- The collaboration sync test can still time out on a busy machine (its wait was raised to 10 s).
- Next: the PCB layout work agreement ([05-pcb-improvements.md](05-pcb-improvements.md)), milestone PM2
  first.

## PCB layout improvements, milestone PM2 (v0.2.0)

Done under the work agreement [docs/05-pcb-improvements.md](05-pcb-improvements.md) (P8a–P8g, P9–P11,
P16), so automatic placement and routing finish real boards. Measured on copies of the two benchmark
boards, against v0.0.3 and against their hand routing:

| Board | v0.0.3 router | Now | Hand routing (same nets) |
|---|---|---|---|
| Solar MPPT (r4, 0.4 mm VQFN-29) | 45 / 76 routed, 15 vias, 266 mm | **76 / 76**, 39 vias, 484 mm, 0 DRC errors, ~5 s | 76 / 76, 32 vias, 568 mm |
| RGB sleep lamp | 33 / 59 routed (30 s time limit) | **59 / 59**, 35 vias, 882 mm, ~26 s | 59 / 59, 38 vias, 901 mm |

- **Autorouter (P8):** a benchmark and fixtures harness; clearance per net; each net routed to any copper
  it already has; rip-up and retry by negotiated congestion; clean traces with 45° or arc corners only and
  human-like pad entry; layer directions, fanout of fine-pitch parts and BGA dog-bones, bus lanes; every
  result checked with DRC (a route that causes an error is left out and reported); progress and Cancel,
  routing in a Web Worker.
- **Shove (P9):** routes of other nets in the way are pushed aside (vias too, their traces follow) before
  anything is ripped up.
- **Differential pairs and length tuning (P10):** pair width and gap from the differential impedance,
  pairs routed together with symmetric vias and breakouts, skew in time, chamfered serpentines, length
  groups.
- **Autoplacer (P11):** simulated-annealing improvement on top of the greedy placer, schematic blocks kept
  together, decoupling capacitors next to their IC's supply pins, edge connectors at the edge: ratsnest
  27–32 % shorter on the solar board and 15–30 % on the RGB lamp, both routed fully afterwards.
- **Signal classes (P16):** twelve classes (power, ground, switching, high-speed, diff-pair, clock, rf,
  analog, sensitive …) from the pins (set by hand, in the symbol editor, the footprint generator, or
  guessed from names), with current, voltage, impedance, frequency and interface presets; each class has
  default rules (width, clearance, via cost, corner style, spacing between classes) that the router reads.
  Reviewed by the owner on both benchmark boards.

| Solar MPPT board autorouted by Hassassin (76/76, signal classes from the owner's review) | The same board routed by hand in KiCad, for comparison |
|---|---|
| ![The solar MPPT r4 board in Hassassin's layout view after the autorouter: every connection routed on F.Cu and B.Cu with vias, the power nets wider, zero unrouted](media/pm2-solar-autorouted.jpg) | ![The same solar MPPT r4 board with its original hand routing from KiCad, shown in Hassassin's layout view](media/pm2-solar-hand.jpg) |

Known limitations:
- The RGB lamp keeps 4 DRC errors of pour against pour on F.Cu, the same with no routing at all (pour
  priority is item P6 of PM1).
- On the solar board the router takes more vias than the hand routing (39 against 32).
- Hand routing does not shove or route pairs yet; those parts of P9 / P10 moved to PM1 (P4).
- Next: milestone PM1 (the layout editor by hand), then PM3 (manufacturing).

## PCB layout improvements, milestone PM1 (v0.3.0, v0.3.1)

Done under the work agreement [docs/05-pcb-improvements.md](05-pcb-improvements.md) (P1–P7), so the board
is comfortable to edit by hand, next to the automatic placement and routing of PM2. Each editor action is
also a tool for agents, and is one undo step.

- **Interactive router (P4):** the preview walks around other nets' copper and clearance, or stops at the
  last legal point (the rest red); modes walkaround, shove (other traces pushed aside, else walk around)
  and free (M); width and via size switched while routing (W, Shift+V); a straight segment dragged
  sideways with its neighbours following; differential pairs routed together with their skew shown; a
  live preview of the autorouter while it works, and pours refilled after it in the same undo step.
- **Selection (P1):** box selection (left to right inside, right to left touching) with a filter of kinds
  and layer side; panning with the middle button, Space + drag or a trackpad; a group moves, turns and
  deletes in one step.
- **Rubber-banding (P2):** traces on the pads of moved, turned or flipped parts follow and are laid again at
  45°; a move onto other copper shows red.
- **Copy, paste, replication (P3):** Cmd/Ctrl+C / V / D; pasted parts take schematic parts not yet on the
  board with their nets; the placement and routing of one block applied to the other blocks of the same
  parts.
- **Bottom side, locking, grid, align (P5):** parts flipped to the bottom (3D, Gerbers and pick-and-place
  follow), locked items left alone by every move, a layout grid in mm and mil, align and spread.
- **Drawing (P6):** board outline (rectangle with rounded corners, or polygon with arcs), copper pours with
  a priority (pours of two nets never overlap), keep-out areas for traces, vias, pours and parts that the
  router, placer, pour fill and DRC respect (also from KiCad files), silkscreen lines and text, mounting
  holes and fiducials; corners of outlines, pours and keep-outs dragged.
- **Measure (P7):** distance and Δx / Δy with snapping to pad centres and edges and trace centre lines; two
  selected objects show their clearance.

Benchmarks unchanged: the solar MPPT board 76 / 76 routed with 39 vias, the RGB sleep lamp 72 / 72, both with
0 DRC errors (now including the keep-out check).

| Routing by hand: the preview walks around other copper and stops at the last legal point | Draw menu; a keep-out area cuts the pour and is hatched | Two selected pads: the clearance between them and what they need |
|---|---|---|
| ![The route preview of a net leaving U3 pad 3 on the solar board, walking around the neighbouring pads and stopping, marked with a red cross and a dashed red line, before pad 5 of another net](media/pm1-walkaround.jpg) | ![The layout toolbar's Draw menu open (board outline, copper pour, keep-out area, silkscreen line, text, mounting hole, fiducial) next to a hatched keep-out area cut out of the ground pour](media/pm1-draw-keepout.jpg) | ![Two neighbouring pads of the 0.4 mm pitch VQFN selected, with a line between their edges labelled 0.225 mm (≥ 0.200)](media/pm1-clearance.jpg) |

**v0.3.1** (revision 0.6 of the agreement, after the owner's review of v0.3.0, with production manuals as
references: EAGLE help, the KiCad 8 manual, Pulsonix help):
- **Drawing as in EAGLE (P6b):** pours, keep-outs, the board outline and silkscreen lines are drawn with
  EAGLE's eight wire bends on the right mouse button (90°, 45°, straight, arcs, freehand arc) and a miter
  that rounds or cuts the bend's corner; the segment being drawn and the closing line are dashed; outlines
  are edited with corner and edge handles (insert a corner, bend an edge into an arc, delete a corner); the
  pour form takes priority, clearance, minimum width, pad connection and spoke width.
- **Routing corner modes (P6b):** 45°, 90°, 45° rounded, 90° rounded and free angle, as KiCad's router, on
  the right mouse button and as buttons in the route bar (with mode, width and via size); in 90° mode the
  walkaround keeps to square paths; rounded corners are arc traces.
- **Copper coloured by net (P17):** as KiCad's net colours and Pulsonix / Easy-PC's "Use Own Colour": a
  colour per net and per signal class (ground grey, power orange by default), shown on the copper or on
  the ratsnest only, and "Colour every net" with a palette.

| Copper coloured by net (solar board) | Drawing a pour: bend 0 with a 1 mm miter, the next bend dashed | Routing with 90° rounded corners |
|---|---|---|
| ![The solar MPPT board with every net in its own colour: power nets orange, ground grey, signals in distinct colours, bottom-layer copper dimmed](media/pm1-net-colours.jpg) | ![A pour outline being drawn: a placed piece running across then down with a rounded corner, and the next piece in the same bend style drawn dashed, labelled bend 0 · 90° · miter](media/pm1-bend-preview.jpg) | ![The route preview from U3 pad 3 to a resistor pad: across, a rounded bend up, then a rounded bend across, labelled walkaround · 90° rounded](media/pm1-route-rounded.jpg) |

Known limitations:
- Flipping an SMD part moves its pads to the other copper layer; traces on the old layer need routing
  again.
- Rounded corners and arcs in outlines are stored as many points, so their handles crowd; differential
  pairs keep sharp corners.
- A `.hpcb` saved before this release with KiCad keep-outs reports its pours in them until the pours are
  refilled (B).
- Bottom-side parts are not placed by the autoplacer (it places on the top).
- Next: milestone PM3 (manufacturing: more DRC checks, silkscreen in the Gerbers, teardrops, `.kicad_pcb`
  export).

## PCB layout improvements, milestone PM3 (v0.4.0)

Done under the work agreement [docs/05-pcb-improvements.md](05-pcb-improvements.md) (P12–P15): checks and
output a fabricator and KiCad can trust. Each editor action is also a tool for agents.

- **More DRC checks and waivers (P12):** courtyard overlap, silkscreen over pads, annular ring, hole to hole
  (vias, pads, slots), traces with an unconnected end and vias joined on one layer only, keep-out areas;
  every limit a rule; any DRC item waived with a reason, kept in the project and shown in Review; DRC runs
  in a Web Worker, so the editor stays responsive on large boards.
- **Silkscreen text (P13):** a stroke font drawn for this project (printable ASCII plus Ω µ ° ±) gives
  board texts one geometry in the editor, the legend Gerbers and DRC; justify, rotation, mirrored on the
  bottom, part texts kept upright. Checked after the release in KiCad's GerbView: every layer of both
  benchmark boards lines up, the legend texts at their parts (PM3 closed).
- **Teardrops and via stitching (P14):** teardrops on vias, plated pads or all pads per net class, filled
  as copper of the net and made again on every refill; stitching vias on a grid inside a net's pour on two
  layers, clear of its edge, other copper and keep-outs.
- **`.kicad_pcb` export (P15):** the board in KiCad 9's format (read by KiCad 10) with a `.kicad_pro` for
  its net classes and rules, pours filled as here; KiCad's DRC (`kicad-cli`) agrees with ours on the
  benchmark boards and a broken test board (`apps/cli/bench/kicad.ts`), and our importer reads it back with
  every pad in place.
- **Found by KiCad's DRC and fixed:** round pads and rounded corners had chords up to 11 µm inside the true
  arc (pours came 1.5 µm too close); custom pads were taken as their small anchor in the copper (pours
  filled here ran over three pads of the solar board's charger IC).

Benchmarks: the solar MPPT board 0 errors in our DRC and in KiCad's (also with 80 teardrops and 19
stitching vias); the RGB lamp 4 errors in both, at the same places (two stacked via pairs, two slight
courtyard overlaps), left for the owner to fix or waive.

| Review: the new checks, each with Waive (RGB lamp) | Board panel: teardrops and stitching (solar board) |
|---|---|
| ![The Review panel listing holes too close, courtyards overlap with the R3 / R4 and U2 / C7 items and their Waive buttons, part outside board and silkscreen over pad, next to the board zoomed on R3 and R4 and the inspector showing the annular ring and hole to hole rules](media/pm3-drc-review.jpg) | ![The Board panel with the Teardrops & stitching section (mode Vias + plated pads, Stitch /GND at 5 mm) next to the solar board with its legend texts in the stroke font](media/pm3-board-panel.jpg) |

| The exported solar board in KiCad 10 (its 3D render) | Teardrops at the vias and stitching vias, as KiCad draws them |
|---|---|
| ![KiCad's 3D render of the solar MPPT board exported from Hassassin: parts, pours, the legend texts and the four mounting holes](media/pm3-kicad-solar.jpg) | ![A close KiCad render around U2 and the charger IC: traces flaring into their vias, and stitching vias in the ground pour](media/pm3-kicad-teardrops.jpg) |

Known limitations:
- Teardrops only on straight traces; a trace moved on a board without pours keeps its old teardrop until the
  next refill.
- The export is checked with KiCad 10 only (KiCad 9 is not installed here); footprints are not linked to
  schematic symbols, so KiCad's "Update PCB from schematic" sees them as unlinked; custom pads keep their
  first shape only.
- KiCad also checks the solder mask (an opening over two nets) and silkscreen against silkscreen and the
  board edge, which our DRC does not.
- Projects saved before this release keep their pours as filled then (round and custom pads with the old
  shapes) until they are refilled (B).

## What a KiCad user expects (v0.5.0)

Done under the work agreement [docs/09-kicad-basics.md](09-kicad-basics.md) (K1–K16), where each item says
what was built and how it was checked against KiCad. In short:

- **Files that are never wrong in silence (K1–K3, K12):** parts that are not populated stay out of the BOM and
  the placement file; no fabrication files while a via does not go through the whole board; the KiCad import
  lists what it left out; keep-outs inside footprints; solder mask and paste openings with their margins.
- **Editors (K4–K11):** no-connect marks, choice of copper layers, cut-outs, light and dark theme, footprints
  drawn by hand, PDF and SVG prints at 1:1, a table of all parts, find and replace.
- **Mechanics (K13, K14):** the parts' 3D models in the 3D view and in a STEP file of the board, a 3D view with
  and without parts, dimensions, pictures and DXF. A part no library has a model of gets one from the sizes
  in its datasheet.
- **Larger boards (K15, K16):** groups, arrays, and parts compared with and updated from their library.
- **Fixed:** parts flipped to the bottom here had a rotation that was 180° off in the placement file; projects
  of older versions are mended when they are opened.

Also in this release: agent plugins, choice of parts and checked datasheet reading
([docs/06-agent-plugins.md](06-agent-plugins.md)), new projects with the agent at the wheel or beside you, and
projects on disk with their agent chats next to them ([docs/07-desktop-app.md](07-desktop-app.md), D1 and D2).

Benchmarks: the solar MPPT board 0 errors in our DRC and in KiCad's; the RGB lamp 6 in both, at the same
places: the four known ones of v0.4.0, and two test pads 1.4 µm too close to a pour that was filled before
v0.4.0 (press B to fill it again).

| The solar board with its parts | The same board bare |
|---|---|
| ![3D view of the solar MPPT board with terminal blocks, chips and headers standing on it](media/v05-3d-parts.jpg) | ![The same view without parts: gold pads, green mask, traces under it and white legend](media/v05-3d-bare.jpg) |

| Light theme, comparing the parts with their library |
|---|
| ![The layout in the light theme with the dialog Update from the library: four mounting holes differ, 50 parts are as in the library](media/v05-library-light.jpg) |

Known limitations:
- Symbols are not compared with the library, footprints and 3D models are.
- 3D models made from datasheet sizes are plain solids without rounding or marking.
- Drawings and texts on copper layers are shown and exported to KiCad, but not written to Gerbers.
- Lock marks of single traces and drawings in KiCad boards are not taken over (they are listed).
- Texts and dimensions inside a DXF are counted, not read.

## Out of scope (for now)

SPICE simulation, mechanical / enclosure design, firmware, wire harnesses, ordering from fabricators.
