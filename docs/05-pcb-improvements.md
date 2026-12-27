# Work agreement: PCB layout improvements

| | |
|---|---|
| Document | `docs/05-pcb-improvements.md` |
| Version | 0.6 |
| Status | **Approved on 2026-11-12 (0.4), revised 2026-11-15 (0.6) — PM2 done (`v0.2.0`, 2026-11-14); PM1 done (`v0.3.0`; P6b and P17 in `v0.3.1`, 2026-11-15); PM3 done (`v0.4.0`, P13's check after it, 2026-11-16)** |
| Owner | Repository owner (widjis) |
| Implementer | AI coding agent working in this repository |
| Based on | Hassassin PCB 0.0.3 (tag `v0.0.3`) |

This document is the proposed scope of the PCB layout work on Hassassin PCB, the "separate agreement"
named in section 4 of [04-schematic-improvements.md](04-schematic-improvements.md). Once approved
(see [Approval](#approval)), the implementer works through it in order, and changes to the scope only
happen through the [change process](#change-process). It runs next to the schematic agreement; neither
blocks the other, and both keep the same working rules.

## 1. Goal

Make the layout editor pleasant to use by hand, make the automatic tools (placement and routing) finish
real boards cleanly, and make the output trustworthy for a fabricator.

## 2. Background

- **What exists in v0.0.3 (layout):** select, move (grid snap, Alt = free) and rotate parts, vias and
  traces; interactive 45° routing (V = via, / = corner style, L = layer); ratsnest; pours with thermal
  reliefs (`pourLayers`, B = refill); DRC (shorts, clearance, board edge, outside board, trace width, hole
  size, unrouted, part outside board); autoplacer; grid autorouter; stackup and impedance; lengths,
  differential-pair skew and serpentines; 3D view; Gerber / Excellon / BOM / pick-and-place export;
  board outline tools for agents.
- **Known limits found in the code and in `docs/02-roadmap.md`:**
  - Dragging on an empty part of the board pans; there is no box selection, no copy / paste and no
    duplicate on the board (the schematic got these in S2 / S3).
  - Moving or rotating a part leaves its traces behind (no rubber-banding); traces must be fixed by hand.
  - The interactive router does not look at other copper: it lays segments through other nets' pads and
    traces, and DRC reports them afterwards. No walk-around, no push-and-shove, no segment drag.
  - Parts cannot be flipped to the bottom side in the editor (`F` only flips the view).
  - There are no drawing tools for the board outline, pour / zone outlines, keep-out areas, silkscreen
    text and lines, or mounting holes; the outline is set through the `set_board_outline` tool only.
  - No layout grid picker (the grid is the `gridSpacing` rule, default 0.5 mm), no measure tool, no
    align / distribute for parts, no locking of parts or traces.
  - **Autorouter** (`core/autoroute.ts`): no rip-up and retry; connections are routed shortest first,
    each to one fixed end point, never to the net's existing copper; one clearance zone (the widest trace
    plus the largest clearance of all routed nets) is used for every net, which closes gaps between
    fine-pitch pads; end points are rounded to the grid; traces keep the grid's stair steps; no layer
    direction preference and no cost for running close to other nets; the result is not checked with
    DRC. Phase 7 figure: solar MPPT board, signal nets ripped up and re-routed → 41 / 60 connections.
  - **Autoplacer:** greedy, does not use schematic blocks, does not put decoupling capacitors next to
    their IC pins, does not try rotations to shorten the ratsnest.
  - **DRC gaps:** no courtyard overlap, silkscreen over pads, annular ring, hole-to-hole distance,
    dangling traces / vias or keep-out area checks; violations cannot be waived.
  - **Output gaps:** silkscreen text is not in the Gerbers (no vector font); Gerbers were never checked
    in a third-party viewer; no pour priority (pours of two nets on one layer do not yield to each other);
    no teardrops; no `.kicad_pcb` export; DRC runs on the main thread.

## 3. Scope

Three milestones. Order approved by the owner: PM2 first, then PM1, then PM3. Each item has acceptance
criteria that can be checked; an item is done only when all of its criteria pass.

**Benchmark boards** (used for every measured item, always on copies, never on the `.data` projects in
place): the RGB sleep lamp (`.data/projects/c24cea4229c94047`) and the solar MPPT board
(`.data/projects/88c56ff7f07d47a1`). Baseline figures are measured on v0.0.3 and recorded in this
document before work on a measured item starts.

### Milestone PM1 — layout editor comfortable for manual work

- [x] **P1. Box selection and panning on the board.**
  - Dragging on an empty part of the board draws a selection box: left-to-right selects items fully
    inside, right-to-left also items it touches (the same rule as the schematic, S2); Shift adds.
  - Panning moves to the middle mouse button, Space + drag and trackpad two-finger scroll, as in the
    schematic; on-screen hints are updated.
  - A layer filter decides what the box picks (parts, traces, vias, pours, graphics; active layer only
    or all layers).
  - A selection moves, rotates and deletes as one undo step.
  - *Done (2026-11-14):*
    - Core module `boardSelect.ts`: `boardItemsInRect(doc, engine, copper, rect, 'inside' | 'touch',
      { kinds, layer })` picks parts (pads and courtyard), traces, vias, pours (zones and fills) and
      graphics and text that are not inside a part; a box from inside a filled shape (a part, a pour)
      touches it, an outline (the board edge) only by its edges. `rotateSelectionOps` turns a selection
      about its centre (parts turn and move round it; trace, via, pour and graphic points turn, a pour's
      filled copper too); `movablePoints` / `isBoardMovable` let a drag move pours and graphics as well.
    - Editor: a left drag on empty board in select mode draws the box (blue and solid left to right,
      green and dashed right to left; Shift adds); a drag on an item still moves it. Panning moved to the
      middle button, Space + drag and two-finger trackpad scroll; a mouse wheel or a pinch zooms (as in
      the schematic). `Pick ▾` in the layout toolbar sets the kinds a box picks and "active layer side
      only"; hidden layers are never picked. R turns one part in place and a group about its centre;
      move, rotate and delete are one undo step each. Help text updated.
    - Tests: `boardSelect.test.ts` (inside / touching, kinds and layer filter, the board outline picked
      only when inside the box, a group turned in one step keeping connections and DRC, one undo puts it
      back). In the browser on a copy of the solar board: both box directions, a group of a connector and
      its traces moved by (2, 1) mm and back in one undo, R and Delete one step each, middle drag, Space +
      drag, trackpad scroll pan, wheel and pinch zoom.
- [x] **P2. Rubber-banding: traces follow moved parts.**
  - Moving or rotating a part (or a group) keeps every trace that ends on one of its pads attached: the
    end moves with the pad and the last segments are adjusted, keeping 45° angles where possible.
  - Vias and traces inside the selection move with it unchanged.
  - Connectivity before and after is identical (automated test); a move that would create a short is
    shown in red while dragging and DRC reports it if dropped.
  - Available to agents through `move_part` (traces follow by default, `keep_traces: false` to leave them).
  - *Done (2026-11-15):* core module `rubberband.ts`: `rubberbandPlan` (the traces with an end on a pad of
    a moved part or on a moved via; traces in the selection are left to the move) and `rubberbandOps` for
    any transform, always from the geometry before the move: a trace with both ends on moved copper
    moves with it; one with one end moved keeps its other end and is laid again as 45° pieces (the
    posture closest to its old direction), or only stretched while a drag is in progress. Editor: a drag
    stretches them live and lays them at 45° on release; R (one part, or a group about its centre) lays
    them at once; pours are refilled in the same undo step; while dragging, the selection turns red when
    the move makes a short or breaks clearance (checked every 150 ms, without pours). `move_part` follows
    by default (`keep_traces: false` to leave the traces) and reports how many followed. Tests:
    `rubberband.test.ts` (move and half turn with connectivity identical and every piece at 45°;
    keep_traces false; a part turned in one undo step). In the browser on a copy of the solar board: NTC
    connector dragged by (2, 1.5) mm, connections unchanged, no new off-angle piece, one undo; a move
    onto other copper shows red and DRC reports the short.
- [x] **P3. Copy, paste and duplicate on the board.**
  - Cmd/Ctrl+C / V / D on parts, traces, vias, graphics and pours; traces and vias are copied only when
    both their ends are inside the copy (or with an option, all of them).
  - Pasted parts are matched to existing schematic parts that are not on the board yet, or get new
    references; the paste follows the mouse and is one undo step.
  - *Layout replication:* the placement and routing of one block (for example one channel) can be
    applied to another block made of the same schematic parts.
  - *Done (2026-11-15):* core module `boardClipboard.ts`. `copyBoardItems` takes parts (with pads and
    graphics), vias, pours, keep-outs and board graphics, and traces whose ends both rest on copied copper
    (a copied pad, via or another such trace; `allTraces` for all). `pasteBoardOps` gives each part the
    reference of a schematic part not yet on the board with the same footprint and value, with that
    part's nets on its pads, else the next free reference with no nets; copied copper follows the pasted
    pads' nets (renamed, or left out for a pad with no net; shared nets such as a ground pour stay).
    Editor: Cmd/Ctrl+C / V / D on the board; the paste follows the mouse until a click (Esc takes it
    back), and the paste, the move and the pour refill are one undo step. Replication:
    `replicateLayoutOps` pairs the parts of two blocks (group box, else sheet) by footprint, value and
    place in the schematic; the target's first part keeps its place, the others take the source
    arrangement and rotation, and the source copper between its parts (nets wholly inside the block, or
    shared nets lying in its area) replaces the target's copper on the matching nets; `matchingBlocks`
    finds the blocks made of the same parts. "Replicate layout" in the Board panel (selection = source,
    every matching block); tools `duplicate_board_items` and `replicate_layout` (to: references,
    "all", or the only match). Tests: `boardClipboard.test.ts` (trace rule, paste onto free schematic
    parts with their nets and no DRC error, one undo; duplicate with new references and copper left out;
    a two-part channel replicated with placement, rotation and routing). In the browser on a copy of the
    solar board: copy, paste following the mouse, click, undo, Esc; Replicate with no matching block
    explains so.
- [x] **P4. Interactive router that respects clearance.**
  - While routing, the preview never passes through other nets' copper or their clearance: it walks
    around obstacles (or stops at the last legal point, shown in red), using the net's width and
    clearance rules.
  - Clicking a pad or trace of the same net finishes the route; a route ending on the wrong net is refused.
  - A trace segment can be dragged sideways; its neighbours stretch and keep 45° angles; the drag stops
    at other copper.
  - Width and via size can be switched while routing (from the net's rules or a list of presets).
  - *Moved here from PM2 in 0.3:* shoving other nets aside while routing or dragging a trace, using the
    P9 shove engine; routing a differential pair together by hand with its skew shown while routing,
    using the P10 pair routing.
  - *Added in 0.5:* live preview of the autorouter. While it routes, the worker sends its current traces
    and vias from time to time and the editor draws them as a faint overlay above the board, so the
    routing can be watched; the board itself changes only when the checked result is applied, and
    Cancel removes the overlay.
  - *Done (2026-11-14):*
    - Core module `interactive.ts`: `routeWorld` (the other nets' pads, traces and vias grown by the
      clearance both sides demand and half the new width, plus the board edge; pours left out, they are
      filled again), `segmentHit` / `viaFree`, and `walkaround`: the plain 45° path when it is legal, else
      a grid search (cells kept a half-diagonal further out, so every step is legal) pulled tight into few
      45° segments; it stops at the free point nearest the cursor and after a time budget (40 ms under
      the mouse; worst case measured on the solar board 43 ms, before the budget 4.4 s).
    - Route tool modes, `M` to cycle: walkaround (default), shove (other traces pushed aside with the P9
      engine when a segment is placed, previewed after a short rest; falls back to walkaround when they
      cannot move), free. The part the preview cannot reach is drawn red with a cross. A route ending on
      another net's copper is refused in every mode; a via is refused where it does not fit.
    - Width and via size while routing: `W` / `Shift+W` and `Shift+V` step through presets starting at
      the net's rule; a trace or via with another size carries it as its own rule.
    - Segment drag (`planDragSegment`): dragging one straight trace in select mode moves it sideways; a
      joined neighbour keeps its direction and stretches, an end on a pad, via or branch gets a 45° piece;
      the drag stops at other copper (largest legal offset, rounded towards the trace) or shoves in shove
      mode.
    - Pairs by hand: a net in a pair with a `diffGap` starts its partner from the partner's nearest pad;
      a centre line is walked around with the pair's full width and offset to both sides
      (`offsetPath`), each trace joins its pad at the first legal point; lengths and skew shown while
      routing.
    - Live autorouter preview: `onSnapshot` in `planAutoroute` (every 400 ms and at the end), sent by the
      worker and drawn per layer at 45 % opacity; removed on Cancel and when the result is applied.
      After the result is applied the pours are filled again in the same undo step (owner's request,
      2026-11-15), so no pour-against-trace errors show in between and one undo takes both back.
    - Agents: `route` takes `mode` (`none` default, `walkaround`, `shove`) and returns the points;
      new tool `drag_trace` (trace, offset, mode).
    - Tests: `interactive.test.ts` (walkaround legal and DRC-clean, stop at the last legal point, via
      refused on copper, drag joined at 45° with connections kept and stopping at copper, agent tools,
      pair offset) and `livepreview.test.ts`. In the browser on a copy of the solar board: rerouting
      U3-PA5 by hand 0 new DRC errors after refilling pours, hover 9–12 ms; drags and shove clicks left
      no new errors and no lost connection; both pairs of the `pairs` fixture routed by hand with 0 DRC
      errors, about 30 mm coupled. Solar benchmark unchanged (76 / 76, 39 vias, 0 DRC errors).
- [x] **P5. Bottom side, locking and grid.**
  - A selected part can be flipped to the other side (key and inspector): pads, silkscreen, courtyard and
    fabrication layers are mirrored to the bottom; the 3D view, Gerbers and pick-and-place follow.
  - Parts, traces and vias can be locked; locked items are not moved by dragging, the autoplacer or the
    autorouter's rip-up.
  - A layout grid picker in the toolbar (for example 0.05 / 0.1 / 0.25 / 0.5 / 1.27 mm and inch steps),
    saved in the project and reported by `project_status`, plus a `set_layout_grid` tool.
  - Align and distribute for a selection of parts (as S8 for the schematic).
  - *Done (2026-11-15):* core module `boardEdit.ts`. `flipPartOps` mirrors a part's pads, graphics and
    texts left to right about its origin, swaps F.* and B.* layers, turns its rotation the other way and
    sets `side` (as KiCad's flip, and as KiCad files store bottom parts); the 3D view, Gerbers and the
    pick-and-place file read those. F flips the selected parts (the view when nothing is selected), and
    the inspector has "Flip to bottom / top"; the traces on the pads follow (rubber-banding) and pours are
    refilled, in one undo step. `lockOps` / K / inspector Lock: locked parts and traces are not moved by
    dragging, R, segment drag, move_part, align, the autoplacer or a shove (the autorouter only rips up
    routes of its own run, so existing copper is never touched). Layout grid: a picker in the layout
    toolbar (0.05, 0.1, 0.25, 0.5, 1 mm; 5, 10, 25, 50, 100 mil) setting the root's `gridSpacing` (saved in
    the project), `project_status` reports `layoutGrid`, tool `set_layout_grid`. Align and spread (left,
    right, top, bottom, centres, even gaps) by part outlines, as the schematic's, with traces following;
    toolbar "Align…" and tool `align_parts`. Tools `flip_part` and `lock`. Tests: `p5.test.ts` (flip
    mirrors pads to B.Cu and back exactly, silkscreen to B.*, pick-and-place says bottom; a locked part
    refused by move_part and kept by auto_place, then freed; grid in mm and mil; align top and spread with
    even gaps, connections unchanged). In the browser on a copy of the solar board: F, K, R on a locked
    part, F with nothing selected, the grid and Align selects.
- [x] **P6. Drawing tools for board, pours, keep-outs and graphics.**
  - Draw and edit the board outline in the editor (rectangle, polygon, arcs, rounded corners; vertex drag).
  - Draw a pour / zone outline for a net and a layer; a pour priority decides which pour yields where
    two pours of different nets overlap on one layer.
  - Keep-out areas per layer: no traces, no vias, no pours and / or no parts; the autorouter, autoplacer,
    pour fill and DRC all respect them.
  - Silkscreen text and lines, mounting holes (plated or not) and fiducials can be placed.
  - Tools for agents: `add_pour`, `add_keepout`, `add_text`, `add_mounting_hole` (names may change).
  - *Done (2026-11-15):*
    - Pour priority: rule `pourPriority` (KiCad `priority` imported). Pours are filled highest first (equal:
      document order); each keeps its clearance from the pours of other nets filled before it, so two
      pours never overlap.
    - Keep-out areas: `zone` nodes with `layers`, `points` and the new rule `keepoutOf` ("Forbids": traces
      vias pours parts; default traces vias pours, as KiCad; KiCad keep-out flags imported). Core module
      `keepout.ts`. The pour fill cuts them (with a hole where the area lies inside a pour); the
      autorouter takes trace areas as fixed copper of no net and keeps vias out of via areas; the
      interactive router walks around them and refuses vias in them; the autoplacer keeps parts out of
      parts areas (top side); DRC reports a new kind `keepout` for any trace, via, pour or part where an
      area forbids it.
    - Tools for agents: `add_pour` (net, layers, rectangle or points, priority; refills), `add_keepout`
      (rectangle or points, layers, forbid; refills when it forbids pours), `add_text`, `add_line`,
      `add_mounting_hole` (m2–m8, plated with a net or not) and `add_fiducial` (new generic footprint
      `fiducial-<d>mm`); holes and fiducials are board-only parts (H1, FID1 …) that Update PCB keeps.
    - Editor: `Draw ▾` in the layout toolbar: board outline as a rectangle with a corner radius or as a
      polygon (A makes the next segment an arc), copper pour and keep-out (drag a rectangle or click a
      polygon, then a small form for net / layers / priority or what it forbids), silkscreen line, text,
      mounting hole, fiducial; each one undo step, through the agents' tools. Corners of a selected
      outline, pour or keep-out show handles that drag (pours refilled in the same step); pours and
      keep-outs are picked on their edge. Keep-out areas are drawn with a red dashed outline and hatch.
    - Tests: `p6.test.ts` (priority keeps pours apart; a traces keep-out respected by the autorouter, the
      interactive router and DRC; a pours keep-out cuts the pour and makes a hole in it; a parts keep-out
      reported and left by auto_place; text, line, holes and fiducial, kept by Update PCB; KiCad import of
      priority and keep-out flags). In the browser on a copy of the solar board: its four KiCad keep-outs
      round the mounting holes now cut the pours (the saved fills were reported until refilled, then 0
      DRC errors); every Draw tool used with the mouse; corner drag and undo; an outline with an arc.
      Solar benchmark unchanged (76 / 76, 39 vias, 0 DRC errors with the keep-out check).
- [x] **P7. Measure tool.**
  - A measure tool shows distance and Δx / Δy between two points, snapping to pad centres, pad edges and
    trace centres; a clearance readout between two selected objects.
  - *Done (2026-11-15):* core module `measure.ts`: `measureSnap` (pad and via centres first, then the
    nearest pad edge, then a trace centre line), `closestOnSegments` and `clearanceBetween` (edge-to-edge
    gap of two pads, traces, vias, pours or parts by their pads, on the layer where they come closest, with
    the closest points and the clearance they demand). Editor: Measure in the layout toolbar (Q): two
    clicks show the distance and Δx / Δy with their legs, snapping as above; in select mode two selected
    objects show a line between their closest edges with the gap and the clearance needed (red when too
    close). Tool `measure` (points, or two objects such as "R1.2"; a pad wins over a schematic pin of the
    same name). Tests: `measure.test.ts`. In the browser on a copy of the solar board: two clicks near
    U1's pads snap to their centres, 0.400 mm (the 0.4 mm pitch); two selected pads read 0.225 mm,
    0.200 mm needed.

- [x] **P6b. Drawing as in production tools (revision 0.6).** The owner's review of P6: drawing must work
  like EAGLE. References (manuals only, no source code): EAGLE help for WIRE, POLYGON, SET WIRE_BEND,
  MITER, SPLIT and DELETE; the KiCad 8 PCB Editor manual, "Working with zones".
  - *Bend styles* while drawing a pour, keep-out, board outline or silkscreen line, as EAGLE's
    `SET WIRE_BEND`: 0 horizontal then vertical, 1 horizontal then 45°, 2 straight (any angle), 3 45°
    then horizontal, 4 vertical then horizontal, 5 arc then horizontal, 6 horizontal then arc, 7
    freehand arc (tangent to the previous segment). The right mouse button steps to the next style,
    Shift + right button to the previous one, Ctrl + right button to the corresponding one (0 ↔ 4,
    1 ↔ 3, 5 ↔ 6); the current style shows next to the cursor.
  - *Dashed guides:* the segment being drawn and the closing line back to the first point are drawn
    dashed; placed segments solid; corners marked.
  - *Miter* as EAGLE's MITER: a radius applied to the corners of the 90° and 45° styles, positive =
    round (arc), negative = straight (chamfer); set in the drawing toolbar.
  - Closing as EAGLE and KiCad: a double-click, a click on the first point, or Enter; Backspace takes the
    last point back; Esc stops.
  - *Editing an outline afterwards* (pour, keep-out, board outline polygon): square handles on corners
    drag the corner; round handles on edge midpoints drag the edge (KiCad); Shift + drag on an edge handle
    inserts a corner there (EAGLE SPLIT); Alt + drag on an edge handle bends that edge into an arc
    through the pointer; Delete on a corner handle under the pointer removes the corner (EAGLE DELETE;
    not below three corners).
  - *Pour properties* in the form when a pour is drawn and in the inspector, with the names of both tools:
    net, layers, priority (KiCad priority / EAGLE rank), clearance (isolate), minimum width, pad
    connection (thermal / solid / none) and spoke width.
  - *Routing too* (owner, 2026-11-15: "for the board outline and for routing as well, with a preview of
    square, rounded or polygon"): the route tool gets corner modes after KiCad's interactive router
    (45°, 90°, 45° rounded, 90° rounded) plus free angle; the right mouse button steps through them as
    EAGLE's ROUTE does with the wire bend (Esc stops a route); `/` flips the posture; the preview shows
    the shape, and the walkaround keeps to the mode (only square paths in 90° mode). Rounded corners are
    arc traces of the net's width.
  - Each finished shape and each edit is one undo step; the agents' tools take the same shapes.
  - *Done (2026-11-15):* core module `drawBend.ts`: `bendPath` (styles 0–7 and the miter), `roundCorners`
    and `piecePoints`; `walkaround` takes `orthogonal` (four directions, square pulls). Draw tool: bend
    styles on the right button (Shift back, Ctrl the corresponding one) and in the Draw menu with the miter
    radius; placed pieces solid, the bend being drawn dashed, the closing line dashed and dim, the style
    next to the cursor; Backspace takes the last click back with its bend; silkscreen lines drawn the same
    way (one undo step per click). Editing: corner handles (square), edge handles (round) that move the edge,
    Shift + drag inserts a corner, Alt + drag bends the edge into an arc, Delete on a corner removes it (not
    below three); pours refilled in the same undo step. The pour form and `add_pour` take priority,
    clearance, minimum width, pad connection and spoke width. Route tool: corner modes 45°, 90°, 45°
    rounded, 90° rounded, free angle on the right button (pairs keep sharp corners); rounded corners
    become arc traces with a radius of four trace widths (at least 0.5 mm, less on short legs), an arc that
    would break clearance stays sharp. Tests: `drawBend.test.ts` (each style's shape, miter round and
    straight, rounded corners the short way round, shrinking on short legs, refusal), a square walkaround
    in `interactive.test.ts`. In the browser on a copy of the solar board: a pour drawn with bend 0 and a
    1 mm miter then bend 3, the form, the handles; U3-PA5 routed with 90° rounded corners: 5 traces, 2 of
    them arcs, connected, 0 DRC errors. Reviewed by the owner with screenshots before the commit.
    After the owner tried it ("where are the route options?"): the choices are also visible as option bars
    in the layout toolbar while a tool is on — Route: corner buttons, mode, width and via size (kept from
    one route to the next); Draw: bend style and miter — kept in step with the right button and the keys.
    Shortcuts (owner: "no shortcuts?"), after the KiCad 8 Actions reference: Ctrl+/ (Shift backwards)
    corner mode, `'` / `\` bigger / smaller via, Ctrl+Shift+K keep-out, Ctrl+Shift+P outline, Ctrl+Shift+L
    line, Ctrl+Shift+M measure, PgUp / PgDn / + layers, ` highlight the net under the cursor, Shift+Space
    45° while drawing, Ctrl+F1 or ? the list; and EAGLE's bend numbers 0–7 while drawing. Our own where the
    KiCad key is taken: Ctrl+Shift+F pour (Ctrl+Shift+Z is Redo), T text (the browser keeps Ctrl+Shift+T),
    K lock and L layer (as before). The list (`apps/web/src/ui/shortcuts.ts`) shows the source of each key;
    the Draw menu, the toolbar and the option bars show them in their tooltips.
    Backspace while routing takes the last placed segment(s) or via back and routing goes on from before it
    (KiCad); `/` says which way the posture now bends.
    Unrouting (owner: "how do I unroute a selected area, selected nets, all?"), after EAGLE's RIPUP and
    KiCad's Unroute Selected: core module `unroute.ts` (`unrouteOps` for the selection, nets, an area or
    all, with nets to keep and "keep the poured nets", i.e. with a pour or a `pourLayers` rule;
    `copperAttachedToParts` follows a part's copper up to other parts' pads); locked copper stays; pours
    refilled in the same undo step. Editor: Unroute ▾ (Selection U, Nets of the selection Shift+U, Area… a
    box that draws even from copper, All but the poured nets, All); tool `unroute`. Tests:
    `unroute.test.ts`. In the browser on a copy of the solar board: U on J3 took 16 traces, Shift+U its two
    nets, an area 16 traces, "all but the poured nets" 297 traces and 32 vias with GND kept and 0 DRC errors.
    Owner's findings while routing: Esc did nothing after a route option (corner, mode, width, via) had been
    picked, because the control kept the focus and the board keys were skipped; the route and draw bars now
    hand the focus back once used, and Esc on them still stops the route. Live ratsnest while routing (KiCad,
    EAGLE): `netIslands` in `connectivity.ts` gives a net's islands and which one a point touches; the router
    draws a line from the route's head to the nearest copper of the net not yet joined to it, and the board's
    ratsnest lines leaving the route's own copper give way to it. Test: `live-ratsnest.test.ts`.
    Unfill pours (owner: "how do I unpour?"), as KiCad's Unfill All Zones (Ctrl+B) and EAGLE's RIPUP @:
    Unpour button and Ctrl+B take the copper out of the selected pours, or of all, keeping their outlines and
    rules; edits do not refill unfilled pours, B fills them again. The left (agent) panel can be hidden for
    room (the rail's top button, the « in the agent header, Ctrl+\); the inspector button ◨ shows only when
    there is an inspector to hide. Checked in the browser on a copy of the solar board.
    Autoroute on the toolbar (owner: "where is the autoroute button?"), next to Unroute: runs the Board
    panel's autorouter, shows its progress on the status line, and becomes "Stop autoroute" while it runs.
    Refill, unfill and autoroute no longer report success when the change was refused (a view-only link).
    The layout toolbar as icons (owner: "all text gets confusing"): line icons drawn for this app in the
    rail's style (`apps/web/src/ui/toolIcons.ts`), the name first in each tooltip and as aria-label, ▾ on
    menus; the active layer stays text. Approved by the owner from a screenshot ("Keep them").
    Tool palette (owner: "a toolbar as in EAGLE or KiCad, symbols, not words"), after the KiCad 8 PCB
    Editor manual's right toolbar ("Placement and drawing operations"): a column of icons on the right of
    the board with Select and Route, the drawing tools (copper pour, keep-out, board outline as polygon or
    rectangle, silkscreen line, text, mounting hole, fiducial), Measure and Delete; the lit icon is the
    active tool. The Draw menu is gone (bend and miter stay in the drawing bar); the toolbar's Pour button
    became a paint bucket so it is not taken for drawing a pour. Approved from a screenshot ("Keep it").
    The schematic the same way, after the KiCad schematic editor's right toolbar: Select, Wire, Bus, Bus
    entry, Net label, Sub-sheet and Add a part in a palette on the right; Annotate, Frame, Export, Compact,
    Tidy wires, Update PCB and Update from PCB as icons on top (the drop-downs stay text). Approved from a
    screenshot ("Keep them").
    Quick tooltips (owner: "the tooltips take too long"): the browser's `title` tooltip waits about a
    second and cannot be changed, so `apps/web/src/ui/tooltip.ts` shows the same text after 150 ms (at once
    when moving on from one tooltip to the next), beside the side palettes and below other controls.
    Rail labels (owner: "add small labels under the rail icons"): each icon of the left rail has its short
    name under it (Panel, Project, Parts, Board, Layers, Objects, Rules, Review, Comments, History, Help);
    the rail is 52 px wide and the flyout and the toolbar row moved right to match.
- [x] **P17. Copper coloured by net (revision 0.6).** References: KiCad 8 manual (Appearance panel, net and
  net class colours, net display option "All" / "Ratsnest" / "None"), Pulsonix help (Colours > Nets,
  "Use Own Colour", apply to a net class; Pulsonix shares its lineage with Easy-PC, which the owner
  named).
  - A colour per net and per signal class (P16 classes); a net's own colour wins over its class.
  - Display mode: *layer colours* (as now), *net colours* (tracks, vias, pads and pours of a coloured net
    in its colour, the other layers dimmed so the sides stay apart), *ratsnest only*.
  - "Colour every net": a palette of easily told apart colours for every net without one (ground and
    power keep their class colour).
  - Saved in the project; a tool `set_net_color` for agents; a Nets list in the Layers panel to set them.
  - *Done (2026-11-15):* core module `netColors.ts` (a net's `color` property, class colours in the meta
    `netClassColors` with ground `#8c96a3` and power `#ff7043` by default, mode in the meta
    `netColorMode`, default "ratsnest" as KiCad; a 16-colour palette without the shades that vanish on a
    dark board). The editor draws each coloured net's copper right above its layer in its colour (the
    active layer at 92 %, the others at 45 %) and its ratsnest lines in its colour; rebuilt shortly after
    edits so drags stay quick. Layers panel: Net colours (mode, "Colour every net", class colours, one
    colour picker per net). Tool `set_net_color` (net, class, colour or "none", mode, auto). Tests:
    `netColors.test.ts`. In the browser on a copy of the solar board: 43 nets coloured, power orange,
    ground grey, B.Cu dimmed. Reviewed by the owner with a screenshot before the commit.

**PM1 done when:** every item above is checked.

### Milestone PM2 — automatic placement and routing that finish real boards

*Detailed in version 0.3 after a study of `core/autoroute.ts`, `core/autoplace.ts`, `core/lengths.ts` and
`apps/web/src/ui/board.ts` at v0.0.3; see [PM2 study notes](#pm2-study-notes) for what was found.*

**Order inside PM2:** P8a → P8b → P8c → P8d → P8e → P16 → P8f → P8g → P9 → P10 → P11 (P16 comes before
P8f because the router's costs per net come from the signal classes). Each sub-item is its own
commit (or small series) with its own tests, and the benchmark table is updated after every sub-item that
can change the figures, so a regression is seen at the step that caused it.

**Dependencies on PM1 (the milestone order was swapped in 0.2):** PM2 items use only data that exists
today. Locking uses the existing `locked` property (already honoured by the autoplacer) on parts, traces
and vias, with no UI; the lock UI stays in P5. Keep-out areas do not exist yet: the router and placer get
a hook for them, and the acceptance check that they are respected moves to P6. The interactive parts of
P9 and P10 (shoving and pair routing while routing by hand) move to PM1 next to P4, which they need.

- [x] **P8a. Benchmark and test harness.**
  - `apps/cli/bench/autoroute.ts` reads a project folder (snapshot plus `log.jsonl`) as well as a single
    `.hpcb`, so the figures are for the board as it is, not as of the last snapshot; it records the reason
    of every failure, including `time limit`.
  - Baselines for both benchmark boards measured on v0.0.3 on the owner's machine and written into the
    table below before P8b starts.
  - Small synthetic boards committed as test fixtures (a 0.4 mm QFN fan-out, a narrow channel with more
    nets than tracks on one layer, a two-layer crossing that needs a via, an off-grid connector), with
    Vitest checks for routed count and 0 DRC errors. These run in `pnpm test`; the benchmark boards do not
    (they are not in the repository).
  - The stated time limit and the code agree (today the comment says 20 s, the code uses 30 s).
  - *Progress:* harness, fixtures and log replay done (`packages/tools/src/routeBench.ts`,
    `packages/tools/test/autoroute-fixtures.test.ts`, `apps/cli/bench/autoroute.ts --fixtures`); known gaps
    are recorded as `it.fails` tests that flip when an item fixes them. The baselines of the two
    benchmark boards are measured on copies of the owner's boards in the "Hardware Project" folder (below). Fixture
    baselines on v0.0.3:
    | Fixture | Routed | Vias | Length | Sharp corners (≥ 90°) | Bends / connection | Failure reason |
    |---|---|---|---|---|---|---|
    | qfn-escape (0.5 mm QFN-24 + 0.5 mm supply net) | 0 / 8 | 0 | 0 mm | 0 | 0 | no free path × 8 |
    | reversed-bus (2 × 8-pin header, reversed) | 8 / 8 | 2 | 211.6 mm | 6 | 5.25 | — |
    | off-grid (4 resistors off grid, one at 45°) | 4 / 4 | 0 | 48.5 mm | 6 | 3 | — |

    On qfn-escape, routing only the signal nets gives 2 / 6, and all nets at 0.2 mm give 4 / 8: the shared
    clearance zone is the main blocker (P8b), the rest is pin escape (P8c, P8f).

    *First real-board run (2026-11-12, after P8e):* the owner's RGB Sleep Lamp, revision 6 (KiCad 10.0.7,
    2 layers, 60 parts, 38 nets, 46 vias, 5 pours, DRC clean in KiCad), run on a copy with
    `bench/autoroute.ts --kicad-rules`, which applies the `.kicad_pro` net classes (Default 0.3 / 0.3 mm,
    via 1.2 / 0.8 mm; VIN_BUCK and the buck switching node in their own class) and the 0.35 mm
    copper-to-edge clearance, since the importer does not bring them over yet. It imports with 0 ratsnest
    and 0 DRC errors. Traces and vias of every net without a pour are ripped up (380 items), the 4 poured
    power nets stay.
    | Router | Routed | Vias | Length | Time |
    |---|---|---|---|---|
    | Hand routing (same nets) | 59 / 59 | 38 | 901 mm | — |
    | v0.0.3 | 33 / 59 | 6 | 244 mm | 30 s (time limit) |
    | P8e + edge fix | 59 / 59 | 51 | 1037 mm | 10.6 s |

    The run found a board-edge bug, fixed with it: the router kept the trace *centre* 0.3 mm from the edge
    instead of the copper edge plus `boardEdgeClearance`; it now keeps a per-cell distance to the outline
    and cutouts. After routing, DRC shows 4 shorts between F.Cu pours, which appear on refill without any
    routing (pour priority, P6), none from the router; 1 corner of 90° is left. Still poor, for P8f: long
    detours along the board edge on B.Cu, 13 more vias and 15 % more length than the hand routing.
    `bench/compare.ts` draws the hand and the routed copper side by side (`--save` writes both boards).

    *Solar MPPT board (2026-11-14, with the owner's leave):* revision 4 (`solar-mppt-6v-lfp1s/r4-layout`,
    2 layers, 54 parts, 43 nets, a 0.4 mm VQFN-29 charger, an SOIC-20W, 43 vias, 2 GND pours), run on a
    copy in the scratchpad with `--kicad-rules` (one Default class: 0.2 mm track and clearance, 0.6 mm via,
    0.5 mm copper to edge). It imports with 0 ratsnest and 0 DRC errors; 329 items of the unpoured nets are
    ripped up, 76 connections. v0.0.3 measured in a temporary worktree of tag `v0.0.3` with the same steps:
    | Router | Routed | Vias | Length | DRC errors | Time |
    |---|---|---|---|---|---|
    | Hand routing (same nets) | 76 / 76 | 32 | 568 mm | 0 | — |
    | v0.0.3 | 45 / 76 (59 %) | 15 | 266 mm | 0 | 14.5 s |
    | P11 head, before the fixes below | 48 / 76 | 9 | 268 mm | 0 | 0.8 s |
    | P11 head + fixes | **76 / 76** | 45 | 521 mm | 0 | 5.6 s (+ check 0.6 s) |
    | the same with signal classes (`--classify`) | 76 / 76 | 40 | 493 mm | 0 | 7.5 s |
    The run found three router faults, fixed with it:
    - every connection at the VQFN's 0.2 mm pads was refused ("pad is narrower than the minimum trace
      width", 28 connections): the pad's width, taken from its outline polygon, measured 0.19999… and was
      rounded *down* to 0.199, under the 0.2 mm minimum; it is now rounded to the micrometre;
    - four pads are KiCad `custom` pads (a 0.7 × 0.2 mm polygon on a 0.15 mm anchor) that the importer reads
      as their anchor only, so they really were narrower than the minimum; a pad narrower than the minimum
      trace width is now entered at the minimum width (as KiCad allows), not refused; clearance is still
      checked. (Reading custom pad primitives is for the KiCad importer, outside the PM2 list.)
    - a route that ended on a fanout stub's end was left 0.21 mm off the copper (BAT_CHG): the route that
      took the stub in had its corner at the stub's end cut by its own 45° smoothing, and the stub was then
      not written, as that route "held" it. A route now holds a stub only if it still reaches its end;
      otherwise the stub is written too. Tests: `narrow-pads.test.ts` (a pad exactly as wide as the minimum,
      which fails on the old code, and a narrower one).
    Not like the hand routing: the hand layout runs the power paths 0.5 – 0.8 mm wide (tracks set one by
    one in KiCad); the project's only net class is 0.2 mm, and the signal classes widen a net only from a
    current given on it or its pins, which this board does not have, so every autorouted trace is 0.2 mm.
    That wants currents on the power nets (P16, the owner's review), or a wider net class in the project.
    Picture: `samples/solar.html`.
- [x] **P8b. Per-net clearance (clearance field).**
  - The obstacle grid stores, per layer and cell, the distance to the nearest copper and the nearest copper
    of a *different* net than that one (a two-label distance transform, computed once and updated when a
    route is added or removed), plus that copper's own clearance.
  - A cell is usable for net *n* with width *w* when the distance to the nearest foreign copper is at least
    *w*/2 + max(clearance of *n*, clearance of the foreign copper). The single shared halo (widest trace
    plus largest clearance of all routed nets) is removed.
  - Via legality uses the same field with the via radius. The existing neck-down on narrow pads stays.
  - Test: two signal nets of 0.15 mm leave a 0.4 mm QFN between pads even when a 0.5 mm power net is
    routed on the same board (fails on v0.0.3).
  - *Done:* fixture `qfn-fine` (0.4 mm QFN-24, 0.15 mm signals and clearances, 0.5 mm supply): v0.0.3
    4 / 8 → 8 / 8, 0 DRC errors. `qfn-escape` (0.5 mm QFN, default rules): 0 / 8 → 4 / 8; the other 4
    route with a 0.05 mm grid, so what is left there is grid alignment at the pads (P8c). Pads narrower
    than the trace now get a neck-down zone (the pad grown by half the width plus the clearance) that
    the search checks at the neck width; segments touching it are emitted at that width. Run time on
    `reversed-bus` went from 1.7 s to 2.4 s (the distance field is heavier than the old halo); P8d / P8g
    look at speed again. The benchmark boards are still to be measured.
- [x] **P8c. Route per net, to any copper of the net.**
  - A net is routed as a set of connected copper groups (pads, traces, vias already on the board): the
    search starts from every cell of one group and ends on any cell of another, until the net is one group.
    This replaces routing each ratsnest line to its fixed end point.
  - Off-grid pads are entered with a short exact segment from the nearest legal grid cell; the entry is
    checked against the real geometry.
  - *Done:* a connection starts from every cell of the copper group at one end (flooded on the grid and
    checked against the real copper with the connectivity rules) and ends on any cell of the group at
    the other end; connections already joined by copper laid earlier in the run are counted as routed.
    Pad entries are exact 0° / 45° / 90° runs out of the pad with at most one 45° or straight jog onto the
    grid, each piece checked against the real copper. Fixtures: `qfn-escape` 4 / 8 → 8 / 8; `off-grid`
    off-angle stubs 6 → 0 (a new test keeps every autorouted segment on the 45° directions); new `tee`
    fixture, the third pad joins the routed trace beside it: 17.8 mm → 6.8 mm. The cell tests are memoised
    per connection (`reversed-bus` 3.2 s → 1.9 s). Note: the collaboration test "keeps two editors in step
    under concurrent edits" (`apps/server/test/sync.test.ts`, a fixed 10 s window) fails now and then when
    the whole suite runs, more often with the added routing tests; it passes on its own. Outside the PM2
    files, so left for the owner.
- [x] **P8d. Rip-up and retry by negotiated congestion.**
  - Method: negotiated congestion routing as published by McMurchie and Ebeling (PathFinder, 1995),
    written from the paper. All nets are routed with cells allowed to be shared; shared cells get a present
    cost that rises each round and a history cost that accumulates; nets are ripped up and re-routed until
    no cell is shared or the round limit (default 30) or time limit is reached.
  - Nets that still share cells after the last round are ripped up one by one (least important first)
    until the result is legal; they are reported as unrouted with the reason `congestion`.
  - Locked traces and vias are fixed obstacles and are never ripped up.
  - The time limit stops between rounds and keeps the best legal result found so far.
  - *Done:* routes laid by the run are kept apart from the fixed copper (capsules in spatial buckets),
    so they can be ripped up. A connection that finds no free room is routed again with the routes of
    other nets allowed in its way at a price that rises each round, plus a history cost on cells fought
    over; the routes it crosses (checked exactly, segment against segment) are ripped up and wait for
    the next round, and routes that end on a ripped route go with it. Every committed route is legal,
    so a run stopped by the round or time limit leaves a legal board; what is left is reported as
    `congestion` or `time limit`. Copper on the board before the run is never moved. The `autoroute`
    tool takes `layers` and `rounds`. New fixture `channel` (one layer, net A blocks net B): 1 / 2
    without rip-up, 2 / 2 with it, 0 DRC errors. `reversed-bus` 1.9 s → 2.3 s. The benchmark boards are
    still to be measured.
- [x] **P8e. Clean traces and corner styles (human-like routing).**
  - *Owner's finding (2026-11-12):* routed traces still bend sharply. Today the search may turn by 45°,
    90° or 135° at one cell for the same small cost (0.1), so right-angle and acute corners come out of it.
  - *Owner's revision (0.4):* the corner style is a choice, as layout editors commonly offer (behaviour
    observed as a user; nothing copied). New rule `cornerStyle`, settable for the board, per net or per
    signal class (P16):
    | `cornerStyle` | Result |
    |---|---|
    | `45` (default) | Every turn is at most 45°; a change of 90° is two 45° turns with a straight piece of at least `cornerSetback` between them. |
    | `arc` | Every turn is a tangent arc whose straight cut-back is `cornerSetback` (for RF and fast signals). |
    | `90` | Right angles are allowed as they come (orthogonal style). |
    In every style an acute corner (sharper than 90°) is never made. `cornerSetback` defaults to 2 × the
    trace width.
  - The search knows the direction it came from: acute turns are not allowed, and a turn costs more the
    larger it is (with `90`, right angles cost little).
  - Finished paths are smoothed against the real copper, in 0° / 45° / 90° directions only: grid stair
    steps become straight and 45° runs, needless bends are removed, and every new piece is checked
    against the obstacles before it replaces the old ones.
  - A final corner pass by style: `45` chamfers every remaining corner of 90° with a 45° piece; `arc`
    replaces every corner with an arc. If the full setback does not fit the clearance, a shorter one is
    tried; a corner that cannot be softened at all is left and counted (reported by the benchmark).
  - Pad entry as a person would draw it: the trace leaves a pad straight, preferably along the pad's long
    axis, and never meets a pad edge at an acute angle.
  - Acceptance on the fixtures (and the benchmark boards when measured): with `45`, 0 corners of 90° or
    sharper; with `arc`, every bend of autorouted copper is an arc; with `90`, no corner sharper than 90°;
    in all styles no autorouted segment off the 45° directions and no two consecutive collinear segments,
    and the bends per routed connection lower than at P8d.
  - Method sources: direction-aware A* and octilinear (45°) routing as described in the published
    gridless and shape-based routing literature (e.g. Schiele et al., "A gridless router for industrial
    design rules", DAC 1990). Fully topological "rubber-band" routing (Dayan, UCSC thesis 1997; the SURF
    system by Staepelaere, Jue, Dayan and Dai), which gives the most hand-drawn look, is a rewrite of the
    router and stays out of PM2; it is noted for a later agreement.
  - *Done:* the search keeps the direction of the last step (acute turns refused, 90° turns cost a little
    more than 45°) and now expands each state once (a closed set: the search had been expanding stale
    heap entries again and again; `reversed-bus` 2.3 s → 0.36 s). Paths are smoothed into long 0° / 45° /
    90° runs; the corner pass chamfers (`45`) or rounds (`arc`, trace `mid` point) corners, shortens the
    setback when it does not fit, turns a short Z jog into one 45° piece, and drops a short end piece
    that only joins a grid cell already inside the net's pad to the pad's centre. Pad entries prefer the
    pad's long axis. Rules `cornerStyle` and `cornerSetback`; option `cornerStyle` for the whole run.
    Fixtures, style `45`: sharp corners 0 on all six (P8d: 15 in all), acute, off-angle and collinear 0;
    style `arc`: every bend an arc; style `90`: no acute corner; all routed with 0 DRC errors in every
    style. Bends per connection vs P8d: qfn-escape 3.75 → 2.5, qfn-fine 3 → 2.38, reversed-bus 6 → 4.5,
    off-grid 2.5 → 1.75, tee 2.33 → 1.67, channel 3 → 3 (equal). The benchmark boards are still to be
    measured.
- [x] **P16. Signal classes from pins (pin metadata that drives the layout rules).** — `0b003f2`
  - *Owner's request (2026-11-12):* a part should carry, per pin, what that pin needs (for example high
    frequency, so the high-frequency routing rules apply; a signal, so the signal rules apply), and the
    layout should follow it.
  - Today: pins carry `pinType` (the electrical type used by ERC) and nets get a `netClass` of `power` or
    `ground` guessed from the net name only; the default rules have one entry for each of those classes.
  - New pin property `signal` (on schematic pins and footprint pads), one of: `power`, `ground`,
    `high-current`, `high-voltage`, `switching` (noisy node such as a converter's SW / LX pin),
    `high-speed`, `diff-pair`, `clock`, `rf`, `analog`, `sensitive` (feedback, crystal, reference),
    `general` (default). Optional parameters: frequency or rise time, target impedance, current (A),
    voltage (V), pair partner, length group, and an interface preset (`usb2`, `ethernet`, `lvds`, …)
    that fills impedance and skew limits for P10.
  - Where it comes from, in this order: set by hand or by an agent (new tool `set_pin_signal`, also for a
    whole part); written in a symbol or footprint made by the symbol editor or footprint generator from a
    datasheet; otherwise guessed from pin and net names (`USB_D+/-`, `*_P/_N`, `CLK`, `XTAL`, `RF`, `ANT`,
    `SW`, `LX`, `FB`, `VREF` …) and from the part (crystal, inductor of a converter). Guesses are shown as
    guesses and can be overruled.
  - A net gets the strictest class of its pins (with the parameters), computed by a new core module, not
    stored by the netlist sync, so the schematic work's files are not changed. The net's class is shown in
    the Board panel and in `net_lengths` / `project_status`, and can be set by hand on the net.
  - Default rules per class, written as ordinary rules with selectors (`net[signal=rf]` …), so the owner can
    change them: for example `high-speed` / `rf` → width from the stackup for the target impedance (the
    impedance calculator exists), few or no vias, `cornerStyle: arc` for `rf`; `high-current` → width from
    the current (IPC-2221 estimate); `high-voltage` → clearance from the voltage (IPC-2221 table);
    `switching` → short and wide, kept away from `analog` / `sensitive` nets; `clock` / `diff-pair` →
    length matching (P10); `high-speed`, `rf`, `clock` → spacing to other nets of about 3 × the height to
    the reference plane, kept over a solid plane and on one layer per interface where possible.
  - The autorouter (P8f), the autoplacer (P11: e.g. crystals next to their IC, switching loops tight) and
    DRC (PM3) read these rules; nothing in this item routes by itself.
  - Acceptance: on the benchmark boards every net has a class (by hand, from parts or guessed) that the
    owner reviews once; a test board with one net of each class gets the expected width, clearance, via
    cost and corner style from the defaults; changing a rule changes what the router does.
  - Editing the `signal` property in the symbol editor and the footprint generator UI waits until the
    schematic agreement's S17 / S18 are merged (those files belong to that work); until then it is set
    with the tool, the inspector of a pad on the board, or the net.
  - *Progress (2026-11-13), first part:* done: core module `signal.ts` (`netSignals`): the twelve classes
    in order of strictness, a pin's `signal` from the board pad or the schematic pin, and guesses from pin
    names (via the schematic pin of the same designator and number), net names (without the sheet path),
    pair partners (the `net_lengths` pairing: X_P / X_N, X+ / X-, DP / DM), crystals (designator Y / X or
    "crystal" / "XTAL" in the value; a frequency alone is not enough, since timing resistors carry one) and
    a converter's inductor whose other end is a supply. KiCad's one-pad `unconnected-(…)` nets are not
    guessed. A net takes its strictest pin class; a pin set by hand beats any guess; a class set on the net
    (`signalSource` absent or `net`) beats its pins and is never overwritten. New tools `classify_nets`
    (lists class, source and reason per net for review; `apply=true` writes `signal` and `signalSource`
    onto the nets) and `set_pin_signal` (a part, a pin, or a net with `net=true`; sets both the board pad
    and the schematic pin through ordinary ops, no schematic file changed). `net_lengths` shows each net's
    class. Default rulesets per class appended to `defaults.ts` (the one file outside the PM2 list this
    needed, as the item asks for default rules): power / ground as before, `high-current` 1 mm width and
    0.8 / 0.4 mm vias, `high-voltage` 0.6 mm clearance, `switching` 0.6 mm width and via cost 8 mm, `clock`
    0.3 mm clearance, via cost 8 mm and plane-gap cost 1, `high-speed` 0.3 mm, 10 mm and 2, `diff-pair`
    10 mm and 2, `rf` 0.5 mm, 20 mm, 3 and `cornerStyle: arc`, `analog` / `sensitive` 0.3 mm clearance.
    The router already reads every one of these rules per net, so nothing changed in `autoroute.ts`.
    Benchmark flag `--classify` applies the classes before routing.
  - Measured: the RGB lamp is guessed as 4 power, 1 ground, 1 switching (the buck's SW node, from U3's
    SW pin), 3 sensitive (FB, COMP, FREQ of the buck controller) and 1 analog (ADC), 28 general; with the
    classes applied it routes exactly as without (59/59, 35 vias, 882.4 mm). The mcu fixture has no
    hints in its names and stays general. Tests (`signal.test.ts`): the guesses on a board with one net of
    each kind; the rules each class gets once applied; a pin set by hand and a net set by hand winning;
    an RF class on two bus nets giving arc corners with no DRC errors.
  - *Dropped:* a via cost on `analog` (6 mm) and `sensitive` (8 mm) nets. On the RGB lamp it took the ADC
    net from 3 vias to 1, but the nets around it lost their paths: 51 vias and 1048 mm in all (UART_TX
    54 → 178 mm, GPIO15 30 → 148 mm), the same for any value from 5 to 8 mm, and routing those classes
    first (`autoPlacePriority`) gave 48 vias and 1090 mm. This is the rip-up instability noted for the mcu
    bus: a small change on a few nets moves many others. The classes that keep a via cost (clock,
    high-speed, diff-pair, rf, switching) do not occur on the RGB lamp; their effect on a real board is
    still to be measured, after the negotiation is reworked.
  - *Progress (2026-11-13), second part:* current and voltage. `set_pin_signal` takes `current` (A) and
    `voltage` (V) for a part, a pin or a net (`signalCurrent` / `signalVoltage`; 0 removes). A net takes
    the largest of its pins and its own; from 1 A it is at least `high-current`, from 50 V at least
    `high-voltage` (our own thresholds). `classify_nets apply=true` (now `planSignalClasses` in core)
    also writes the net's own `traceWidth` from the current (IPC-2221 chart fit for outer layers, 10 °C
    rise, the outer copper thickness from the stackup, rounded up to 0.05 mm: 1 A → 0.35 mm, 3 A →
    1.4 mm on 1 oz) and `keepOut` from the voltage (IPC-2221 spacing, uncoated outer layer: ≤ 30 V
    0.1 mm, ≤ 150 V 0.6 mm, ≤ 300 V 1.25 mm, ≤ 500 V 2.5 mm, then 0.005 mm/V). Rules written this way
    are listed in the net's `signalRules`, so a later run changes or removes them; a `traceWidth` /
    `keepOut` set by hand, on the net or by a project ruleset that matches it, is kept and reported
    under `kept`. Three more tests; the RGB lamp is unchanged (no currents or voltages given yet).
  - *Progress (2026-11-13), third part:* impedance. `set_pin_signal` takes `impedance` (Ω, single-ended,
    `signalImpedance`); a net takes the smallest given and is at least `high-speed`. `classify_nets`
    sets the net's `traceWidth` for it on the stackup's outer layer with the existing calculator
    (`lineGeometry`, `widthForImpedance`); the impedance width wins over a current width, and the result
    says so (`note`) when the current would need more, when the target cannot be reached, or when the
    width is over 1.5 mm (50 Ω needs 2.66 mm on a 1.6 mm two-layer board, 1.21 mm on 0.8 mm, 0.50 mm
    on 0.4 mm). One width per net, from the outer layer: an inner layer of a four-layer board would need
    its own width (a per-layer width rule does not exist yet). Differential impedance stays with P10.
  - *Progress (2026-11-13), fourth part:* the Board panel has a "Signal classes" section: the count per
    class, every net that is not general with its class (italic when guessed, dim while not applied, the
    reason and any current / voltage / impedance in the row), a select to set the class by hand ("auto"
    returns it to the pins and guesses), and a button that applies the classes (with the same computed
    widths and clearances as `classify_nets`; notes and kept rules go to the status line). Checked in
    the browser on the RGB lamp: 10 classes listed, applied in one undoable step, a hand-set class
    shown as such. Fixed on the way: the panel's lists (`len-list`, also the routed lengths) shrank to
    zero height inside the panel's flex column, so the lengths list had never shown; they no longer
    shrink (inline style in `board.ts`, `styles.css` left alone).
  - *Progress (2026-11-13), fifth part:* spacing between classes. New rule `classClearance` (keepout
    syntax, e.g. `analog(1mm) sensitive(1mm)`; hyphenated classes are written without the hyphen,
    `highspeed`), added at the end of `ruleDefs.ts`; the `switching` default sets
    `analog(1mm) sensitive(1mm)`. The router keeps the larger of the two nets' values between their
    traces and vias: in the search against the routes of this run, when a piece is placed or tidied,
    in the fanout stubs, and in the proximity cost. Pads are left out (two neighbouring header pins of a
    switching and a sensitive net could never be routed otherwise), and copper that was on the board
    before routing keeps the ordinary clearance (the distance field has no room for a per-pair value);
    DRC does not check it yet (PM3). Test: on the bus fixture with a switching net between an analog
    and a sensitive one and 2 mm asked, both neighbours stay at least 2 mm away (1.55 mm without the
    rule), with no DRC errors. On the RGB lamp, with classes applied, the buck's switch node now keeps
    1 mm from FB / COMP / FREQ: 59/59, 35 vias, 881.9 mm (882.4 mm without).
  - *Progress (2026-11-13), sixth part:* the remaining parameters. `set_pin_signal` takes `frequency`
    (MHz; from 50 MHz the net is at least `high-speed`) and `interface` (presets `usb2`, `usb3`,
    `ethernet`, `lvds`, `hdmi`, `mipi`, `pcie`, `can`, `rs485` with the differential impedance design
    guides commonly give: 90, 90, 100, 100, 100, 100, 85, 120, 120 Ω; the part's datasheet decides). An
    interface makes the net a `diff-pair` and carries its `diffImpedance` for P10's pair width and gap.
    For a net (`net=true`) also `pair` (net property `pairWith`, set on both nets; it beats the name
    pairing, and "" removes it from both) and `length_group` (the existing `lengthGroup`). `netSignals`
    returns frequency, interface, diffImpedance and lengthGroup; the Board panel row shows them with
    the partner. One more test. Skew limits per interface are left to P10, which owns pair tuning.
  - *Progress (2026-11-13), seventh part:* `project_status` (outside the PM2 list; changed with the
    owner's permission, in chat: "Ya, ubah") lists `signalClasses`: the count per class, each net that
    is not general with its class and source, and how many classes are not written onto the nets yet,
    with a hint to review and apply them. One more test.
  - *Progress (2026-11-14), eighth part:* editing in the symbol editor and the footprint generator, now
    that the schematic agreement's S17 / S18 are merged. The symbol editor's pin table has a **Signal**
    column (auto or one of the twelve classes); the class is stored on the part's pins and on every
    placed pin, and Edit symbol shows it again; `create_symbol` takes `signal` per pin in `pin_list`.
    The footprint generator has **Pad signals** (`1=rf 2=ground`), stored on the generated pads and kept
    in its parameters for editing; `create_footprint` takes `padSignals`. A class set this way counts as
    set on the pin (source `pin`) and beats a guess from the names. Tests
    (`signal-editors.test.ts`): a symbol's pin classes reaching the board and coming back into the
    editor, a refused unknown class, a generated pad's class beating the net name's guess. Browser check:
    the Signal column with its 13 choices, and a footprint saved with pad 1 rf and pad 2 ground.
  - *Owner's review (2026-11-14, in chat: "Yes, apply them"):* the RGB sleep lamp's guesses accepted as
    they are (3 power, ground, the buck's SW node switching, its FB sensitive, ADC analog, 28 general).
    The solar MPPT board's guesses (VBUS, VLOGIC power; GND; SW1 / SW2 switching) completed by hand:
    PV_IN, PMID, REGN, BAT_CHG, SYS and BAT power, TS (the NTC input) and BATP (battery sense) sensitive.
    The review is kept in `apps/cli/bench/classes.json` (the boards themselves are not changed) and the
    bench applies it with `--classify`. Measured on copies, classes applied: solar MPPT (`--kicad-rules`)
    76 / 76 routed, 39 vias, 484 mm, 0 DRC errors (guesses only: 40 vias, 493 mm); RGB sleep lamp (its
    project as it is now, 112 logged changes replayed) 72 / 72 routed, 39 vias, 938 mm, 0 DRC errors.
- [x] **P8f. Layer directions, fanout and cost tuning.**
  - *Owner's reference (2026-11-12): perpendicular (orthogonal) routing* — on a two-layer board the top
    layer runs horizontal and the bottom layer vertical, joined by vias where a net changes direction; on
    more layers the signal layers alternate. New rule `routeDirection` per copper layer (`horizontal`,
    `vertical`, `any`), defaulting to that pattern from the stackup. Moving against a layer's direction
    costs several times more than along it, and is only used for short pieces (pad entries, the 45°
    joints of P8e); a long run against the direction is changed to a via and a run on the other layer.
  - **Fanout first.** For dense parts (BGA, QFN / QFP with fine pitch, connectors with many pins) the
    router first escapes every pin: a short 45° stub (a "dog-bone") from the pad to a via just outside
    the pad row, or a straight run out of the row, all in one regular pattern under or around the part;
    the main routing then starts from those escape points. Vias never sit in or touch a pad (as today),
    except vias of a large pad's own net inside it (thermal vias in an exposed pad).
  - **Reference plane.** A cost for running over a gap in the pour or plane on the neighbouring layer
    (a split), and a stronger one for `high-speed`, `rf` and `diff-pair` nets (P16), so their return
    current has a solid path; nets of one interface keep to one layer where they can.
  - A cost for running next to other nets' copper (stronger for long parallel runs), a via cost from the
    net's rules.
  - Net order by difficulty: nets with fine-pitch pads and long nets first; the existing
    `autoPlacePriority` rule ("placed or routed first", unused today) overrides it.
  - Neighbouring nets that leave one part side by side (a bus, a row of pins) are routed as a bundle
    where possible: a small bonus for running parallel to the previous net of the bundle at its spacing,
    as a person would draw them.
  - The signal classes of P16 set the costs per net: e.g. a high via cost and arc corners for RF, extra
    spacing from switching nodes for analog and sensitive nets, impedance width for high-speed nets.
  - The weights are options of the `autoroute` tool and the CLI, so the owner can try values.
  - *Progress (2026-11-12), first part:* done: rule `routeDirection` (`alternate` = top horizontal, next
    vertical …, `alternate-v`, `any`; layers are not nodes, so the rule gives the pattern over the stackup
    and the tool option `directions` sets single layers), a step against the direction costs
    `direction_cost` (default 1.5) times more, a 45° step half as much extra; rule `viaCost` (a length of
    trace, default 4 mm, so the price no longer shrinks with the grid; it was 12 grid steps = 1.2 mm on a
    0.1 mm grid); `proximity_cost` (default 0.3 per step right next to other nets' copper, fading out one
    trace pitch away); `autoPlacePriority` routes first; `order=difficulty` (fine-pitch pads, then long
    connections) as an option. All are `autoroute` arguments and `bench/autoroute.ts --opt key=value`;
    the benchmark also reports the share of length against the layer directions.
    Measured on the RGB lamp copy (P8a), the defaults chosen from about 20 runs: shortest-first beat
    difficulty order on every pair (e.g. 35 vs 49 vias), a 4 mm via cost cut vias by a quarter, direction
    cost 2 or more cost length and vias (55–89 vias), 1.5 kept them at the hand-routing level. Results
    swing about ±10 % between nearby weights. With the defaults: 59 / 59 routed, **35 vias, 883 mm**
    (hand routing 38 vias, 901 mm; P8e 51 vias, 1037 mm), 0 DRC errors from routing, 2 corners of 90°
    left, 44 % of the length against the layer directions (the hand routing: 54 %), 22 s (P8e: 10.6 s;
    proximity and the dearer vias make the search wider, P8g moves it off the UI thread).
    The runs found three bugs, fixed here, where the router counted a connection as made that the
    ratsnest still showed open: (1) its grid flood joined copper of two layers wherever both lay over one
    another (an SMD pad over a bottom trace), (2) it joined copper that only touches (a trace grazing a
    pad's edge), while the connectivity check needs a trace end in the pad or the trace over its centre,
    (3) a route ending in a via on another route did not record that it rests on it, so ripping that
    route left it dangling. The flood is replaced by islands built with the connectivity check's own
    rules; fixture `graze` reproduces (2). Also: route ends never sit on a pad's very edge.
    The long B.Cu runs round the left board edge are still there, though shorter in total than the hand
    routing.
  - *Progress (2026-11-13), fanout:* done for SMD parts with a row of elongated pads: a part with 8 or more
    SMD pads on a layer and pad centres closer than 0.85 mm is dense; each of its pads with a connection
    leaving the part gets a straight stub from the pad centre along the pad's long axis, out of the row by
    max(0.4 mm, 1.5 × (width + clearance)), its end on a grid line. The stubs are laid as fixed copper of
    their net before routing (so other nets keep clear of the escapes), and a connection at such a pad
    starts or ends at the stub's end, carrying on straight or at 45° (never a 90° turn onto the stub); the
    first route there takes the stub in as its first piece, so the corner styles apply to it. A stub with
    no room is not laid, and a connection that cannot leave a stub's end starts from the pad as before.
    Option `fanout` (default on), the report counts `fanouts`. On the QFN fixtures every pin now leaves
    its row straight (before: hooks into the side of a pad, 45° runs across the pad ends, GND run under
    the part); a test checks it. The RGB lamp has no fine-pitch part, so its figures are unchanged.
    Not done: BGA dog-bones (square pads, a via per ball between the balls), regular fan patterns
    (alternating stub lengths, vias placed in a ring), and a run on a real board with a QFN / QFP (the
    solar-mppt board, P8a, waits for the owner's leave).
  - *Progress (2026-11-13), reference plane:* done: rule `planeGapCost` (per net) and option
    `plane_gap_cost`: a cost per grid step where the trace has no pour under it on a neighbouring copper
    layer (the pours as filled before routing), or where a trace laid by this run on that layer cuts the
    pour. The benchmark reports `offPlane`, the share of autorouted length with no pour on a neighbouring
    layer after refilling. Fixture `plane-slot` (a GND pour on B.Cu slotted by a trace right under the
    straight line of a signal): with cost 0.5 or more the signal moves off the slot, 59 % → 5 % of its
    length off the plane, for 0.2 mm more copper; a test checks the option and the rule.
    On the RGB lamp copy it did not help: off-plane share 0.389 without the cost, 0.37–0.48 with it
    (0.25–2, and two other forms tried: only traces on the other layer as gaps, or a cost for cutting a
    pour on the trace's own layer), always with more vias (38–50) and length (+10–20 %). The board pours
    four nets on F.Cu and GND on B.Cu, and both layers carry signals, so what decides the plane is how the
    B.Cu routes split the GND pour (islands removed on refill), which a cost per cell does not see.
    So the default is 0 (off); the rule is there for nets that need it, which P16's classes (high-speed,
    RF, diff-pair) will set. A whole-plane view (keep one layer for the plane, count the pour islands a
    route would cut off) is left for later. (The `fill … clearance` error some runs show is pour against
    pour, P6, not the router.)
  - *Progress (2026-11-13), bundles and short pieces:* connections whose pads are neighbours on one part at
    one end and on one part at the other (centres at most 1.25 × the pad's closest neighbour apart, and at
    most 2.6 mm) are found as bundle mates and counted (`bundled`; 12 on the RGB lamp), for P16's classes.
    They get no cost of their own. A bonus for running beside a mate at the bundle's spacing was tried and
    removed: on fixture `bus` (two 8-pin headers, offset, pin i to pin i) it pulled the routes tighter than the
    pins' pitch, crossed them and took 3 vias (the owner: "jelek banget"), and on the RGB lamp copy it cost
    +10 % length at 0.1, 58 vias and +24 % at 0.3, and even as a bare exemption from the proximity cost it
    ran into the time limit on 3 connections. Proximity and the layer directions already lay the bus side by
    side at the pins' pitch, so that is what the test checks: 8 bundled, 0 vias, one bend per trace.
    Owner's findings on the samples: a turn off a fanout stub was still sharp (a 45° piece of 0.07 mm at the
    grid offset, the stub's end lying between grid lines), and every bus trace had a short jog at the
    pad it ends on (its 45° run met the pad centre off its line). A clean-up step after smoothing now
    removes short pieces (shorter than the corner setback) between two long runs:
    - runs at 45° or 90° to each other: the short pieces go, and the runs meet at their corner; at 90° that
      corner gets a 45° chamfer as large as fits (the setback, smaller where a neighbouring pad is in the
      way; GND on `qfn-escape`: 0.67 mm instead of 0.07 mm);
    - parallel runs with a small offset: the corner before (or after) moves along its run so that one run
      lies on the other's line; where that corner is a via or the pad itself, the run goes on along its line
      and ends in the pad off its centre (no more than a quarter of the pad's size from it).
    Tests check that no 45° piece on `qfn-escape` is shorter than 0.15 mm and that each bus trace is two
    pieces. RGB lamp: 59 / 59, 35 vias, 882.4 mm, bends per connection 3.36 → 3.10, one sharp corner left
    (was 2), no new DRC errors. `bench/compare.ts` takes the panel titles as arguments (the fixture samples
    were labelled as hand routing).
  - *Progress (2026-11-13), fixture `mcu`:* at the owner's request, a busier board: a 0.5 mm QFN-32 with
    its exposed pad, a 2×5 header (pins numbered across the rows) and a reversed 1×6 header on the QFN's
    sides, an SOIC-8 EEPROM on I2C with two pull-ups, two decoupling capacitors, an LED and its resistor, VCC
    routed and GND poured on B.Cu. It found four faults, fixed here:
    - a pour whose net still had connections to make was painted as an obstacle for every other net, so
      the whole poured layer was closed (all routes on F.Cu, VCC round half the board, 387 mm); pours are
      no obstacles now (they are refilled after routing), and still count as their net's copper to end on;
    - an SMD pad over its own net's pour on the other layer counted as joined to it (the island of a
      ratsnest end was looked up on every layer), so the six GND pads were reported routed with no copper;
      an end on a pad now belongs to that pad's island, and a connection leaves the pad on the pad's layer;
    - the exposed pad could not be reached at all (vias never sit in a pad, and the QFN's pins fence it in
      on F.Cu); a large SMD pad (at least 2 mm and twice the widest via across) now takes vias of its own
      net inside, the usual thermal vias, and other nets' pads still keep their distance;
    - the clean-up step above cut the corner inside a fanout stub, so a second connection that starts at the
      stub's end was left open (VCC, 0.9 mm); a stub's end is now never removed or moved.
    Pours are tested by a raster made once per run instead of their polygons, which took GND from 14.8 s to
    0.65 s and the board from 21.5 s to 2.3 s. Result: 30 / 32 connections, 15 vias, 323 mm, no DRC errors,
    every GND pad joined to the pour; a test checks it. The RGB lamp copy is unchanged (35 vias, 882.4 mm).
    Open, found on this board (both fixed since, see below):
    - two IO nets of the left bus stay open: the router lays the odd pins' traces through the gaps *below*
      the header's right-hand pads, which reverses the order against the QFN's pins, so the traces must
      cross and two even pads are fenced in; rip-up then swaps the same two nets for 30 rounds (each one's
      route crosses the other's stub exit). Passing *above* those pads keeps the order and needs no via. This
      wants a view of the bus as a whole (the order of the nets along it), not one connection at a time;
      more rounds, `order=difficulty` or no proximity cost do not help;
    - a second connection at a fanned pad starts at the stub's end even when its target lies behind it, so
      it turns back in two short pieces (a sharp-looking U-turn, GND at U1.16). *Fixed (2026-11-13):* a
      connection from a fanned pad to a pad of the same part that has no stub of its own (the exposed pad)
      leaves from the pad inwards, not from the stub's end; a pin on the far side of the part still goes
      round through both stubs. The check whether a stub is already taken now looks for a piece running
      out along it (the inward route starts at the pad's centre too and had counted as taking it, so the
      next connection ended next to the stub, 0.05 mm off, with a 90° jog). A stub that a route ends on
      without taking it in is written anyway, so the copper reaches the pad. mcu: 30 / 32, 14 vias,
      320.6 mm (15 and 323 before), no corner of 90° or sharper; the 45° corner test now includes it (the
      arc and 90 tests still leave it out, as they expect every connection routed). RGB lamp unchanged.
      Tried and dropped on the way: folding micrometre pieces left by the corner passes into the next piece
      (it moved a joint off the stub's end and made a new 90° corner at VCC).
    Tried for the left bus and dropped (2026-11-13), none kept in the code:
    - an exit lane, a short straight run in front of each stub's end kept for its own net: three nets open
      instead of two (IO4, IO5, P3);
    - a cost for crossing the straight ratsnest line of another net's pending connection (2 mm of trace per
      crossing; 1 and 4 tried too): the mcu result unchanged (IO4, IO6 open), and on the RGB lamp copy 47 vias
      and 976 mm instead of 35 and 882;
    - a history cost that grows with the present cost (PathFinder style) instead of by 1 per round: the
      searches spread over the whole board and ran out of memory.
    The log of the rip-up rounds shows why: from round 4 on IO5 and IO6 only rip each other (the present
    cost grows 1.6× per round and the history by 1, so the history never decides). A real fix wants the bus
    planned as a whole (the order of its nets at the header, which side of each pad a trace passes), or a
    negotiation that re-routes all nets each round with a bounded present cost.
    The per-class costs came with P16 (default rulesets per signal class; the router reads `viaCost`,
    `cornerStyle`, `planeGapCost`, `keepOut`, `traceWidth` and `classClearance` per net).
  - *Progress (2026-11-13), bus lanes:* the left bus of the mcu fixture is fixed by planning where each
    bus net leaves a part with more than one row of pins. For every group of bundled connections between
    two parts (three or more), seen from each part in turn: the row nearest the other part is the front
    row; the nets are ordered by their pins at the other part (either way round, whichever the front-row
    nets already follow; nothing is planned if they follow neither); each net whose pin sits in a rear
    row then gets the gap in the front row that keeps that order (between the last net placed and the
    next front-row net, with room for one more trace: width plus clearance), the gap nearest its pin.
    While routing, such a net may cross the front row's band only through its gap, on every layer; if it
    cannot be routed that way (also after rip-up), it is routed without the lane. On the 2 × 5 header the
    odd pins now pass above their even neighbours: mcu 32 / 32 routed (30 before), 15 vias, 355.5 mm
    (14 and 320.6 for 30), no corner of 90° or sharper, no DRC errors; a test checks the order IO1 … IO8
    where the bus passes the header's front row, and that every connection is routed. The RGB lamp and
    the other fixtures are unchanged (no bus there leaves a part with two rows). With `arc` or `90` corners
    mcu still leaves one or two connections open, so those two style tests leave it out.
    With arc corners the odd nets turn down right after passing above their even neighbour and fence it
    in (IO4, IO6 open); with 90 corners the same happens to IO4. Tried for that and dropped (2026-11-13):
    running the lanes on past the front row by one pitch, alone or with lanes for the front-row nets too
    (the default style then lost IO4 as well); routing the bus nets one after the other in bus order, or
    the front-row nets first and the rear ones after (two nets open in every style). In each case the
    rip-up rounds swap the same nets until the end, as before the lanes: what is left wants the reworked
    negotiation (all nets re-routed each round with a bounded present cost).
  - *Tried and dropped (2026-11-13): negotiation by sharing (PathFinder style).* A second mode, kept out
    of the code: a connection that cannot get through in free room is laid over the routes in its way at
    a price, those stay, and after each round every overlapping route (later: every route) is routed
    again with a history cost on the contested cells; what still overlaps at the end is ripped and tried
    once more in free room. On the mcu fixture it never converged: 7 to 11 routes kept overlapping in all
    30 rounds, and the result was 24 – 29 of 32 connections in every corner style (the rip-up mode gives
    32 / 32 with 45° corners), at 24 – 28 s instead of 2 s. Variants tried: re-routing only the overlapping
    routes or all routes; a present-cost cap of 16, 100, 1000 and 2000 grid steps; history on the shared
    cells only, on a disc around them, or on the shared cells plus the overlapped route's cells near them;
    a history step of 1, 5 and 20 per round. Found on the way, for a later attempt:
    - in soft mode the pieces laid around the search (pad entries, smoothing, tidy) are not checked
      against other routes, so a route can overlap another with no contested cell at all; harmless while
      the overlapped route is ripped at once, but with sharing such overlaps never go away;
    - every connection is first tried in free room, so whichever comes first in the order never feels the
      present cost and only moves when the history on its cells outweighs a detour; on this board the
      detours are vias (8 mm of trace for two), which a history of 1 – 20 per round does not reach within
      30 rounds;
    - the right-hand reversed header (P2, P3) needs vias, and an overlap of a few cells stays cheaper than
      two vias until the present cost is far above the cap that keeps the search from spreading.
    A negotiation that works here likely needs costs on resources rather than on cells (a pad gap, a
    channel between two pins has a capacity), or routing without the free-room first try.
  - *Progress (2026-11-14), BGA dog-bones:* a ball grid (16 or more square pads in at least 4 rows and 4
    columns, pitch up to 1.27 mm) is fanned out too. The outer ring escapes on the balls' layer, and the
    second ring as well when one trace fits between two balls (the usual one-trace-per-gap escape); a ball
    of a deeper ring with a connection leaving the part gets a dog-bone: a 45° stub from its centre to the
    middle of the gap between four balls, away from the part's centre, and a via there (the net's via
    size), if both keep their clearance to every other net on every layer. Stub and via are laid as fixed
    copper of the net before routing; the connection starts from the via on another layer (not from the
    ball, the stub or the via on the ball's layer), the router puts no via of its own on a dog-bone, and
    both are written when a route ends on the via. Since they cannot be ripped up, a run whose dog-bones
    leave connections open is routed again without them (option `dogbones`) and the better result is
    kept (more routed, then fewer vias); `dogbones` / `dogbonesDropped` are reported and the via count
    includes them. New generic footprint `bga-<rows>x<cols>-p<pitch>` (pads numbered row by row, from the
    footprint generator's grid family) and fixture `bga`: an 8 × 8, 1.0 mm BGA, two headers, ten balls a
    side from the outer three rings, 0.15 mm traces, 0.5 mm vias.
    Measured on `bga`: without fanout 20 / 20, 10 vias, 349 mm. With dog-bones and the default layer
    directions the dog-boned routes run down the vertical bottom layer and shut in two second-ring balls
    (18 / 20), so the second run without them is kept (20 / 20). With `direction_cost` 1 the dog-bones stay:
    20 / 20, 12 vias (4 of them dog-bones), 339 mm, 0 DRC errors, but 12.8 s instead of 1.2 s (rip-up
    rounds). So on this board they give the regular pattern a person draws, not fewer vias. Tests
    (`bga.test.ts`): with direction cost 1, the four third-ring balls each have a via half a pitch away on
    both axes, away from the part's centre, joined by a stub, every connection routed with 0 DRC errors;
    with the defaults the dog-bones are dropped and every connection is routed. The RGB lamp is unchanged
    (59 / 59, 35 vias, 882.2 mm).
  - Left for later (not required above): arc / 90 corners on the mcu bus (with those styles one or two of
    its connections stay open; a fix wants the reworked negotiation described above); lanes for a bus that
    turns and for parts with pins on several sides; regular fan patterns (alternating stub lengths, vias
    in a ring); dog-bones that help the layer directions (a dog-boned route that wants to run along the
    bottom layer's direction); a run on a real board with a QFN / QFP or BGA (the solar MPPT board waits
    for the owner's leave).
- [x] **P8g. Verification, reporting and responsiveness.**
  - Every result is checked with DRC on the new copper (plus a pour refill where pours exist); a route that
    causes an error is removed and reported as unrouted, never left behind.
  - The `autoroute` tool, the CLI and the Board panel report the same figures (connections, routed,
    unrouted with reasons, vias, total length, time).
  - In the editor the autorouter runs in a Web Worker with a progress line and a Cancel button, so the
    canvas stays responsive (today it runs on the main thread for up to 30 s). Cancel keeps the board
    unchanged; a finished run is one undo step, as today.
  - **Acceptance on the benchmark boards** (signal nets ripped up, power nets left as poured; measured
    with `apps/cli/bench/autoroute.ts` on copies, on the owner's machine):
    | Board | Metric | Baseline (v0.0.3) | Target |
    |---|---|---|---|
    | Solar MPPT | Connections routed | to be measured (Phase 7: 41 / 60) | ≥ 95 % |
    | RGB sleep lamp | Connections routed | 79 / 108 (73 %) | 100 % |
    | Both | DRC errors after refill | RGB lamp 0, solar to be measured | 0 |
    | Both | Vias, total length | RGB lamp 23 vias, 680 mm (79 connections) | not worse per routed connection |
    | Both | Run time | RGB lamp 31.8 s | ≤ 30 s each |
  - *Progress (2026-11-13):* done:
    - **DRC check before applying.** New core module `routeCheck.ts`, `checkAutoroute`: the plan is put
      on the board for a moment, pours are planned and refilled, DRC runs, and every connection whose new
      copper takes part in an error is taken out of the plan and listed as failed with reason
      `DRC: <kind> (<message>)`; repeated (up to 4 rounds) until nothing new is found; the document and
      engine are restored exactly (a test compares the saved text). The router now records the uids of
      each connection's copper (`routed[].uids`); a stub written for routes that end on it belongs to all
      of them, and is kept while one of them stays. The `autoroute` tool checks by default (`check=false`
      skips it) and reports `checked`, `removedByDrc`, `checkMs`. Cost: 4.3 s on the RGB lamp (routing
      21.9 s, so 26 s in all), under 50 ms on the fixtures; nothing was taken out on any benchmark board.
      Tests: a plan spoiled on purpose (a trace run through another net's pad) loses that connection, the
      rest applies with no DRC errors, and the board is unchanged by the check.
    - **One set of figures.** `autorouteSummary` (routed, failed with reasons, reasons counted, vias,
      length, time, grid, fanouts, bundled) is what the tool returns, what the bench reads (plus the check
      time and the connections taken out, now on its line) and what the Board panel shows.
    - **Web Worker.** `apps/web/src/routeWorker.ts` gets the board as text, loads the polygon engine,
      routes with a progress callback (new router option `onProgress`: round, connections holding a
      route, total; at most every 150 ms), checks, and sends back the ops and the summary. The Board
      panel's Autoroute button starts it and turns into Cancel; the status line shows
      "Routing: 27/32 connections, round 2 · 1 s", then "Checking the result with DRC…", then the
      summary. Cancel terminates the worker and leaves the board as it was; if the board changes while
      routing, nothing is applied and the panel says so; a finished run is one undo step. Checked in
      the browser on the mcu fixture: progress, Cancel, and the same result as the CLI (30 connections,
      14 vias, 320.57 mm). The panel's status lines no longer shrink in its flex column.
  - *Progress (2026-11-14):* progress from the tool and the CLI. `ToolContext.onProgress` (a line now and
    then): `autoroute` sends "Routing: 27/32 connections, round 2 · 1 s" and "Checking the result with
    DRC…", `auto_place` "Placing: run 1/3, 40 %". The CLI (and the MCP server) print it on stderr, so
    stdout stays the JSON result. Found on the way and fixed: `hassassin autoroute` on a board with pours
    failed with "The geometry engine is not loaded yet" since the DRC check above (it refills the pours);
    the CLI and the MCP server now load it for `autoroute` as for `refill_pours`. Checked on a copy of the
    RGB lamp with its traces deleted: progress lines on stderr, 81 / 81 routed, 24 vias. Tests check the
    lines of both tools.
  - *Acceptance (2026-11-14), on copies:*
    | Board | Metric | Baseline (v0.0.3) | Target | Now |
    |---|---|---|---|---|
    | Solar MPPT (r4) | Connections routed | 45 / 76 (59 %) | ≥ 95 % | **76 / 76 (100 %)** |
    | RGB sleep lamp (r6) | Connections routed | 33 / 59 (P8a) | 100 % | **59 / 59** |
    | Solar MPPT | DRC errors after refill | 0 | 0 | **0** |
    | RGB lamp | DRC errors after refill | 4 (pour against pour) | 0 | 4, the same pour-against-pour errors |
    | Solar MPPT | Vias, length per routed connection | 0.33, 5.9 mm (only the 45 easy ones) | not worse | 0.59, 6.9 mm (hand: 0.42, 7.5 mm) |
    | RGB lamp | Vias, length | 6 vias, 244 mm for 33 | not worse per connection | 35 vias, 882 mm for 59 (hand 38, 901) |
    | Both | Run time | 14.5 s / 30 s | ≤ 30 s each | 6.2 s / 26 s (with the DRC check) |
    Every target is met except two that the baseline makes hard to read: the RGB lamp's 4 DRC errors are pour
    against pour on F.Cu, the same after a refill of the hand-routed board with no routing at all (pour
    priority, P6); and per connection the solar board takes more vias and length than v0.0.3's 45 because
    v0.0.3 only routed the short, easy ones; against the hand routing of the same nets it is shorter (521
    against 568 mm) with 13 more vias.
  - *Accepted (2026-11-14):* the owner accepted both readings above in chat ("Yes, tick them"): the RGB
    lamp's 4 pour-against-pour errors are P6 work, and the solar per-connection figures are compared with
    the hand routing of the same nets, not with v0.0.3's partial result. P8g is done.
- [x] **P8h. Routing in stages.** (Added 2026-12-27, asked for by the owner: not everything at once, but as a person
  does it by hand.)
  - Order: critical (switch nodes, bootstrap and input capacitors, pairs, clocks, nets with `autoPlacePriority`), power,
    short and easy (one layer, nearly straight), a bend or a via, long, ground last. A pin with one way out left goes
    before the trace that would close it.
  - A stage's result is kept: a later one may shove it, but critical and power traces do not get longer by it, and
    critical ones are ripped up only as a last resort.
  - `autoroute` has `until`; the Board panel has "Up to: …"; the progress line names the stage.
  - *Built, 2026-12-27:* `core/routeStages.ts` and `core/autoroute.ts`, now the default (`order: 'staged'`). When stages
    leave something open, the rest of the time goes to routing all together, and the better result is kept
    (`stagesDropped` says so). Ground of a net with a pour that finds no trace is left to the pour.
  - Measured against the former order (all together, short first), every trace ripped up, pours filled afterwards:

    | Board | Open, former | Open, stages | Remarks |
    |---|---|---|---|
    | Fixtures | same | same | one falls back to all together |
    | E5, full size | 3 | 2 | vias in power traces 7 → 2 |
    | Solar, 4 variants | 1 / 1 / 28 / 32 | 1 / 1 / 29 / 32 | on the first: vias in power traces 5 → 2, in signals 35 → 40 |

    Stopping between stages fixes what is laid: the next run goes round it and does not move it. On the `mcu` fixture
    stopping after power leaves 3 connections open that one run closes.

    So it does not finish more boards. What it gains is the critical and power traces; it costs some more vias in signals
    and, on dense boards, up to 60 s instead of 30 s. On the half-size board the stages lose and the former way is kept.

- [x] **P9. Shove engine (core).**
  - A core function that, given a new trace or via, moves traces and vias of other nets in its way aside
    (walk-around first, then push), keeping their clearance and connections, and refuses when they cannot
    move. Written from published descriptions of shove routing, not from another tool's source.
  - Locked items are never moved. The result is one list of operations (one undo step).
  - The autorouter uses it before ripping up: a failing connection first tries to shove its neighbours.
  - Tests on fixture boards: connectivity identical before and after, 0 DRC errors.
  - *Moved to PM1 (with P4):* shoving while routing or dragging a trace by hand.
  - *Progress (2026-11-13), first part:* core module `shove.ts`, `planShove(doc, engine, copper,
    { net, traces, vias })`: returns the operations that move other nets' traces out of the way of the new
    copper (not the new copper itself), the moved uids and nets, or an error.
    - The pusher is wrapped in an octagon with sides at 0°, 45° and 90° (`boundOctagon`: the box cut by
      the x + y and x − y bounds), grown by the clearance and the pushed trace's half width.
    - A trace of another net that comes too close is followed along its chain (same net and layer,
      joined end to end) while the joints lie inside the octagon; that stretch is replaced by the walk
      round the octagon on the shorter side. A joint at a pad or via, an end or a branch is never moved.
    - The way round may not touch the new copper or other pieces of the net that pushes (no pushing
      back): those pieces join the octagon and the way is found again (up to 8 times).
    - The new pieces push in their turn (step limit 60).
    - Refused: a locked trace (`locked` on the trace or its net), an arc, a via of another net in the way
      (vias are not moved yet), a pad / via / branch inside the octagon, too many steps, and any result
      that, put on the board for a moment with the new copper, makes DRC report an error it did not
      report before or changes the islands of any other net. The board is left as it was.
    Tests (`shove.test.ts`, bus fixture after autorouting): a new trace beside or on top of B4 pushes it
    aside with no DRC error and every other net's connectivity unchanged, undo puts it back; a 2.5 mm
    trace pushes B4 and B4 pushes B5; planning leaves the board unchanged; a locked trace and copper
    laid on a pad are refused. Found on the way: the first octagon (sides along the pusher) could not hold
    a group of pieces, and B5 then pushed B4 back into the new copper; the board-axes octagon round the
    group fixed both.
  - *Progress (2026-11-13), second part:* the autorouter uses it. The walk round is now `shoveChains`, on
    any set of segments with the clearance and the fixed points given by the caller; `planShove` wraps
    it for the board's traces. In the rip-up loop, a connection whose route runs into routes of other
    nets first tries to shove them (`tryShove`): their segments are walked round the new route, the
    moved routes are checked like any piece of route (fixed copper, board edge, every other route, pads
    entered only by their own net) and every route resting on a moved one must still touch it;
    otherwise all goes back and the routes in the way are ripped as before. Option `shove` (default
    true; `shove=false` turns it off), count `shoved` in the report, the tool's summary and the bench
    line. Where the way round meets the hull at 90° or more, the corner is cut with a short 45° piece on
    the outer side (without it the RGB lamp got one more sharp corner).
    Measured: mcu with 90 corners now routes 32 / 32 (31 without), 4 connections shoved, no DRC error;
    with 45° and arc corners unchanged (32 / 32, and 30 / 32: there the routes in the way end on pads or
    stubs inside the hull, which do not move). RGB lamp 59 / 59, 35 vias, 882.2 mm (882.4), 1 sharp
    corner, bends per connection 3.2 (3.1). Other fixtures unchanged. Tests: mcu with 90 corners fails a
    connection with `shove=false` and routes all with the shove; mcu is back in the 90-corner style test.
    A first try that shoved only after the rip-up rounds, for connections still open, never succeeded
    (the same pad-bound chains).
  - *Progress (2026-11-14), third part:* vias move. In `planShove` a via of another net in the way of the
    new copper steps aside: the shortest step along one of the 8 directions (up to 3 mm) that clears the
    new copper by its clearance, a step along one of its own traces preferred (that trace keeps its
    angle). The ends of its traces on it follow; the via and those pieces then push in turn like any
    pushed trace, and the board check (no new DRC error, every other net's islands unchanged) decides as
    before. A locked via (on the via or its net), or a via with a locked trace or an arc on it, refuses
    the shove. The via keeps its uid (one `position` change), so undo puts it back. Tests: on the routed
    mcu fixture a 3 mm trace of another net laid 0.15 mm too close to each via in turn: where the shove
    goes through (2 of the 16 vias; the others are refused with the reason, mostly because the via's own
    trace crosses the new copper or the trace runs into a pad), the via has moved, DRC is clean, every
    other net keeps its islands, and undo puts the via back; a locked via is refused.
  - Left for later (not required above): pushing a trace whose pad end lies inside the hull (it would
    need its pad entry re-laid, not walked round); vias moved by the autorouter's own shove (`tryShove`
    walks routes round, its vias stay).
- [x] **P10. Differential pairs and length tuning (automatic).**
  - Pairs are found by name (as today) or set by the `diff-pair` class with a partner (P16).
  - **Width and gap from the impedance.** The pair's target differential impedance (rule `diffImpedance`,
    from an interface preset or set by hand) gives the width and gap per layer from the stackup with the
    existing calculator; the gap is kept constant along the whole coupled length.
  - **Routed together.** The autorouter routes a pair as one path of width 2·*w* + *gap* and splits it
    into two traces; both traces stay on the same layers, change layer at the same place with a pair of
    vias placed symmetrically (optionally with ground return vias next to them), and turn together with
    45° or arc corners (P8e).
  - **Symmetric breakout.** The two traces leave and enter their pads as mirror images; the uncoupled length
    at each end is kept as short as possible and limited by the rule `diffUncoupledMax`.
  - **Skew in time as well as length.** The allowed intra-pair mismatch (rule `diffSkewMax`, a length or a
    time) is checked as delay: each piece of trace is converted with the propagation delay of its layer,
    computed from the stackup (outer layers are faster than inner ones), so pairs that change layers are
    matched in time, not only in length. The same is used for length groups (buses).
  - **Tuning as a person would.** The shorter trace is tuned, close to where the mismatch arises (usually
    the bend that caused it), with small bumps or a serpentine with 45° or arc corners; amplitude and the
    length of each tuning section are limited by rules, and the edge-to-edge spacing between meander
    segments is at least 3 × the trace width, so the meander does not couple to itself.
  - **Spacing to other nets.** At least 3 × the trace width from other nets and other pairs by default
    (rule `diffPairClearance`), for crosstalk.
  - **Interface presets** (defaults that the owner can change, values from public vendor notes; the
    interface's own specification wins): USB 2.0 — 90 Ω ± 15 %, intra-pair mismatch ≤ 50 mil (1.27 mm);
    Ethernet 100BASE-TX / LVDS / CAN-FD style pairs — 100 Ω; others added as rules.
  - Serpentines for single nets (length groups) also get 45° / arc corners on any segment long enough, not
    only the longest straight one, staying inside the clearance; target length or length group (as today).
  - The Board panel and `net_lengths` show impedance, skew (length and time) and uncoupled length after
    routing; DRC (PM3) reports pairs outside their rules.
  - Acceptance: on a test board with a USB 2.0 pair and a 100 Ω pair crossing to the other layer, both are
    routed coupled at the computed width and gap, with symmetric vias, skew within the preset and no
    corner of 90° or sharper.
  - *Moved to PM1 (with P4):* routing a pair together by hand and showing its skew while routing.
  - *Progress (2026-11-13), first part:* the pair's numbers, before routing it.
    - Rules `diffImpedance` (Ω) and `diffGap` (mm), added at the end of `ruleDefs.ts`.
    - `pairGeometry` in `stackup.ts`: the gap is kept at the nets' clearance (at least 0.15 mm) and the
      width solved for the differential impedance with the existing calculator. On the outer layer, 90 Ω
      at a 0.2 mm gap needs 1.08 mm traces on a 1.6 mm two-layer board, 0.60 mm on 0.8 mm, and 0.27 mm on a
      1.6 mm four-layer board (0.23 mm on its inner layer); 100 Ω needs 0.83, 0.47 and 0.22 mm.
    - `classify_nets apply=true` writes `traceWidth` and `diffGap` onto both halves of a pair (partner by
      name or `pairWith`, or class `diff-pair`) from the net's `diffImpedance` rule, else its interface
      preset; an interface given on one half counts for both. The width is noted when over 1 mm. These
      computed rules follow the same bookkeeping as the others (`signalRules`; a rule set by hand stays).
    - **Skew in time.** `effectivePermittivity` and `propagationDelay` (ps/mm) in `stackup.ts`: 5.7 – 5.8
      ps/mm on outer layers, 7.0 ps/mm on an FR-4 inner layer. `netLengths(doc, engine, stackup)` adds each
      net's `delay` (every trace with its own layer and width); `diffPairs` gives `skewPs`, `lengthGroups`
      `spreadPs`; pairs set by hand (`pairWith`) are found before the name patterns. `net_lengths` and the
      Board panel show them.
    Tests (`diffpair.test.ts`): stripline slower than microstrip (≈ 7.0 ps/mm); the pair geometry meets
    90 Ω within 1 Ω; a USB 2.0 preset on one half sizes both halves, and a `diffImpedance` rule set by
    hand wins; delays and the skew in length and time of a pair set by hand.
  - *Progress (2026-11-14), second part:* pairs routed together.
    - Before the rip-up loop, every pair (partner by `pairWith` or by name, both nets with a `diffGap`)
      whose two connections end side by side (ends at most 5 mm apart) is routed as one: its own A*
      over (layer, cell, direction) finds a centre path between the middles of the two pad pairs for a
      body of half width w + gap / 2, both nets' copper counting as its own. Only straight steps and 45°
      turns; a turn or a via only after a straight run of about (w + gap) / 2, so the two traces' corners
      do not fold; near either end (half the pad spacing + 1.5 mm) the path runs straight and square to
      the line between the two pads; starting or ending away from the middle costs 4 × the distance; a
      layer change is a pair of vias (cost of two), with room for both on every layer.
    - The path is split into two lines offset by ±(w + gap) / 2 (corners where the offset lines meet).
      Each pad joins its line with a mirrored 45° breakout; at a via the line steps out at 45° to its via,
      which sits across the direction of travel at (via diameter + max(gap, clearance)) / 2 from the centre.
    - Every piece and via is checked like any route piece, and the halves keep their gap; otherwise the
      two connections are routed one by one as before. Committed routes are ordinary routes from then on.
    - Found on the way: the distance field did not reach far enough for a pair's body or its via pair
      (it was sized for single traces), so a wall 0.7 mm away went unseen; it now reaches far enough for
      the pairs on the board. The pair search first ran out of steps (no closed set, stale heap entries
      expanded again); with a closed set it finds a path with a layer change in about 0.4 M steps.
    - Option `pairs` (default true), count `pairs` in the report, the summary and the bench line.
    New fixture `pairs` (a USB 2.0 pair and an LVDS pair between two 1 × 6 headers, 0.8 mm board, classes
    applied): both pairs routed together, 6 / 6, no DRC error, no sharp corner, skew 0.03 and 0.07 mm
    (0.2 and 0.4 ps), > 20 mm of each pair side by side at its gap. With S1 copper across the board on
    B.Cu at x = 115 and F.Cu at x = 125, both pairs change layer between them with two vias side by side
    (0.8 mm apart), still no sharp corner. Other fixtures and the RGB lamp unchanged.
  - *Progress (2026-11-14), third part:* spacing to other nets.
    - Rule `diffPairClearance` (length): edge-to-edge clearance from a pair's traces and vias to other
      nets' traces and vias, never to its partner; the larger of the two nets' values wins. `classify_nets`
      writes 2 × the pair's width (3 W centre to centre), with the same bookkeeping as its other rules.
    - The router counts it like `classClearance` (between traces and vias of this run, and in the check of
      each piece against copper already on the board; pads are exempt). The pair search now also keeps it
      from copper already on the board, as the check of its pieces asks (the distance field does not tell
      pads from traces, so near other nets' pads the pair search is a little stricter than the check).
    - Found on the way: the straight run that a pair needs before turning was counted across a via pair,
      so a pair could turn right after its vias and the inner half folded back behind its via; the run now
      counts on the current layer only.
    Test (`diffpair.test.ts`): on the `pairs` fixture the rule is 2 × w and larger than the gap; after
    routing, every other net's trace (pair or not) is at least that far from each pair half between the
    headers. The via case still routes both pairs together. Other fixtures and the RGB lamp unchanged.
  - *Progress (2026-11-14), fourth part:* uncoupled length.
    - `pairCoupling(doc, engine, p, n)` in `lengths.ts`: per half, the length of its pieces that run
      parallel to a piece of the partner on the same layer at the pair gap (`diffGap` edge to edge, within
      10 % or 0.02 mm), measured as the overlap along the piece; `coupled` is the smaller of the two halves,
      `uncoupled` the longer remainder. Arcs count as their polyline. `withCoupling` adds both to the pairs.
    - Rule `diffUncoupledMax` (length); the built-in diff-pair ruleset sets 6 mm (two breakouts of a pair at
      a 2.54 mm pitch take about 3.2 mm). `net_lengths` gives `coupled`, `uncoupled` and `uncoupledMax` per
      pair; the Board panel shows the uncoupled length, in red when over the rule. The router does not
      enforce it yet: its pair search already keeps the breakouts short and mirrored.
    Test (`diffpair.test.ts`): on the routed `pairs` fixture both pairs run 28.8 – 28.9 mm coupled and
    3.2 – 3.3 mm uncoupled (under 6 mm); taking out the longest trace of USB_N makes the coupled length
    shorter and the uncoupled length longer.
  - *Progress (2026-11-14), fifth part:* length tuning.
    - `planTune` in `lengths.ts` replaces the old serpentine on the longest trace (`planMeander` stays as a
      wrapper): candidates on every straight trace long enough, longest first, each side, best first.
      A bump is a rectangle with 45° chamfered corners (chamfer up to the trace width), so the trace never
      turns more than 45° at once; it adds 2·A − (8 − 4√2)·c. The fewest bumps under the height limit
      (rule `tuneAmplitude`, default 1.5 mm); legs `tuneSpacing` apart edge to edge (default 3 × width);
      small mismatches get one small bump (chamfer A / 3), below one trace width nothing is added. The bumps
      sit at the end of the trace that meets another trace of the net, else in its middle; where the trace
      runs beside a partner at the pair gap, only on the side away from it. Tuned pieces keep the
      original trace's properties (the first version lost the autorouter's mark, seen in the picture).
    - Rules `diffSkewMax` (length) and `diffSkewMaxPs` (time, wins); the USB 2.0 preset gives 1.27 mm
      and `classify_nets` writes it as a computed rule.
    - Tools: `tune_length` uses the candidates (first without a new DRC error); `match` compares in time
      when the stackup gives delays, its bumps away from that net. New `tune_pairs`: pairs over their
      limit (in time, from each half's delay per mm) get the shorter half tuned; `all` tunes every pair
      with a skew over 0.02 mm. `autoroute` tunes pairs over their limit afterwards (`tune=false` leaves
      them; the result lists them as `tuned`). The Board panel's Match button uses the same candidates.
    Tests (`tuning.test.ts`): a pair drawn by hand 3 mm apart in length with a 0.5 mm limit is tuned to
    < 0.02 mm (< 0.2 ps), corners ≤ 45°, legs ≥ 3 W apart, bumps on the side away from the partner and
    under 1.5 mm, a second run leaves it; a 0.6 mm `tuneAmplitude` spreads it over more bumps; on the
    routed `pairs` fixture the USB 2.0 limit is set, autoroute has nothing to tune (skew 0.03 mm), and
    +2 mm on USB_N keeps DRC clean, corners ≤ 45°, legs 3 W apart and the gap to USB_P. Picture:
    `samples/tune.html`.
  - *Progress (2026-11-14), sixth part:* length groups, longer tuning and the uncoupled limit.
    - **Length groups.** Rules `lengthMatch` (length) and `lengthMatchPs` (time, wins). New tool
      `tune_groups`: in every group (net property `lengthGroup`) the nets that lag its slowest net by more
      than the tolerance (in time when every net has a delay) get a serpentine up to it; a pair's half in
      a group keeps its bumps away from its partner; `all=true` tunes a group with no rule to 0.05 mm. The
      Board panel shows a group's spread in time too and has a Match button for it.
    - **Tuning sections and several traces.** Rule `tuneSectionMax` limits the run of bumps on one trace
      (no limit by default). When no single trace can take the length, `planTune` spreads it over the
      fewest traces that can, each in proportion to what it can take at full height.
    - **Next to the sharper bend.** When both ends of a trace meet the net, the bumps go next to the
      sharper of the two bends (before: in the middle).
    - **Uncoupled limit.** The pair router already keeps the breakouts short (pairs leave and enter
      their pads square to them, starting and ending away from the middle costs extra). `autoroute` now
      lists every pair whose halves still run apart longer than `diffUncoupledMax` as `uncoupledOver`,
      with a hint.
    Tests: a group 30 / 28 / 26 mm with a 0.2 mm tolerance is tuned to its slowest net (spread < 0.2 mm,
    corners ≤ 45°, legs ≥ 3 W), and a second run leaves it; with no rule the tool says so. With a 6 mm
    section limit, 10 mm goes onto both pieces of a net, each section under 6 mm. A trace with a 45° turn
    at one end and a 90° turn at the other gets its bumps at the 90° end (this test fails with the old
    middle placement). On the `pairs` fixture nothing is over the default 6 mm, and with 0.1 mm the USB
    pair is listed. The layer-change test now also checks the P10 acceptance in full: USB 2.0 and the
    100 Ω LV pair cross to the other layer coupled (over 20 mm at the gap), with vias side by side, skew
    within 1.27 mm and no corner of 90° or sharper. 224 tests pass. Not checked in the browser: the
    group Match button (the pair Match button and the picture were).
  - Left out of P10 (optional in the text above, or for later): arc corners for a pair and for serpentines
    (45° chosen; with `cornerStyle: arc` a pair keeps 45° corners); ground return vias next to a pair's
    vias; small bumps on both halves at once; a pair whose halves swap sides between its ends (routed
    one by one today); DRC reporting pairs outside their rules is PM3 (P12).
- [x] **P11. Autoplacer that uses the schematic.**
  - The greedy placement of today stays as the start; an improvement pass follows (simulated annealing or
    pairwise swaps, written from textbook descriptions) that minimises total ratsnest length (half-perimeter
    per net) with penalties for courtyard overlap and leaving the board.
  - Rotations 0 / 90 / 180 / 270° are tried.
  - Parts of a schematic block (sheet or group box) are kept together as a cluster.
  - Decoupling capacitors (a capacitor sharing a power net and ground with one IC) are placed next to that
    IC's power pin and moved as a pair with it.
  - Connectors with the new part property `placeAtEdge` are placed against the board edge, facing out.
  - Locked parts stay (as today); keep-out areas are respected once P6 exists.
  - Acceptance on the benchmark boards (parts cleared from the board, then autoplaced): total ratsnest
    length at least 20 % shorter than with the v0.0.3 autoplacer, courtyards not overlapping, and the P8
    router reaching its targets on the result.
  - *Progress (2026-11-14):* the improvement pass, in `autoplace.ts` (`improvePlacement`).
    - **Greedy start** as before, now faster on an outline of many points (a distance grid of the board,
      0.25 mm cells, rejects most places before the exact test; the RGB lamp's round outline has 1160
      points and took 32 s, now 0.7 s), and a part that does not fit is tried turned by 90° steps.
    - **Simulated annealing** (from the textbook description): moves (range shrinking as it cools),
      swaps and 90° turns of the parts that are not locked. Cost: half-perimeter of every net, courtyard
      overlap (its weight grows from 0.5 to 60 with the cube of the progress, so parts may pass each
      other early and end apart; a higher start packs worse, a lower one leaves overlaps), reaching past
      the board edge (on the distance grid), and the terms below. Seeded pseudo-random moves (`seed`), so
      a run can be repeated; 20 000 moves per part (at most 1.5 million) per run, 3 runs from the greedy
      start (`restarts`), each made legal, the one that places the most parts with the shortest
      ratsnest wins. Then every part is put on its nearest legal place (spiral search, also turned);
      the result is kept only when it places more parts than the greedy start, or as many with a
      shorter ratsnest.
    - **Room for the traces:** each part's box grows by about one 0.5 mm track per connected pad spread
      round its outline, twice that for fine pitch (≤ 0.65 mm). Without it the mcu fixture's QFN could
      not be routed out (28 / 32); twice as much everywhere cost the RGB lamp most of its gain.
    - **Blocks:** parts whose symbols lie in one schematic group box, or on one sheet when the design has
      several, are a cluster; the half-perimeter of each cluster's part origins is added (weight 0.5).
    - **Decoupling:** a two-pad capacitor (reference C…) on a supply net and ground is tied to an IC on
      the same two nets (several ICs on one supply share the capacitors: each goes to the IC with the
      fewest per supply pin); the distance from its supply pad to the IC's supply pin costs 3 per mm, it
      moves and turns with its IC, and only small moves of its own are tried.
    - **Edge connectors:** a part with the property `placeAtEdge` (on the part or its symbol) pays 20 per
      mm from the nearest board edge and, when its pads lie off its origin, for not facing that edge
      with the side away from its pads.
    - `auto_place` takes `improve` (false = greedy only), `seed`, `iterations`, `restarts` and reports
      the ratsnest before and after, the decoupling pairs, the blocks and the edge connectors. The Board
      panel runs one shorter run (5000 moves per part) on the main thread and shows the figures.
    - Benchmark: new `apps/cli/bench/autoplace.ts` (board loading shared with the autoroute bench in
      `bench/boards.ts`): rips up every trace and via, places every part twice from scratch (greedy
      only = the v0.0.3 placer, and improved), refills the pours and autoroutes each.
      | Board | Ratsnest greedy → improved | Overlaps | Routed | Vias | Length | DRC errors | Time (place / route) |
      |---|---|---|---|---|---|---|---|
      | mcu fixture | 251.8 → 168.3 mm (−33 %) | 0 | 32 / 32 (greedy 26 / 32) | 5 (23) | 166 mm | 0 | 1.5 s / 0.9 s |
      | RGB lamp (copy), seed 1 | 945.3 → 662.9 mm (−30 %) | 0 (greedy 1, J4 not placed) | 88 / 88 (greedy 90 / 90) | 30 (44) | 603 mm (911) | 4 (greedy 8) | 17.3 s / 11.9 s |
      Every other fixture is 6–74 % shorter and routes fully with 0 DRC errors. The RGB lamp's DRC errors
      are all pour against pour on F.Cu (the pour priority of P8a / P6), none from parts or traces. The
      RGB figure depends on the seed: seeds 2 and 3 give −24 % and −15 % (both routed fully).
    Tests (`autoplace.test.ts`, mcu fixture cleared): at least 20 % shorter than the greedy start,
    courtyards apart and on the board, some parts turned, and the router finishes it with 0 DRC errors;
    C1 and C2 within 4 mm of a supply pin of U1 and U2 (one each); a group box keeps its parts at most
    as spread as without it, and is reported; a connector marked `placeAtEdge` ends under 1.5 mm from the
    edge; a locked part stays and the same seed gives the same operations. 231 tests pass.
  - *Solar MPPT board (2026-11-14, copy of r4):* greedy only 590.1 mm ratsnest, 1 part not placed and
    1 overlap, then 71 / 76 routed (49 vias, 615 mm); improved 431.0 mm (**−27 %**), 0 overlaps, every part
    placed, **76 / 76 routed, 0 DRC errors**, 43 vias, 415 mm, routed in 1.7 s (placing 11.5 s). Seeds 2
    and 3: −29.6 % and −31.7 %, 76 / 76 routed, 33 and 26 vias, 0 DRC errors. 5 decoupling capacitors were
    tied to their IC, 2 sheet blocks kept together.
  - *Accepted (2026-11-14):* the owner accepted in chat ("Yes, tick them"): the RGB lamp meets the 20 %
    with the default seed (−30 %; other seeds −24 % and −15 %), and its 4 DRC errors are the
    pour-against-pour ones of P8g, which belong to P6. P11 is done. Left for later, not blocking:
    "facing out" has no test of its own (the fixtures' connectors have their pads round their origin), and
    keep-out areas are respected once P6 exists.

**PM2 done when:** every item above is checked.

#### PM2 study notes

Findings in the v0.0.3 code that the items above answer:

| Finding | Where | Effect | Item |
|---|---|---|---|
| One clearance zone for all nets: widest trace plus largest clearance of all routed nets | `autoroute.ts` (halo) | Small nets cannot pass between fine-pitch pads; "endpoint is blocked" failures | P8b |
| Each ratsnest line routed once to one fixed end point; routes never ripped up | `autoroute.ts` (main loop) | Early routes block later ones; cannot join the net's existing copper | P8c, P8d |
| End points rounded to the grid; only collinear points merged | `autoroute.ts` (walk-back) | Small off-angle stubs at pads; stair-step traces | P8c, P8e |
| Cost is length + 0.1 per bend + fixed via cost 12; order is shortest first | `autoroute.ts` | No layer direction, no spacing from other nets; hard nets routed last | P8f |
| A turn of 45°, 90° or 135° at one cell costs the same 0.1; the search does not know its direction | `autoroute.ts` (A* step) | Right-angle and acute corners in routed traces (owner's finding) | P8e |
| Pins carry only `pinType` (ERC); nets get `power` / `ground` from their name only | `parts.ts`, `sync.ts`, `defaults.ts` | The router treats an RF, clock or switching net like any signal | P16 |
| Layer direction is not a rule; no escape (fanout) stage; plane splits under a trace are not seen | `autoroute.ts` | Traces wander on both layers instead of top horizontal / bottom vertical; dense parts block themselves | P8f |
| Pair skew is length only; no width / gap from impedance; no symmetric vias or breakout | `lengths.ts` | Pairs that change layer are mismatched in time; gap not kept | P10 |
| No DRC on the result before it is applied | `autoroute.ts`, `tools.ts` | Errors are found only by a later `run_drc` | P8g |
| Runs on the main thread from the Board panel | `ui/board.ts` | Editor freezes for up to 30 s | P8g |
| RGB lamp baseline takes 31.8 s with a 30 s limit | benchmark | Some failures may be time-outs, not real dead ends | P8a |
| Benchmark reads `snapshot.hpcb` only | `bench/autoroute.ts`, server store | Changes in `log.jsonl` are not measured | P8a |
| Greedy placement, no rotation, no improvement pass | `autoplace.ts` | Long ratsnest, decoupling far from pins | P11 |
| Pairs routed as two separate nets; serpentine only on the longest straight segment with 90° corners | `lengths.ts` | Pair gap not kept; tuning often impossible | P10 |

### Milestone PM3 — manufacturing confidence

- [x] **P12. More DRC checks and waivers.** — `a60415d`
  - New checks: courtyard overlap, silkscreen over pads / exposed copper, annular ring minimum,
    hole-to-hole distance, dangling traces and unused vias (warnings), keep-out areas (P6).
  - Every limit comes from editable rules, as today; a violation can be waived with a recorded reason
    (shown in Review and kept in the project).
  - DRC runs in a Web Worker in the editor, so the canvas stays responsive.
  - The solar MPPT board (KiCad-clean) still gives 0 errors; each new check has a test board that fails it.
  - *Done (2026-11-16).* Reference: the KiCad 8 manual (Board Setup > Violation Severity, which names the
    checks); the method is our own, in `packages/core/src/drcChecks.ts`.
    - **Courtyard overlap** (error): the courtyard graphics of each part per `*.CrtYd` layer (rectangles,
      polygons, circles, and lines / arcs joined into loops; pieces that do not close stand as their convex
      hull); two parts overlap when the shared area is over 0.001 mm² (touching is fine).
    - **Silkscreen over pad** (warning): silkscreen strokes and filled shapes against the pads of the same
      side; a text stands as its box (font height, 0.7 × height per character) until P13 gives the stroke
      font. New rule `silkClearance` (default 0: only silkscreen on a pad is reported).
    - **Annular ring** (error): (diameter − drill) / 2 of vias and plated pads (custom pads skipped), rule
      `annularRingMin` (default 0.1 mm).
    - **Hole to hole** (error): edge-to-edge distance of all drills (vias, plated and unplated pads, slots
      as a segment with a radius), rule `holeToHoleMin` (default 0.25 mm), of any nets.
    - **Trace with an unconnected end** (warning): a trace end whose round end touches no other copper of its
      net on its layer. **Via not connected on two layers** (warning): a via joined to its net's copper on
      fewer than two layers.
    - **Waivers:** `drcWaivers` in the project meta (reason, time, the message at the time), as the ERC
      waivers; Review has Waive / Unwaive on every DRC item and a Waived group with the reasons; `run_drc`
      lists ids and waived items, `waive_violation` / `unwaive_violation` take ERC or DRC ids.
    - **Web Worker:** `apps/web/src/drcWorker.ts`; the editor keeps one worker, checks the newest board again
      when a run ends after the board changed, and falls back to the main thread without workers. The quick
      clash check while dragging stays on the main thread.
    - **Found on the way:** the keep-out check counted a pour whose hole follows a keep-out's edge exactly (as
      KiCad fills them) as inside it, so the solar board had 8 keep-out errors as read; with the geometry
      engine the copper inside the area must now have some area. Review did not list keep-out and part
      outside board violations (missing from its order); all kinds are listed now. The QFN footprint
      generator put the pin-1 dot on pad 1; it now sits beyond the pad's end. The autorouter now keeps
      `holeToHoleMin` between a new via and every other drill, its own net's included.
    - **Benchmark boards** (copies, `apps/cli/bench/drc.ts`): solar MPPT (sample and benchmark copy, as read
      and after a full re-route): 0 errors, 0 warnings. RGB lamp as read: 4 errors that the new checks find
      in the board itself: two pairs of stacked vias (GND at 109.9, 136.8 / 136.9; SDA, two vias at 149.3,
      168.9) and two slight courtyard overlaps (R3 / R4 0.11 mm², U2 / C7 0.07 mm²), plus 3 silkscreen
      warnings. After a re-route the SDA pair is gone; the GND pair belongs to the poured net, which the
      benchmark keeps. They are left for the owner to fix or waive in the project (working rule 1 is about
      regressions; these were there before and were not checked).
    - Limit: the autoplacer moves parts with their reference texts where the footprint put them, so a text
      may end up over a neighbour's pad (a warning; `phase7.test.ts` allows those). Placing reference texts
      clear of pads is left for later.
    - Tests: `packages/tools/test/drc-p12.test.ts` (8 tests: the solar sample is clean, a routed test board
      passes, one failing board per check, waivers through the tools).
- [x] **P13. Silkscreen text in the Gerbers and a third-party check.** — `c4ee81d` (font), this commit (check)
  - Reference and free texts are drawn with a vector stroke font written from scratch (or a permissively
    licensed one) and exported to the silkscreen Gerbers.
  - The Gerbers of both benchmark boards open in a third-party Gerber viewer installed on the owner's
    machine (for example `gerbv` or KiCad's Gerber viewer) with every layer aligned; screenshots attached.
  - *Done (2026-11-16).* The font and its use came first (`c4ee81d`); the third-party check was made with
    v0.4.0 once the owner gave the agent access to KiCad's GerbView.
    - **Font:** `packages/core/src/strokeFont.ts`, drawn for this project: every printable ASCII character
      plus Ω, µ, ° and ±, single strokes on a 4 × 6 grid (descenders to −2), slashed zero; an unknown
      character shows as a box. A text of size h has capitals h tall, characters h apart, lines 1.6 h apart.
    - **Placement:** centred on its position, or `justify` left / right (new rule); rotation as every
      rotation; texts on a bottom layer are mirrored (read from below), or as their `mirror` rule says; texts
      of a part stay upright (turned half round past 90°), as KiCad does.
    - **One geometry everywhere:** the legend Gerbers plot the strokes with a round aperture of the text's
      stroke width (the README note "texts are not in the legend Gerbers" is gone); the editor draws board
      texts with the same strokes (and they can be picked); DRC's silkscreen-over-pad check uses them in
      place of P12's text box.
    - **KiCad import:** a text's stroke thickness becomes `strokeWidth`, `justify left / right` becomes
      `justify`.
    - **Third-party check** (KiCad 10.0.7 GerbView on the owner's machine): the Gerbers and drill files of
      both benchmark boards, exported with v0.4.0 (solar sample; RGB lamp copy with its pours refilled), all
      ten files of each opened together. GerbView reads the X2 file functions of every file (Copper L1 / L2,
      Legend Top / Bot, Soldermask, Paste, Profile, the plated and unplated drills) and every layer lines up
      with the others: pads with their drills and mask openings, the outline around everything, the
      legend texts in the stroke font at their parts. What shows is the boards as they are: on the lamp a
      connector's legend runs past the top edge (the part-outside-board warning) and a few references of
      packed resistors overlap their neighbours (the autoplacer limit noted in P12).

      | Solar: all layers | Solar: legend, outline and drills |
      |---|---|
      | ![GerbView with the ten solar MPPT files: top copper and the ground pour in red, bottom copper in green, the four mounting holes, all aligned inside the outline](media/pm3-gerbview-solar-all.jpg) | ![The same in GerbView with only the legend, outline and drills shown: SOLAR MPPT, PV 1+ 2-, BAT 1+ 2-, NTC, UPDI 3V, JP1 OPEN, LFP 1S / r4 REVIEW and the part references in the stroke font, around the drill holes](media/pm3-gerbview-solar-silk.jpg) |

      | RGB lamp: all layers | RGB lamp: legend, outline and drills |
      |---|---|
      | ![GerbView with the ten RGB lamp files: copper of both sides and the ground pour, aligned inside the rounded outline](media/pm3-gerbview-lamp-all.jpg) | ![The lamp's legend in GerbView: every part reference, turned with its part, next to the drill holes and inside the outline](media/pm3-gerbview-lamp-silk.jpg) |
    - **Fixed on the way:** the CLI named a project opened from KiCad files after the file's whole path, so
      the files in an `export_fab` ZIP carried the path in their names; it now uses the board file's name.
    - Tests: `packages/tools/test/silk-text-p13.test.ts` (glyph set and grid, size / justify / rotation /
      mirror / upright, a part flipped to the bottom has its reference mirrored, every top text of the solar
      board is in its legend Gerber at its place).
- [x] **P14. Teardrops and via stitching.** — `4383c70`
  - Optional teardrops on pad and via entries (rule per net class), filled as copper and checked by DRC.
  - Via stitching for a pour (grid pitch, edge distance), avoiding other copper and keep-out areas.
  - *Done (2026-11-16).* Reference: the KiCad 8 manual (teardrops: where they go, length and width as a
    share of the pad size with a maximum); the shape and the methods are our own.
    - **Teardrops** (`packages/core/src/teardrops.ts`): net rule `teardrops` = off (default) / vias /
      through (vias and plated pads) / all (every pad), and `teardropLength` (default 1 mm). Where a straight
      trace leaves a via or pad of its net, a flare from 0.9 × the pad / via size (at most 2 mm, kept inside
      the pad) at the trace end to the trace width at half the size past the pad edge (at most
      `teardropLength`, leaving some bare trace), its sides two concave curves. A teardrop that would come
      closer than the clearance to other nets' copper (pours left out; they are refilled around it) or into
      a keep-out that forbids traces is tried shorter, then left out (counted as skipped).
    - **As copper:** a filled `polygon` under the net (props `teardrop`, `of`, `trace`); `collectCopper`
      gives it as copper of its net with an area, so DRC, the pours (filled around it), the routers (an
      obstacle, not shoved) and the copper Gerbers (a region) take it in. Teardrops are made again on every
      pour refill (`planPours`), so they follow the routing; one whose trace or pad / via is gone is left out
      of the copper and the drawing until then.
    - **Via stitching** (`packages/core/src/stitch.ts`): grid points every `pitch` (argument or rule
      `stitchSpacing`), aligned to the origin; a via goes where it lies in the net's filled pour on two or
      more layers, `stitchEdge` (default 0.5 mm) plus its radius from every edge of that copper, with its
      clearance from other nets' copper, off every pad, `holeToHoleMin` from every drill, and out of
      keep-outs that forbid vias. Stitching vias are marked `stitch` and replaced by the next run; the pours
      are refilled.
    - **Editor:** Board panel, "Teardrops & stitching": a teardrop mode for every net (a project ruleset on
      `net`; a class or net can set its own), and Stitch with a net and a pitch. **Tools:** `set_teardrops`
      (mode, target selector, length) and `stitch_pour` (net, pitch, edge). The CLI loads the polygon engine
      for them, and for `run_drc` and `project_status` (without it, P12's area tests fall back to rougher
      ones).
    - **Solar board** (copy): teardrops on vias 65, vias + plated pads 80, all pads 189 (34 / 34 / 92 left
      out for lack of room); 0 DRC errors in each case. GND stitched at 5 mm in the editor: 19 vias, DRC clean.
    - Limits: teardrops only on straight traces (not arcs, not across a bend); a trace moved on a board
      without pours keeps its old teardrop until the next refill (B).
    - Tests: `packages/tools/test/p14.test.ts` (shape, modes per class, DRC, Gerber regions, refill, a
      deleted trace, the solar board, stitching grid / edge / keep-out / replace).
- [x] **P15. `.kicad_pcb` export.** — `2a4b312`
  - A board made in Hassassin opens in KiCad 9 / 10 with the same parts, footprints, traces, vias, pours
    and outline; KiCad's DRC on it agrees with ours for the benchmark boards (differences listed and
    explained). Written from the public file format documentation only.
  - *Done (2026-11-16).* Written from KiCad's public file format documentation and example files.
    - **Board file** (`packages/core/src/kicadPcb.ts`): format version 20241229 (KiCad 9.0's, also read by
      KiCad 10), KiCad 9 layer ids, numbered nets. Parts become footprints in their own frame (pads, graphics,
      texts; the reference text as the Reference field, other values as hidden fields; a part on the bottom
      is a B.Cu footprint with mirrored texts); traces, arcs, vias; pours become zones with their outline,
      clearance, thermal settings and priority, and with our fill as the zone's filled areas (each hole
      joined to the outline by a zero-width cut, as KiCad stores them), so the board opens filled as it is
      here; keep-out areas become rule areas; teardrops become teardrop zones; board graphics and texts as
      they are. A footprint keeps its library name; a generated one gets the KiCad library name it maps to
      (as the netlist export, S15), else its own name.
    - **Project file:** one net class per set of net rules (clearance, trace width, via size), with its nets
      by name; the board minimums (trace width, annular ring, hole to hole, edge clearance, via and drill
      size); holes too close and holes on top of each other are errors, as in our DRC.
    - **Editor:** File → "Export KiCad board (.zip)". **Tool:** `export_kicad_pcb` (out: a `.kicad_pcb`, the
      `.kicad_pro` next to it, or a `.zip`). Bench: `apps/cli/bench/kicad.ts` exports boards, runs KiCad's
      DRC (`kicad-cli`) on them, prints both DRCs and reads the file back with our importer.
    - **Importer:** teardrop zones of a KiCad file are left out with a note (our teardrops come from the
      `teardrops` rule), not read as pours.
    - **Third-party check** with KiCad 10.0.7 installed on the owner's machine (`kicad-cli`: DRC and 3D
      render of the exported boards; KiCad 9 is not installed, so the file is checked only as KiCad 10
      reads it):

      | Board (copy) | Our DRC (errors) | KiCad DRC (errors) | Round trip (our importer) |
      |---|---|---|---|
      | Solar MPPT sample | 0 | 0, no warnings, 0 unconnected | 158 pads in place, 395 traces, 43 vias, 2 pours, 4 keep-outs; 0 errors |
      | Fixture MCU, made here (bottom part, 2-layer pour, 27 teardrops, stitching, keep-out) | 0 | 0, 0 unconnected | 69 pads in place, traces / vias / pours equal; 0 errors |
      | Same, C1 moved onto traces | 9 short / clearance + 1 courtyard | shorts / clearances at the same place + the courtyard | — |
      | RGB lamp (pours refilled) | 2 courtyard overlap, 2 hole to hole | 2 courtyards overlap, 1 hole to hole, 1 holes co-located (same places) | 141 pads in place; 4 errors → 4 |

      Differences, explained: KiCad counts a short or clearance once per pair of items (ours once per
      place) and reports copper in a pour of another net as a clearance of 0; KiCad also checks the solder
      mask (a mask opening over two nets), silkscreen against silkscreen and silkscreen against the board
      edge, which we do not (our nearest: a part outside the board); KiCad warns that a generated footprint
      differs from the KiCad library footprint of the same name (expected: it is ours).
    - **Found and fixed on the way:** KiCad measured a pour 0.2985 mm from the round test pads of the lamp
      (rule 0.3 mm): round pads were polygons of too few sides (18 for a 1.5 mm pad, chords 11 µm inside the
      circle, more than the 10 µm margin the pours add). Round pads and rounded corners now have as many sides
      as keep the chords within 4 µm of the true arc. The lamp project's stored pour has the old shape until
      it is refilled.
      Then, on the solar board with its pours filled here (not KiCad's fill), KiCad found the GND pour on
      three pads of U1: custom pads were taken as their small anchor square in the copper (DRC, pours,
      Gerbers), though drawn with their real shape. A custom pad is now its own polygon everywhere; the
      solar board with teardrops and pours refilled here is clean in both DRCs.
    - Limits: custom pads keep their first shape only (as the importer reads them); trapezoid pads are
      written as rectangles (with a note); footprints are not linked to schematic symbols (no `path`), so
      KiCad's "update PCB from schematic" sees them as unlinked; our fill is written as it is (refilling in
      KiCad gives KiCad's own fill).
    - Tests: `packages/tools/test/kicad-pcb-p15.test.ts` (hole joining, the file and project contents, the
      round trip of a board made here and of the solar board, the tool; with KiCad installed: KiCad's DRC
      on the solar board, on a board made here and on a broken one).

**PM3 done when:** every item above is checked.

## 4. Out of scope

- Schematic work (covered by [04-schematic-improvements.md](04-schematic-improvements.md); S18
  back-annotation stays there).
- Blind / buried and micro vias, HDI stackups, per-area (rigid-flex) stackups.
- Signal and power integrity simulation, thermal simulation; field-solver impedance (the calculator stays
  an estimate).
- Tabbed routing (small copper tabs on DDR traces in the pin field); it needs simulation to size the tabs.
- Fully topological (rubber-band) routing; noted for a later agreement (see P8e).
- Manufacturer STEP models and STEP export (the 3D view keeps its courtyard boxes).
- Panelization, ODB++ / IPC-2581 export.
- Import from or export to Altium, Eagle, EasyEDA, OrCAD.

## 5. Working rules (binding for the implementer)

The working rules of [04-schematic-improvements.md](04-schematic-improvements.md) section 5 apply
unchanged (clean room, permissive dependencies, English in the repository, every change through the
command layer, editor actions also as tools, no regressions, order of this document, honest reports),
plus:

1. **No regressions on real boards:** the solar MPPT board keeps 0 DRC errors, its drill files still match
   `kicad-cli` and its netlist still matches KiCad's; the RGB sleep lamp board keeps 0 DRC errors.
2. **Benchmark copies only:** measurements run on copies of the `.data` projects in a scratch folder.
3. **Algorithms written from scratch:** routing, shoving and placement methods are taken from published
   papers and textbooks only, never from the source of another PCB tool.
4. **Parallel work with the schematic agreement.** The schematic work (S17, S18) runs at the same time on
   another machine. To keep the two from getting in each other's way:
   - PM2 works on its own branch per item, rebased on `origin/main` before it starts and before it is
     merged; `pnpm typecheck` and `pnpm test` pass on the rebased branch before merging.
   - Files owned by PM2: `packages/core/src/autoroute.ts` (and new modules next to it, e.g.
     `packages/core/src/route/`), `autoplace.ts`, `lengths.ts`, `apps/web/src/ui/board.ts`, new worker
     files under `apps/web/src/`, `apps/cli/bench/`, new test files, and this document.
   - Shared files, changed as little as possible: `packages/tools/src/tools.ts` (only the `autoroute`,
     `auto_place`, `tune_length` and `net_lengths` entries), `packages/core/src/index.ts` (export lines
     added at the end), `packages/core/src/ruleDefs.ts` (new rules added at the end, only if needed).
   - Not touched by PM2: ERC, schematic, symbol, KiCad import / export and sync files
     (`erc.ts`, `schematic*.ts`, `sch/`, `sync.ts`, `kicad*`, `symbol*`), `inspector.ts`, and
     [04-schematic-improvements.md](04-schematic-improvements.md).
   - `docs/02-roadmap.md` and the README are updated once, at the end of PM2, in their own section.
   - P16 adds a pin property that schematic files will later show; until S17 / S18 are merged it is
     added without changing schematic files (a new core module computes net classes; `sync.ts`,
     `symbolEditor.ts` and the footprint generator are left alone).
   - If a PM2 item turns out to need a file outside these lists, the implementer asks the owner first.

## 6. Verification

| Kind | Used for |
|---|---|
| Automated tests (Vitest) | Connectivity identity after moves (P2, P3, P9), router results and DRC on fixed boards (P4, P8–P11), new DRC checks (P12), file output (P13, P15) |
| Browser check | Every interactive item (P1–P7, P9, P10), with screenshots attached to the milestone notes |
| Benchmark run | P8, P11: the two benchmark boards, before / after table in this document |
| Third-party check | P13: Gerber viewer; P15: KiCad installed on the owner's machine |

## 7. Definition of done (per milestone)

- Every item of the milestone checked in this document, with its acceptance criteria met.
- `pnpm typecheck` clean, `pnpm test` passing, `pnpm build` succeeding.
- `docs/02-roadmap.md` and the README updated; a short demo (screenshots or video) added.
- A tagged release with notes listing what changed and what is still limited.

## 8. Progress tracking

The checkboxes in [section 3](#3-scope) are the status. The implementer ticks an item in the same commit
that completes it, and adds the commit id after the item name.

## 9. Change process

- Adding, removing or changing an item needs the owner's approval in writing (chat or commit).
- Every approved change is recorded below, with the date and a short reason, and the document version
  goes up (0.2, 0.3 …).

### Change log

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-11-12 | First draft | — |
| 0.2 | 2026-11-12 | Approved as written, with milestone PM2 (automatic placement and routing) done before PM1. Reason: the autorouter was the first request and does not touch files of the schematic work running at the same time. | Owner (widjis), in chat: "Setuju, PM2 dulu" |
| 0.3 | 2026-11-12 | PM2 detailed after a study of the v0.0.3 code: P8 split into P8a–P8g (harness, per-net clearance, per-net routing, negotiated congestion, smoothing, cost tuning, verification and Web Worker); P9 and P10 limited to the core and the autorouter, their hand-routing parts moved to P4; dependencies on P5 / P6 resolved; RGB lamp baseline recorded; study notes added; working rule 4 for parallel work with the schematic agreement. Owner's findings added: soft corners only (no 90° or acute corners, 45° or arc, human-like pad entry and bundles) in P8e / P8f; new item P16, signal classes from pin metadata driving the layout rules. Owner's revision: perpendicular routing (top horizontal, bottom vertical) with `routeDirection`, fanout first and reference-plane cost in P8f; P10 rewritten with differential-pair rules (impedance width / gap, coupled routing, symmetric vias and breakout, skew as delay per layer, tuning rules, 3W spacing, interface presets); tabbed routing and field solvers out of scope. | Owner (widjis), in chat: "Setuju, commit" |
| 0.4 | 2026-11-12 | P8e: the corner style becomes a choice, rule `cornerStyle` = `45` (default) / `arc` / `90`, with acute corners never made in any style; acceptance per style. | Owner (widjis), in chat: "harusnya itu optional … pilihan belokan melengkung, 90 degree atau 45 degree", then "ok, lanjut P8e" |
| 0.5 | 2026-11-14 | P4 (PM1): live preview of the autorouter added, its traces drawn as an overlay while it routes. | Owner (widjis), in chat: "ya, masukkan live preview ke PM1 bareng P4" |
| 0.6 | 2026-11-15 | PM1 reopened: P6b, drawing as in EAGLE (bend styles, dashed guides, miter, corner and edge editing, pour properties) with production manuals as references; P17, copper coloured by net (KiCad net colours, Pulsonix / Easy-PC "Use Own Colour"). | Owner (widjis), in chat: "Yes, add and start" |

## Approval

By approving, the owner agrees to the scope, the acceptance criteria and the working rules above.

| Role | Name | Date | Version approved |
|---|---|---|---|
| Owner | widjis | 2026-11-12 | 0.2 |
| Owner | widjis | 2026-11-12 | 0.3 |
| Owner | widjis | 2026-11-12 | 0.4 |

Approval was given by the owner in the working chat ("Setuju, PM2 dulu" — "Agreed, PM2 first")
and recorded here by the implementer. Version 0.3 was approved in the same chat ("Setuju, commit" —
"Agreed, commit").
