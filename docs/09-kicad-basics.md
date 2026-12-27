# Work agreement: the basics a KiCad user expects

| | |
|---|---|
| Document | `docs/09-kicad-basics.md` |
| Version | 0.3 |
| Status | **Approved on 2026-12-26 (0.2).** Order since 0.3: KM1–KM4 without a break, before D3 of [07-desktop-app.md](07-desktop-app.md) |
| Owner | Repository owner (widjis) |
| Implementer | AI coding agent working in this repository |
| Based on | Hassassin PCB at `6b33aa5` (after D2) |

This document proposes closing the gaps between Hassassin and the basic features of KiCad, found in a review
on 2026-12-26. It starts with three faults in files the app writes or reads, because those can spoil a
manufactured board. Once approved (see [Approval](#approval)), the implementer works through it in order;
changes only happen through the [change process](#9-change-process).

## 1. Goal

Someone who knows KiCad can draw a two- or four-layer board in Hassassin from nothing without missing a basic
tool, and the files sent to the manufacturer say exactly what the project says. Whatever an imported KiCad
project loses is told to the user, never dropped in silence.

## 2. Background

The review compared KiCad's basic features with the code, and ran a small made-up board through the KiCad
import and the fabrication output. The app itself was not opened for it.

**Faults** (F1–F3 seen in the probe's output unless noted):

| | What happens | Where |
|---|---|---|
| F1 | A part marked *Do not populate* is still in the BOM and the pick-and-place file of the fabrication ZIP. The BOM in the Parts panel leaves it out. The mark, and KiCad's *exclude from BOM / position files*, are lost on importing a board (and, by reading the code, a schematic) | `packages/fab/src/index.ts`, `importPcb.ts`, `importSch.ts` |
| F2 | A blind via of an imported board is written to the one plated drill file as an ordinary through hole, with no message, so it would be drilled through every layer | `packages/fab/src/excellon.ts` |
| F3 | Images and dimensions of a KiCad board are left out on import with no warning; so are the groups | `importPcb.ts` |

**Missing:**

| Area | Today |
|---|---|
| No-connect marks | Imported, checked, copied and exported, but nothing in the editor or the tools creates one; an unused pin stays an ERC error unless waived |
| Copper layers | A new project has F.Cu and B.Cu and nothing adds more. `set_stackup` accepts inner layers, but the board keeps two |
| Cut-outs | Understood by pours, the router and DRC when imported; no tool draws one |
| Colours | Dark only (`color-scheme: dark`). Panels use 10 shared colours; about 85 other lines of the stylesheet, the schematic and the board canvas have their own |
| Footprints | Made from dimensions or a pad list; no drawing of pads and lines |
| Board on paper | PDF / SVG for the schematic only |
| Many parts at once | Properties are edited part by part |
| Finding things | The selector box finds objects; no text search and replace in the schematic |
| Mask and paste | Openings are always the pad's size, vias always covered; KiCad's margins are not read |
| 3D | Boxes; no component models and no STEP export |
| Drawing aids | No dimensions, pictures or DXF import; no groups or arrays |
| Library updates | A placed part is not refreshed when its library part changes |

## 3. Scope

Four milestones, in order. Each item has acceptance criteria that can be checked; an item is done only when
all of them pass.

### Milestone KM1 — files that can be trusted

- [x] **K1. Parts that are not populated.**
  - The fabrication BOM and placement file leave out parts marked *Do not populate*. The ZIP's README lists
    them by reference, so the manufacturer sees that they are left out on purpose. Their copper, mask,
    paste and silkscreen stay as they are.
  - The three marks (do not populate, exclude from BOM, exclude from position files) are read from
    `.kicad_pcb` and `.kicad_sch`, kept by the schematic → board sync, shown in the inspector and written
    back on export.
  - One function decides what is in the BOM, for the Parts panel, the `bom` tool and the fabrication ZIP.
  - Acceptance: the probe board of the review gives a BOM and placement file without the marked part; the
    panel, the tool and the ZIP list the same parts; the marks survive KiCad → Hassassin → KiCad.
  - *Built (2026-12-26):* `packages/core/src/partMarks.ts`. The marks are the properties `dnp`,
    `exclude_from_bom` and `exclude_from_pos_files`; a part has a mark when its symbol or its board component
    has it. `partEntries` lists every part once, and the Parts panel, the `bom` tool and the ZIP's two files
    are made from it.
    - Update PCB sets and clears the first two as in the schematic. The position mark is only set, because
      KiCad footprints carry it on their own (mounting holes).
    - `set_part_info` takes `dnp`, `exclude_from_bom` and `exclude_from_placement`; `list_parts` shows them.
    - The ZIP's README names the parts left out, and parts that are in the BOM but not on the board.
    - KiCad 9 schematics have no position mark. A schematic with such a part is exported in KiCad 10's
      format, and the export says so; the others stay readable by KiCad 9.
    - Tests: `packages/tools/test/part-marks-k1.test.ts` (8), one of them against `kicad-cli` 10.0.7: its
      position file and BOM leave out the same parts. KiCad 9 is not installed here.
    - On the solar board, `JP1` ("DO NOT FIT") and the four mounting holes are no longer in the placement
      file, nor in the BOM; its Gerbers and drill files are the same byte for byte.
    - Checked in the browser: the boxes in the inspector of a board part, undo, the lines in the Parts
      panel. The boxes on a schematic symbol use the same code and were not looked at there.
    - Marks inside a `.kicad_mod` library footprint are not read; only those of placed parts are.
- [x] **K2. No wrong drilling.**
  - While blind, buried and micro vias are out of scope (05), the fabrication export refuses a board that
    has them, says how many and where, and writes no ZIP. DRC reports each one as an error, and the import
    warns about them.
  - An action turns them into through vias, one undo step; DRC then shows any clash this makes.
  - Acceptance: the probe board is refused with the via named; after converting, it exports, and a trace
    of another net under the via is a DRC error.
  - *Built (2026-12-26):* `packages/core/src/viaSpan.ts` finds vias that are marked blind, buried or micro, or
    whose layers do not reach both outer copper layers.
    - `buildFab` throws `FabRefused`, naming up to ten of them. The *Fab* button then offers to make them
      through; `export_fab` names the tool that does it. No ZIP is written.
    - DRC error *Via not through the whole board*. It cannot be waived: the export would still refuse.
    - *Make through* / *Make all through* in Review, and the tool `convert_vias` (all, or the given ones). The
      drill size stays, filled pours are refilled in the same undo step.
    - The import warning shows in the app, and in the result of the CLI's and MCP's import.
    - A buried via read from a KiCad 10 file keeps its kind here, and goes back as `blind` with its layers,
      which KiCad 9 can read too. KiCad 10.0.7 makes the expected drill file per layer pair from it.
    - The export still does not stop for other DRC errors, such as a short that the conversion makes.
    - Tests: `packages/tools/test/vias-k2.test.ts` (7). Checked in the browser on a four-layer probe board.
- [x] **K3. The import says what it left out.**
  - Every kind of item in a KiCad board or schematic that is not read is counted and listed after opening
    ("2 dimensions, 1 image, 1 group"), in the app, the CLI and the agent's import tool, and kept in the
    project so it can be read later. Values that change the made board (mask and paste margins) are listed
    by name.
  - Acceptance: a test file with one of every unsupported item gives a complete list; a board with none
    gives no message.
  - *Built (2026-12-26):* `packages/kicad-import/src/leftOut.ts` knows the kinds that are read and names the
    rest; a kind it does not know is listed under its own name in the file. The report is
    `packages/core/src/importReport.ts`, kept in the project (meta `importReport`).
    - After opening, the app shows the first six in a message and the whole list in the Project panel, those
      that change the made board first. *clear* removes the list, with undo. The CLI's and MCP's import give
      all of it, `project_status` gives it later (`notTakenOver`).
    - Also listed, beyond the plan: copper areas inside footprints (keep-out areas too, until K3a), values and fields printed on
      the board, pads with cut corners, off-centre holes or several shapes, special fonts and knockout, via
      tenting and filling, lock marks, net ties, title blocks, sheets and symbols with marks.
    - 3D model links, and pour settings that only matter when pours are filled again (minimum width, thermal
      gap, islands), are in the list but give no message on their own: nearly every board has them.
    - Values of 0 are not listed, as 0 is what is made here. Not listed either: the paper size, plot settings,
      origins, and the project's own files (`.kicad_pro`, `.kicad_dru`), which are not opened.
    - Repaired on the way: a trace or line on copper that is also open in the solder mask lost its layer: the
      trace went to `F.Cu`, the line was dropped. Both keep their layer now.
    - The schematic importer's warnings (missing sheet file, unknown symbol) are shown too; they only went to
      the browser console.
    - Tests: `packages/tools/test/import-report-k3.test.ts` (8). Run on 60 boards and 80 schematics on this
      Mac (own projects and KiCad's templates): every one opens. 20 of the boards have a keep-out area inside
      a footprint, which was not enforced here (repaired in K3a).
- [x] **K3a. Keep-out areas inside footprints.** (Added 2026-12-26, found by K3.)
  - A radio module's footprint carries the area under its antenna where no copper may lie. It is read with the
    part, from a board and from a KiCad library, and moves, turns and flips with it.
  - Acceptance: DRC, the routers, pours and the autoplacer keep to it; KiCad finds the same violations in our
    export as in the original.
  - *Built (2026-12-26):* the area is a `zone` node inside the part, with its outline in the part's frame;
    `keepoutAreas` gives it in board coordinates to everything that already uses keep-outs.
    - KiCad writes these outlines in board coordinates in a board file, unlike the part's pads, and in the
      footprint's own in a library file (checked with KiCad 10 on file versions 2021 to 2024). Both ways are
      read, and the export writes them back inside the footprint.
    - The area does not count against its own part. The autoplacer keeps other parts out of it, wherever the
      module goes; a part that already lies in one is not moved by itself, DRC names it.
    - It is drawn on the board as other keep-outs are, and in the preview of a footprint. It is not selected
      or reshaped on its own.
    - Not checked: pads of other parts, where an area forbids pads but not parts (listed after opening; the
      mark goes back to KiCad). Copper areas inside footprints are still not read. A project saved before this
      has no such areas: open the KiCad board again.
    - Tests: `packages/tools/test/part-keepouts-k3a.test.ts` (9). On this Mac's boards with such areas (GPS
      Tracker, the RGB lamp, the LCR controller, the Pico adapter, an ESP32 board) every area is where KiCad
      has it, before and after an export. A trace and a via put in GPS Tracker's antenna area on purpose: 2
      errors here, 2 in KiCad on the original, 2 in KiCad on our export.

### Milestone KM2 — basic drawing

- [x] **K4. No-connect marks.**
  - A tool in the schematic palette and a key place the X on a pin (again: takes it off); the agent and
    CLI get the same as a tool. It moves with its part, and wiring the pin removes it.
  - The ERC list offers *Mark as not connected* on an unconnected pin.
  - Acceptance: a marked pin has no ERC error; marking a connected pin is refused; the mark reaches KiCad
    in the exported schematic (`kicad-cli` ERC agrees).
  - *Built (2026-12-26):* `packages/core/src/noConnect.ts`. Reading, drawing, moving and exporting the marks
    was there already; making them was not.
    - Tool *Not connected* in the schematic palette, key Q as in KiCad: it shows the X on the pin a click
      would mark. In Review, *Mark as not connected* on an open pin, and *Remove mark* on a mark whose pin is
      connected. The tool for agents and the CLI is `mark_no_connect` (`pins`, `remove`); its text says it is
      not for silencing ERC.
    - A connected pin is refused with what touches it (a wire, a label, another pin); of several pins given to
      the tool, then none is marked. Pins of power symbols and of sub-sheet blocks cannot be marked.
    - The mark goes when its pin gets a wire, a label or a power symbol from the tools, and when its part is
      deleted, in the same undo step. Dragging a part or a wire onto a marked pin leaves the mark, and ERC
      reports it. A mark that was wrong in an opened file is left for ERC to report too.
    - Pins of one part drawn on the same spot count as one: a mark on them is no longer reported as sitting on
      a connected pin.
    - Tests: `packages/tools/test/no-connect-k4.test.ts` (6), one of them against KiCad's ERC: the same number
      of open pins before (8) and after three marks (5). Checked in the browser.
- [x] **K5. Copper layers.**
  - New project asks for 2, 4, 6 or 8 copper layers (2 as default); the Board panel changes it later. The
    layer list, the stackup and the rules that name layers follow in one undo step.
  - Removing a layer that holds copper is refused with a list of what is on it.
  - `set_stackup` changes the board's layers instead of leaving a stackup that does not match them.
  - Acceptance: a new four-layer project is routed with GND and power pours inside, DRC 0; its Gerbers have
    four copper files in the right order; `kicad-cli` opens the exported board and its DRC agrees; two
    people with the project open both see the new layers.
  - *Built (2026-12-26):* `packages/core/src/copperLayers.ts`.
    - *New project* asks for the copper layers (AI Full asks among its limits, and now uses the answer); the
      Board panel has *Copper layers* above the stackup; agents and the CLI use `set_stackup` with
      `copper_layers`, or a full `layers` list, which now sets the board's layers too.
    - New inner layers go above B.Cu, and the highest-numbered ones go first when there are fewer. Plated
      holes, keep-outs on every layer, pours on `*` and project rules follow, in one undo step. The stackup
      becomes the preset for the new number with the same thickness; outer copper and mask keep their own
      thickness, but dielectrics changed by hand go back to the preset.
    - A layer that holds a trace, a pour (or a rule asking for one), a drawing or the end of a blind via
      cannot go; the message lists it with the nets.
    - A copper-layer limit for the agent follows the person's choice in the Board panel; with no limit set, it
      is what the board has.
    - Tests: `packages/tools/test/copper-layers-k5.test.ts` (10), one routing the 33-pin MCU board on four
      layers with GND and VCC inside: DRC 0, Gerbers L1 to L4 in order, KiCad's DRC without errors or open
      connections. `apps/server/test/live.test.ts`: two people see each other's change.
    - Found, not fixed: on that dense board, planes filled *before* autorouting leave one or two connections
      open (a ground via lands in the bus corridor). Routing first and pouring after finishes it.
- [x] **K6. Cut-outs in the board.**
  - Rectangle, circle and polygon cut-outs, drawn like the outline, with the same handles; also as a tool
    for agents. Changing the outline keeps them.
  - A cut-out outside the board, crossing its edge or crossing another cut-out is a DRC error.
  - Acceptance: pours, the autorouter and DRC keep their distance from a drawn cut-out; it is in the
    outline Gerber and the KiCad export, and shows as a hole in the 3D view.
  - *Built (2026-12-26).* Two buttons in the board palette: *Cut-out* (drag a rectangle, then its corner
    radius; or click the corners) and *Round cut-out* (centre and a point, then the exact diameter). Corners
    and edges have the outline's handles; a circle has four that set its radius. For agents: `add_cutout`;
    `get_board_outline` lists the cut-outs. Each is one undo step, pours included.
    - A cut-out carries a mark (`cutout`), so a new outline keeps it and never takes it for the board, also
      when the board becomes the smaller of the two. Loops of an imported board are marked at that moment.
    - New DRC error *Cut-out in the board*: outside the board, across its edge, across or inside another one.
      DRC also finds copper lying wholly in a cut-out, a pour filled before the cut-out was made, and (a
      warning) a part reaching over one. The autoplacer now keeps parts off cut-outs.
    - Circles on Edge.Cuts are followed to 0.5 µm; the coarser steps before cost up to 0.01 mm of clearance,
      which KiCad's DRC reported.
    - Found on the way: selecting a thin line opened the inspector, the board moved under the pointer and the
      selection was lost at once. The board now stays where it is when a panel opens or closes.
- [x] **K7. Light and dark.**
  - *Light*, *Dark* and *Follow the system*, in the app's menu, kept per user on this machine and never in
    the project file. Applied at once, without reloading.
  - Every colour of the interface comes from one named list per theme; the schematic, the board canvas,
    the 3D view and the dialogs included. Layer and net colours the user chose stay, and are checked to
    be readable on both backgrounds.
  - Acceptance: no fixed colour left outside the list (a test looks for them); text reaches WCAG AA
    contrast (4.5:1) in both themes; screenshots of every panel in both; following the system works while
    the app is open.
  - Built (2026-12-26):
    - File menu › *Theme*: Light, Dark, System. The choice is in the browser's storage on this machine; a
      project file, its undo history and other people's screens are not touched. The page starts in the right
      theme, and an open 3D view, dialog or preview is recoloured at once.
    - One list, `apps/web/src/theme/palette.ts`: a name with its dark and its light colour. The stylesheet
      gets them as CSS variables, the canvases and the 3D view read the same names. A test fails on a colour
      written anywhere else in the app and on a variable that is not in the list. Exports keep their own
      colours (the schematic PDF has its light, mono and dark themes already).
    - Net and class colours stay as chosen in the project. On a background where one would be under 3:1 it is
      drawn lighter or darker, on screen only; so is a teammate's colour.
    - Contrast is tested from the list (text 4.5:1, copper and other lines 3:1) and was measured in the
      browser on the rail's panels, both canvases' tools and the main dialogs in both themes. That found
      texts made faint with opacity (hidden layers, resolved comments, waived findings, table headings);
      they now use the list's dimmed colour. Disabled buttons stay faint.
    - Found on the way: in the Parts panel the previews of symbol and footprint lay over the panel's heading.
      They are in their place now.
    - Not opened in the browser: the review dialog of a part an agent prepared, and a conversation with an
      agent signed in. Both take their colours from the same list.

### Milestone KM3 — everyday work

- [x] **K8. Footprint editor.**
  - Opens a footprint of the project (or a new one) on its own canvas: place, move, number and size pads;
    lines, circles, arcs and text on silkscreen, fabrication and courtyard; grid, measuring, undo.
  - Starts from the generator's result as well, so a generated footprint can be finished by hand.
  - Saving updates the placed copies the user chooses; a verified part becomes `proposed` again (06, A10).
  - Acceptance: a connector with uneven pads and a slot is drawn from its datasheet, placed and exported;
    its pads match in KiCad; the pin ↔ pad check runs on saving.
  - Built (2026-12-27):
    - *Draw footprint…* in the Parts panel, *Edit footprint…* on a part in the schematic or on the board, and
      *Finish by hand…* in the generator. A generic footprint is saved under a new name. A part of a KiCad
      board, whose footprint is not in the project's list, is read back from the board, from either side.
    - SMD, through, bare-hole and edge pads; round holes and slots; lines, rectangles, circles, arcs, polygons
      and texts. Exact values in the side panel, repeat with a step and running numbers, renumber in the order
      selected, origin to the centre or to pad 1, a courtyard drawn around everything, measuring that catches
      pad centres and corners. The editor has its own undo; its keys are in the shortcut list (`?`).
    - Checks while drawing: pads without size, hole or number, thin rings, overlaps, courtyard, silkscreen over
      pads, and the pins of the parts that use the footprint.
    - Saving is one undo step and lists the placed copies to choose from. A copy keeps its place, side, nets,
      rules set on its pads and texts moved by hand. Verified parts using the footprint go back to `proposed`,
      also when the generator or the agent's `create_footprint` replaces it.
    - Acceptance: the GCT USB4105 USB-C receptacle, drawn from its drawing (revision B4): 0.30 and 0.60 mm
      lands, four slots of two lengths, two locating holes. Drills and lands of the exported board are where
      KiCad 10 has them, the board read back is the same pad for pad, and numbers, sizes and positions agree
      with the KiCad library's own footprint. Its layout leaves 0.175 mm between the wide lands and the
      locating holes, under KiCad's default hole clearance of 0.25 mm, which KiCad reports.
    - Tried in the browser in both themes: the connector drawn, measured and saved; a generic footprint changed
      on one top and one bottom part of three, undone and redone; a generated one opened by hand. This found
      that a stand-in stayed marked as one after saving; fixed.
    - Found on the way: *Update PCB* put a part from the bottom on the top layers when its footprint changed.
    - Not there: drawing copper areas or new keep-out areas in a footprint (existing keep-outs can be moved and
      reshaped), and custom pad outlines (kept, but their corners cannot be edited).
- [x] **K9. The board on paper.**
  - PDF and SVG of chosen layers, one page per layer or combined, 1:1 or fitted, mirrored for the bottom,
    colour or black, with a drill map and the title block; also as a CLI command and agent tool.
  - Acceptance: a 1:1 PDF measures right within 0.1 mm over 100 mm (read from the file); layers and drill
    positions agree with the Gerbers.
  - Built (2026-12-27):
    - File menu › *Board on paper…*, with a preview of every page; `hassassin export-board` and the
      `export_board` tool. Layers on a page each or on one, 1:1, other scales or fitted, A4 to A0 (landscape),
      bottom layers seen from below, colour or black, border and title block (its fields come from the frame
      of the schematic). Ready choices for copper, assembly of either side and the drill map.
    - The drill map marks every hole by its size, with a list of sizes, holes, slots and plating; a list too
      long for the page gets its own. A print at a set scale carries a 50 mm line, to see whether the printer
      changed the size.
    - Paper and Gerbers draw the same shapes (`packages/core/src/boardArt.ts`). The Gerbers before and after
      that change were compared on two boards: the same apart from repeated polarity lines.
    - Checked: 100 mm in a 1:1 PDF are within 0.01 mm, read from the file; every point of the Gerbers of five
      layers and every drill hit is on its page; the PDFs were opened with macOS and looked at; the dialog was
      used in the browser in both themes. Not printed on a real printer.
    - Found on the way: drawings and texts on a **copper** layer were left out of the Gerbers in silence. They
      are still not written (they are not copper for DRC either), but the export now says so first.
- [x] **K10. Table of parts.**
  - All parts in one table: reference, value, footprint, MPN, manufacturer, the marks of K1 and any other
    property. Sort, filter, group equal parts, edit many at once, paste from a spreadsheet, export CSV.
  - One change is one undo step, and goes to schematic and board together.
  - Acceptance: a value and footprint changed on 20 parts at once is right on both sides and undone by one
    undo; 500 parts scroll smoothly.
  - Built (2026-12-27):
    - *Parts table* in the schematic toolbar, *Open as table…* in the Parts panel. Cells are selected as in a
      spreadsheet; what is typed or pasted goes to every selected cell. Equal parts can share a line, columns
      can be hidden and a new property added. A pasted table or a CSV with a Reference column is matched by
      reference. The agent has `edit_parts`; `hassassin export-parts` writes the CSV.
    - A new footprint is put in place at once: position, nets and traces stay, and Update PCB has nothing left
      to do. If one cell cannot be changed (footprint not found, reference in use), nothing is.
    - A mark in the corner of a cell says that the board still has another value than the schematic.
    - Checked: 20 parts with value, footprint and a new property in one step, one undo, on the file's contents;
      the netlist is the same before and after. With 500 parts in the browser the table opened in 72 ms and a
      scroll step took at most 4.3 ms; used in both themes.
    - Fixed on the way: a renamed part or a changed value kept its old text on the silkscreen, also after
      Annotate and Update PCB. The text now follows.
- [x] **K11. Find and replace.**
  - Cmd/Ctrl+F in the schematic finds references, values, labels, pin names, properties and notes on every
    sheet, and jumps to each; replace one or all, for labels, values, properties and notes. On the board
    it finds parts, nets and texts.
  - Replacing a label shows the nets it joins or splits before it is applied.
  - Acceptance: a net renamed across three sheets keeps the same pins; a replacement that would join two
    nets says so first.
  - Built (2026-12-27):
    - Cmd/Ctrl+F opens a panel over the canvas; Enter and Shift+Enter go through the hits and bring each into
      view beside the panel. Everything or one kind, whole text only, upper and lower case. In the schematic
      it also finds box and sheet titles and power ports. References and pin names are found, not replaced.
    - Before labels are renamed the netlist is worked out with the new names; nets that would join or split are
      named, and nothing changes until that is confirmed. Values and properties go to the board at once, net
      names with Update PCB. The agent has `find_text` and `replace_text` with the same check.
    - Checked: a net on three sheets keeps its pins after renaming, one undo; joining and splitting are said
      first and leave the file untouched; used in the browser in both themes.

### Milestone KM4 — the rest

- [x] **K12. Mask and paste openings.** Margins for the board, a part or a pad; vias covered or open; read
  from and written to KiCad. Acceptance: openings match `kicad-cli`'s Gerbers on a board with margins; DRC
  reports a mask bridge narrower than the minimum.
  - Built (2026-12-27):
    - Rules `maskMargin`, `pasteMargin`, `pasteRatio` (a pad's own, else its part's, else the board's),
      `viaMask` and `maskBridgeMin`; board values in the Board panel, a pad's own also in the footprint
      editor. The mask and paste layers on the canvas show the openings as they will be.
    - Now in the mask and paste files too: apertures drawn without copper, bare holes, and shapes drawn on
      those layers; they were left out before. A web of mask narrower than the board's own minimum is opened,
      as KiCad does. DRC warns from 0.1 mm unless the board says otherwise.
    - The openings match `kicad-cli`'s Gerbers to 6 µm for every kind of pad and margin, both from KiCad's
      file and from the one written here. Used in the browser in both themes.
    - Found on the way: a pad lying straight in a turned part was read turned with it (KiCad leaves out an
      angle of zero). Tracks left open in the mask are still named in the import report only.
- [x] **K13. 3D models and STEP.** Component models read from the user's KiCad installation or a file, shown
  in the 3D view, and a STEP export of the board with its parts. Acceptance: the exported file opens in a
  CAD program with the right size and positions. The library for reading STEP is chosen, with its license
  and size, before work starts.
  - *Library*: none. OpenCascade, the usual choice, is LGPL and about 60 MB of WebAssembly; this project takes
    only MIT, BSD, Apache and BSL code. STEP is a published text format, so the reader and the writer are our
    own: `stepText.ts`, `stepMesh.ts` and `stepBoard.ts` in `packages/fab/src`.
  - *Built*: a part's models are read from KiCad boards and footprints and written back (`data.models`,
    `packages/core/src/models3d.ts`); a part without one takes the model that has its footprint's name. The
    files stay in the KiCad installation; a STEP file of one's own is kept, compressed, in the project (3 MB
    at most). The 3D view reads them in a Web Worker and shows a box until then, or when there is none. The
    component panel chooses the model, its offset and turn. *File → 3D model (STEP)…*, the tools
    `export_step` and `set_part_model`, and the CLI.
  - The 3D view shows the board as it is made: copper and pours under the solder mask, bare gold where the
    mask is open, plated holes, the silkscreen, metal and plastic apart, shadows, and the value on chips.
    *Without parts* leaves the bare board; *Save picture* gives a PNG of either.
  - The board is written with its full stackup thickness, true round holes, slots and cut-outs, zero at its
    top; every model goes in once, unchanged, and is placed as often as it is used.
  - *Checked*: 726 of KiCad's 7,252 models (every tenth) read, 14 of 265,532 faces left out; a board with parts turned,
    offset and on both sides stands as in KiCad's own STEP export (0.03 mm); our file goes through
    OpenCascade (in KiCad) at the size we read ourselves.
  - *Not done*: VRML models (the STEP file of the same name is taken); a scale set for a model shows in the 3D
    view but not in the STEP file, which says so; vias, copper and legend are not in the STEP file; a model
    kept in the project has no path for a KiCad board file, which is reported.
  - *Parts without a model (asked by the owner, built 2026-12-27)*: `create_part_model`, and "Make from
    datasheet sizes…" where a part's model is chosen. It is the last resort, after the library, KiCad's own
    models and the maker's STEP file, and it is refused while the part has a model that can be read. Body
    and leads by kind (bent leads, flat terminals, end caps, balls, pins) with the leads where the footprint
    has its pads, and free boxes, cylinders and prisms for connectors and modules. The datasheet page has to
    be named; missing sizes are asked for, assumed ones are listed, and leads that miss their pads are
    reported. The STEP file and its sizes are kept in the project. Plain solids without rounding or marking.
    A SOIC-8 made this way is as large as KiCad's within 0.35 mm, and KiCad reads the file.
- [x] **K14. Dimensions, pictures and DXF.** Dimension lines that follow what they measure, a picture turned
  into silkscreen, and a board outline from a DXF file; K3's list gets shorter. Acceptance: a dimension and
  a picture survive KiCad → Hassassin → KiCad; a DXF outline has the size of its drawing.
  - *Built*: a dimension ties each end to a pad, a via, a corner or an end of a drawing, and shows the new
    length when that moves; when it is deleted the end stays where it was. With a new board outline the
    dimensions of the whole board go to its new sides. Drawn with three clicks (the third decides between
    width, height and along the points); its line is dragged, its ends are dragged onto other objects, and
    the inspector holds unit, digits, words and text. Kinds: aligned, horizontal, vertical, and from KiCad
    or the tools also radial, leader and centre mark. Tools `add_dimension`, `set_dimension`,
    `list_dimensions`.
  - *File → Add DXF or picture…*, or a file dropped on the board, opens a dialog with a preview. A picture
    becomes filled shapes with their holes on the silkscreen, the mask or a drawing layer (mirrored on the
    bottom, refused on copper), or stays a picture to draw over (`add_picture`). A DXF becomes the outline
    and its cut-outs, or a drawing on another layer (`import_dxf`); read again, it replaces its own cut-outs.
    An outline with open ends is refused with the places.
  - Dimensions and pictures are read from and written to KiCad files. Checked with KiCad 10: the lines of
    our dimensions lie within 0.02 mm of those it draws (where a leader meets its text 0.3 mm, letters
    differ in width).
  - *Not done*: texts, hatches and dimensions of a DXF are counted, not read; kept pictures are not in
    Gerbers, as in KiCad.
- [x] **K15. Groups and arrays.** Group objects so they move as one; repeat a selection in a grid or a circle.
  Acceptance: a grouped block keeps its shape on moving; a 5 × 4 array has the exact pitch.
  *Built (2026-12-27): Ctrl+G and Ctrl+Shift+G (also in "Align, group…"). A click selects a whole group, a
  double-click one item of it; the inspector shows the group's name and what it holds. Groups can lie in
  groups, and are read from and written to KiCad boards. A locked item keeps its whole group in place;
  aligning and the autoplacer leave groups alone, and parts of a group are not flipped one by one. An array
  form (grid or circle) draws the copies faintly before they are made; copies of a group are groups of their
  own, copied parts take unplaced schematic parts first, else free references. Tools `group`, `ungroup`,
  `list_groups`, `move_items`, `array`. Fixed on the way: a drag that began with the inspector closed jumped
  sideways, because the panel opened under the pointer.*
- [x] **K16. Update from the library.** Show which placed parts differ from their library part, what changed,
  and update the chosen ones. Acceptance: a changed pad size reaches the chosen parts only, traces are
  kept, and the change is one undo step.
  *Built (2026-12-27): "Compare with library…" in the Parts panel, "Compare…" on a part. The library is the
  project's own footprint when it was drawn or changed here, else KiCad's as installed, else the generic one.
  Listed in words: pads (size, place, hole, shape, layers, margins), drawings by layer, keep-out areas, 3D
  model. An update keeps place, side, lock, group, nets, rules of single pads, traces, where reference and
  value stand, and a 3D model chosen by hand; verified parts whose pads change are "proposed" again. Tools
  `compare_library`, `update_from_library`. Checked with KiCad's own library: 92 of the 96 parts of the two
  sample boards are equal to it, the other four are mounting holes that name no library.*
  *Fixed on the way: parts flipped here were stored mirrored left to right, KiCad stores them top to bottom
  with the rotation 180° − r. The copper was right, but the rotation in the placement file and the 3D model
  of such parts were half a turn off, and a new footprint on a bottom part of a KiCad board turned it round.
  Now both are alike, checked against `kicad-cli`; projects of older versions are mended when they are
  opened, without anything moving.*

## 4. Out of scope

- SPICE simulation; blind, buried and micro vias as a feature (K2 only prevents wrong output);
  ODB++ / IPC-2581. (Panels were here too; built 2026-12-27, see the roadmap.)
- Import from or export to Altium, Eagle, EasyEDA or OrCAD.
- Copying KiCad's look, wording or icons (clean room, below).
- User-made colour themes: K7 has two.

K13 takes up component models and STEP export, which [05-pcb-improvements.md](05-pcb-improvements.md) left out.

## 5. Working rules (binding for the implementer)

The working rules of [04-schematic-improvements.md](04-schematic-improvements.md) section 5 and rules 1–3 of
[05-pcb-improvements.md](05-pcb-improvements.md) section 5 apply unchanged, plus:

1. **Never wrong in silence:** when a file cannot say what the project says, the export stops or tells the
   user; when an import cannot read something, it lists it.
2. **A fault gets its test first:** K1–K3 begin with a test that fails as described in section 2.
3. **Old projects keep opening** and look the same in the dark theme.

## 6. Verification

| Kind | Used for |
|---|---|
| Automated tests (Vitest) | Every item: file contents (K1, K2, K5, K6, K9, K12), import lists (K3), ERC and netlist identity (K4, K11), undo and sync (K5, K10, K16), contrast and stray colours (K7) |
| KiCad check (`kicad-cli`) | K1, K4, K5, K6, K8, K12, K14: exported files opened, their checks and Gerbers compared |
| Browser check | Every interactive item, with screenshots in the milestone notes; from K7 on, in both themes |
| Real boards | The solar MPPT board and the RGB sleep lamp keep 0 DRC errors, and their files change only where an item says so |

## 7. Definition of done (per milestone)

- Every item of the milestone checked in this document, with its acceptance criteria met.
- `pnpm typecheck` clean, `pnpm test` passing, `pnpm build` succeeding.
- `docs/02-roadmap.md`, `docs/03-agents.md` (new tools) and the README updated.
- A tagged release with notes listing what changed and what is still limited.

## 8. Progress tracking

The checkboxes in [section 3](#3-scope) are the status. The implementer ticks an item in the same commit
that completes it, and adds the commit id after the item name.

## 9. Change process

- Adding, removing or changing an item needs the owner's approval in writing (chat or commit).
- Every approved change is recorded below, with the date and a short reason, and the document version
  goes up (0.2, 0.3 …).

### Owner's answers to the open questions (2026-12-26)

1. Order: KM1–KM3 before the desktop work goes on (D3), KM4 after it. (Changed on 2026-12-27: KM4 before it as well.)
2. Theme: the app starts by following the system, and the board canvas turns light too (K7).
3. Blind vias: the fabrication export is refused until they are converted (K2).

### Change log

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-26 | First draft, from the review of KiCad's basic features; light and dark theme added by the owner. | Order by the owner in chat ("Tulis rencana dulu"); scope not yet approved |
| 0.2 | 2026-12-26 | Approved with the three proposals as they were (order, theme, blind vias). | Owner (widjis), in chat: "Setuju, mulai K1" |
| 0.3 | 2026-12-27 | KM4 follows KM3 at once instead of waiting for 07. | Owner (widjis), in chat: "selesaikan dulu doc 9 sampai selesai" |

## Approval

By approving, the owner agrees to the scope, the acceptance criteria and the working rules above.

| Role | Name | Date | Version approved |
|---|---|---|---|
| Owner | widjis | 2026-12-26 | 0.2 |
