# Work agreement: an agent that sees the board, and comments it acts on

| | |
|---|---|
| Document | `docs/10-agent-eyes.md` |
| Version | 0.4 |
| Status | **Approved (owner, 2026-12-27); in progress** |
| Owner | Repository owner (widjis) |
| Implementer | AI coding agent working in this repository |
| Based on | Hassassin PCB at `13e4d82` (after K8) |

This document proposes a feedback loop between the owner, the agent and the board: the owner points at an
object and says what is wrong, the agent sees what its changes do, and every important position has a reason
that can be checked. Once approved (see [Approval](#approval)), the implementer works through it in order;
changes only happen through the [change process](#9-change-process).

## 1. Goal

The owner clicks a capacitor, writes "too far from U1", and the agent knows which part is meant, moves it,
sees that the distance went from 6.2 mm to 1.4 mm and that DRC is still clean, and answers with those
figures. Asked "why is this here?", the project answers with a rule, its source and the measured value, not
with a sentence that only sounds right.

## 2. Background

What the code does today (read at `13e4d82`):

| Area | Today |
|---|---|
| Comments | A thread sits on a point of the board or a sheet (`space`, `sheet`, `x`, `y`); replies, resolved and *blocking* exist. It does not follow a part that is moved, and is typed into the browser's plain prompt |
| Agent and comments | No tool reads or answers a comment. The Review stage only counts the open blocking ones |
| Moving a part | `move_part` returns the part and how many traces followed. Nothing says whether the place got better or worse |
| Automatic placement | `auto_place` weighs net length, overlaps, decoupling, blocks and edge connectors (05, P11). It reports totals before and after; the weighing of one part stays inside |
| Pictures | No tool gives the agent a picture of the board or a sheet. It works from coordinates, DRC and ERC |
| Knowledge | The agent relies on what its model happens to know, plus a few lines in its instructions (blocks, decoupling next to an IC). No written rules per kind of component, with sources, that it can look up or be checked against |
| Reasons | The decision log (06, A13) records what the agent did. A part does not carry why it is where it is |

So the agent places parts without seeing the result, and the owner has to describe a place in words.

**Where the ideas come from.** The owner asked for both: an agent with real feedback on its placement, and
comments on any object. They follow from the gaps above. A comparison on 2026-12-27 read only the public
pages of another product (its home page, terms and published summary). Its terms forbid using it to build a
competing product, so it was not opened or used, and nothing here describes how it works.

## 3. Scope

Three milestones, in order. Each item has acceptance criteria that can be checked; an item is done only when
all of them pass.

### Milestone EM1 — comments on objects

- [x] **E1. A comment belongs to an object.**
  - *Comment…* on the right-click menu and in the inspector, for a part, pin, pad, trace, via, net, wire,
    copper area, drawing or a selection of several; and, as today, for a point or a dragged area.
  - The thread keeps the objects and the place on them. Its pin follows when they move, turn or change side.
    A comment on a part or net shows in the schematic and on the board.
  - An object that is deleted, or a trace that is routed again, does not take the comment with it: the thread
    stays at its last place, marked as no longer attached, and can be attached again. A trace also keeps its
    net, so the comment falls back to the net.
  - Written in a small box at the object, not in a browser prompt. The Comments panel filters by open,
    blocking, object and author; a click goes to the object.
  - Old comments keep working as points. The *comment* role may do this too, and still changes nothing else.
  - Acceptance: tests for moving, turning, flipping, deleting, routing again, *Update PCB* and undo; an old
    project opens with its comments unchanged; two people see the same thread; browser check in both themes.
  - *Built (2026-12-27)*: right-click an object (the part, the pad under the pointer, its net, the selection or
    the place), *Comment…* in the inspector, or C and then a click or a dragged area. A small box at the object
    takes the text. The pin follows moves, turns and flips, and stands at the part's symbol, the pad's pin or
    the net on the other side of the project. Before an object is removed, by whoever, its threads note where
    it stood, in the same undo step; the panel says *no longer attached* and *Attach to selection*. A trace
    keeps how far along it the comment is, and leaves it on the net. The panel filters by state, author and
    object. Commenters may write, settle and attach threads, but no longer change other people's words, and
    what they write is marked as theirs (checked by the server). Old comments stay points.
- [x] **E2. The agent reads and answers comments.**
  - Tools: list the comments (open ones first, with their objects, place and replies), reply, and add one.
    `project_status` says how many are open.
  - *Ask the agent* on a thread sends that thread with its objects; *Work on open comments* takes them one by
    one. What the agent may change follows its autonomy level (06, A13), as for any other request.
  - The answer names what changed and the measured values before and after (E3, once it exists) and the
    result of the check. A comment that is unclear or would break a rule gets a question or the reason, not a
    silent change.
  - **Only a person resolves a thread.** The agent marks it *answered*.
  - Only comments of people with the edit role can start work. A comment from others is read as information,
    as is text quoted from a datasheet.
  - Also sent with a normal message to the agent: what is selected at that moment, shown as a chip that can
    be removed.
  - Acceptance: tests of the tools and roles; a comment on a capacitor leads to a change of that capacitor
    and an answer; a viewer's or commenter's text starts nothing; the agent cannot resolve a thread; the same
    works through MCP.
  - *Built (2026-12-27)*: tools `list_comments`, `reply_comment`, `add_comment`; the counts in `project_status`;
    *Ask* on a thread and *Work on N open comments* in the panel; the selection chip above the message box. Every
    message in a thread carries who wrote it: an editor, a commenter, an agent, or unknown (written before roles
    were kept), and only an editor's words are given to the agent as a request. A reply of an editor takes a
    commenter's comment up. The browser sends only which threads and objects are meant; the server reads their
    text from the project and refuses a thread nobody with the edit role asked for. Whatever tool it uses, an
    agent cannot resolve a thread, or change or remove what a person wrote: the tools refuse it and so does the
    server. Tested with a scripted model and through MCP, not yet with a real one. The measured values in the
    answer come with E3.

### Milestone EM2 — eyes that measure

- [x] **E3. Placement measures.**
  - One module in `packages/core` measures a placement. Every measure has a name, a definition written in this
    document when it is built, a value, and the objects it was taken from. First set:

    | Measure | What it says |
    |---|---|
    | Decoupling distance | Supply pad of the capacitor to the supply pin it serves |
    | Switching loop | Area enclosed by the pads of a regulator's hot loop (input capacitor, switches, ground) |
    | Crystal distance | Crystal and its load capacitors to the oscillator pins |
    | Feedback and sensitive nets | Distance to switching nets and inductors |
    | Heat and sensors | Distance from parts with a stated loss to temperature sensors and electrolytic capacitors |
    | Connectors | Distance to the board edge and whether they face out |
    | Pairs and long nets | Ratsnest length of differential pairs, clocks and high-current nets |
    | Density | Room left for tracks round fine-pitch parts and between blocks |

  - A target comes from the project's rules, a datasheet (with its page) or a general rule of thumb, and says
    which. Without a target the value is given without a verdict; nothing is guessed.
  - New tool `placement_report`: for the board, a block or a part. `move_part`, `auto_place` and flipping
    return the measures that changed, before and after, better or worse.
  - The Board panel shows the same list; a click goes to the objects.
  - Acceptance: every measure tested on a made-up layout whose value is worked out by hand; moving a part
    reports exactly the measures it changes; the report for the RGB lamp takes under 0.5 s.
  - *Built (2026-12-27)*: `packages/core/src/placement.ts` with the measures below; tool `placement_report`;
    `move_part`, `move_items`, `flip_part` and `auto_place` return the measures they changed, a broken limit first;
    *Placement* in the Board panel. The lamp takes 6 ms, the solar board 5 ms (18 ms the first time). Copper to
    copper is measured pad edge to pad edge as seen from the top, and a value over both sides says so. The
    limits come from E3a. Not measured: how hot a part gets, which end of a radio module holds the antenna, and
    whether a connector is meant to be at the edge. The loss of a part is its property `PowerLoss` (W), the way
    a connector opens its property `Faces` (degrees), where its outline does not show it.

    | Measure | Unit | Better | Definition |
    |---|---|---|---|
    | Decoupling distance | mm | lower | For an integrated circuit and one of its supply nets: from each supply pin to the nearest pad on that net of a ceramic capacitor to ground, edge to edge; the largest of its pins. Capacitors up to 1 µF count first; larger ones when there is none, and always for regulators and chargers. |
    | Bootstrap distance | mm | lower | From the bootstrap pin of a converter to its bootstrap capacitor, edge to edge. |
    | Switching loop | mm² | lower | Area of the smallest convex outline round the pads of the loop whose current is switched: the supply and ground pads of the converter and of its capacitor, and of the diode where one does the switching. The capacitor that gives the smallest area counts. |
    | Crystal distance | mm | lower | From each pad of a crystal to the oscillator pin on the same net, edge to edge; the larger one. |
    | Load capacitor distance | mm | lower | From a load capacitor to the crystal pad on the same net, edge to edge. |
    | Feedback distance | mm | lower | From the feedback pin of a regulator to the farthest resistor pad on its feedback net, edge to edge. |
    | Sensitive net to switching | mm | higher | From the pads of a feedback, sensitive, clock-input or analog net to the nearest pad of a switching net or the body of an inductor on one, edge to edge. Pads of one part are not compared with each other. |
    | Heat to sensitive part | mm | higher | From a part with a stated loss (property PowerLoss, in watt) to a sensor or an electrolytic capacitor, body to body. |
    | Connector to board edge | mm | lower | From the body of a connector to the nearest point of the board outline; 0 when it reaches or passes it. |
    | Connector facing | ° | lower | Angle between the way a connector opens and the way out to its nearest board edge. The opening is the side its body reaches past its pads, or its property Faces (degrees, counter-clockwise from the right, before the part is turned). Not measured for connectors that open upwards. |
    | Length of a critical net | mm | lower | Shortest tree of straight lines through the pad centres of a differential pair, clock, high-speed, switching or high-current net. |
    | Pair mismatch | mm | lower | Difference between those lengths of the two nets of a differential pair. |
    | Room round a fine-pitch part | mm | higher | For a part with pads 0.65 mm apart or closer (centre to centre): from its body to the nearest other body on the same side. |
    | Gap between blocks | mm | higher | Between two blocks of the schematic (group boxes, or sheets): the smallest distance between a body of the one and a body of the other on the same side. |
    | Protection to connector | mm | lower | From an ESD or surge protection part to the nearest connector pad on a net it protects, edge to edge; also through a fuse, a bead or a resistor in between. |
    | Protection: connector against chip | % | lower | That distance as a share of the distance from the protection part to the nearest chip pad on the same net. Over 100 % the chip is nearer to the protection part than the connector is. |
    | Gate driver to transistor | mm | lower | From the output of a gate driver to the gate it drives, edge to edge, directly or through one resistor in between. |
    | Shunt to its amplifier | mm | lower | From a current shunt to the nearest sense pin of a chip, edge to edge, directly or through one resistor in between. |
    | Ceramic capacitor to edge or hole | mm | higher | From the body of a ceramic capacitor to the nearest board edge or mounting hole, where the board bends most. |
    | Radio module to board edge | mm | lower | From the body of an antenna or radio module to the nearest point of the board outline; 0 when it reaches or passes it. Which end holds the antenna is not known to the program. |
    | A better turn of a small part | mm | lower | For a part with two pads: how much shorter its connections would be if it were turned on the spot, in straight lines from each pad to the nearest pad of another part on its net (nets with a pour left out). Listed from 1 mm on, and only when the turned part has room there. |
    | Board fill | % | lower | Area of the bodies on one side as a share of the board area. |
- [x] **E3a. The placement rulebook.** (Added in 0.2, asked for by the owner.)
  - The knowledge of how each kind of component is placed and connected, written down as data in the
    repository: decoupling capacitors, linear and switching regulators, crystals, microcontrollers, USB and
    other connectors, ESD protection, antennas and radio modules, analog front ends and sensors, current
    shunts, MOSFETs and gate drivers, battery chargers and fuses, relays and other coils, mounting holes.
  - Each rule says: which components it is for, what to do, why, the measure of E3 that checks it with its
    limit (or *not measurable*), how strict it is (must / should), and its source. Sources are standards,
    datasheets and application notes, in our own words with the page; nobody's text is copied.
  - What is more specific wins: the part's own datasheet, then the project's rules, then the rule for its
    kind, then the general one. Where two disagree, the agent says so.
  - The kind of a component comes from its pins, value, nets and part data, and can be corrected by the user;
    an unknown kind gets the general rules only, and the report says so.
  - New tool `placement_rules`: the rules for a part or a kind. The agent reads the ones for the parts at hand
    before it places them, not the whole book. The user reads the same rules in the app, switches one off or
    changes its limit for a project.
  - A new rule enters the book only with a source and the owner's approval. Rules learned from the owner's
    corrections are 08.
  - Acceptance: every rule has a source that was opened and checked; each measurable one has a layout that
    passes and one that fails; the kinds are right for every part of the RGB lamp and the solar MPPT board; a
    datasheet rule wins over a general one; with the rulebook the agent names the rule it followed.
  - *Built (2026-12-27)*: `packages/core/src/placementRules.ts` with 29 rules, 20 of them tied to a measure and
    8 with a limit. Every source was opened and the page checked; where it says "as close as possible" and no
    number, the value is shown without a verdict. Tool `placement_rules` (parts or a kind); `set_placement_limit`
    keeps a limit from the datasheet of one part, only with its page. In the app: *Rules for the parts here* in the
    Board panel, where a rule is switched off or its limit changed for the project, and *Kind* in the inspector.
    The order is datasheet of the part, project, kind, general; the limits that lost are named beside the value.
    Kinds checked by hand on every part of the lamp and the solar board. Not yet tried with a real model.

    | Limit | For | Source |
    |---|---|---|
    | Decoupling distance ≤ 5 mm | every part | TI SLVA959B, Best Practices for Board Layout of Motor Drivers, page 20 |
    | Ceramic capacitor to edge or hole ≥ 5 mm | decoupling-capacitor, bulk-capacitor, capacitor, bootstrap-capacitor, load-capacitor | Vishay 49088, technical paper on flexure of multilayer ceramic capacitors, page 2; Murata, Strain Crack Mechanism and Preventive Measures for Multilayer Ceramic Capacitors, section 5 |
    | Crystal distance ≤ 12 mm | crystal | Microchip dsPIC33A online documentation, External Oscillator Layout Guidance, section 2.6; ST AN2867 Rev 25, Guidelines for oscillator design, page 45 |
    | Protection: connector against chip ≤ 100 % | esd | TI SLVA680A, ESD Protection Layout Guide, pages 4 and 9 |
    | Pair mismatch ≤ 3.8 mm | usb-connector | TI SPRABT8A, AM335x and AM43xx USB Layout Guidelines, page 3 |
    | Radio module to board edge ≤ 0.5 mm | radio-module, antenna | Espressif, ESP-WROOM-02 PCB Design and Module Placement Guide, pages 2, 4 and 5 |
    | Heat to sensitive part ≥ 7.6 mm | sensor | TI SNOAA01, Ambient Temperature Measurement Layout Considerations, page 1, table 1; TI SNOA967A, Temperature sensors: PCB guidelines for surface mount devices, page 13 |
    | Decoupling distance ≤ 1 mm | gate-driver | TI UCC27624 datasheet (Rev. E), page 24 |

    Two of these are our reading of words, and say so: *Protection ≤ 100 %* ("much further" gives no number) and
    *Radio module ≤ 0.5 mm* ("at the edge").
- [x] **E4. A reason for a position.**
  - A part can carry reasons: the measure or rule, its limit, the source (datasheet page, project rule, rule
    of thumb, the owner's comment) and who set it. The agent sets them when it places a part on purpose.
  - The inspector shows *Why here*, with the value measured now beside the limit. When a move breaks a
    reason, the user sees it at once and the Review tab lists it; it is a warning, never a block.
  - A reason that cannot be measured is allowed as a note and shown as such, never as checked.
  - Reasons stay with the part through *Update PCB*, copying and undo, and in the `.hpcb` file.
  - Acceptance: tests of the above; a moved part shows its broken reason and is clean again when put back; a
    thread that led to a move is linked from the reason.
  - *Built:* `packages/core/src/reasons.ts`. A reason lies in the data of the part, so undo, the file and working
    together need nothing of their own; a footprint swap (*Update PCB*, library update) hands it on, and a copy gets
    its own. A reason is checked by any placement measure or by the distance to one other part (pads on a shared
    net edge to edge, else body to body). When that part is copied along, the distance goes to its copy; when it is
    not, the reason becomes a note. When the other part or the measure is gone, the reason counts as broken and says
    *no longer measured*, not as kept.
  - *Why here* in the inspector adds and removes reasons and shows the value beside the limit; *Review* lists the
    broken ones as warnings, and the status line says it when a change breaks one. Every tool that moves parts
    returns `reasonsBroken` and `reasonsKeptAgain`, `run_drc` lists the broken ones, and `list_reasons`,
    `set_reason` and `remove_reason` are for the agent. It has to name its source (a rule that exists, a document
    with a page, a comment thread, a requirement) and cannot change what a person wrote, whichever tool it uses.
  - A supply pin is known from the schematic; on a board opened without one the decoupling measure has nothing to
    say, so a reason there takes the distance to the part instead.
- [ ] **E5. Proof that the eyes help.**
  - A benchmark places the same boards with and without E3, E3a and E4, same model and instructions otherwise, at
    least three runs each, on boards with parts cleared: the RGB lamp, the solar MPPT board and one more
    chosen by the owner.
  - Compared: the measures of E3, share of connections routed, vias, copper length, DRC errors, steps and
    tokens. All runs are reported, also the bad ones.
  - The runs use the owner's agent subscription, so the implementer says how many runs are planned and asks
    before starting.
  - Acceptance: the figures are in this document. If the result is not better, the item stays open and the
    owner decides whether to change or drop it.
  - *Built:* `apps/cli/bench/placement.ts`. A copy of the board is cleared (every part but the
    locked mounting holes below the board, copper off except ground pours, reasons off), the agent places it over MCP in one of three
    setups, then the same autorouter routes it and the program measures. `without`: no placement tools, and the measures
    taken out of every answer and description; `with`: E3, E3a and E4; `pictures`: `view_board` as well. Routing and the review of E7
    are hidden in all three. A run that changes the netlist or moves a hole is marked. The measures of E3 are what `with` is
    told to look at, so an improvement there is expected; routing, vias, copper and DRC are the independent figures.
  - Tried without a model (`--agent auto`, auto_place over the same connection).
    That showed a fault in the autorouter, now mended: it took all pieces of one pour, on both layers, for one island and called pads on
    different pieces connected. On the lamp it reported 108 of 108 connections routed while 36 to ground were
    open; now none is. The twelve router fixtures give the same results as before.
  - *First two runs, 2026-12-27, not valid:* solar, `without` and `pictures`, Codex 0.167.1 with gpt-6.3-astra at low effort.
    Codex refused every tool that writes ("requires approval, but approval policy is never"), so no part was placed and the
    runs say nothing about the eyes. They took 312,000 and 386,000 input tokens (278,000 and 350,000 of them cached), 840 and
    1,761 output tokens. The benchmark now allows the Hassassin tools on the run's own copy, leaves out the owner's other
    tool servers, account apps, shell and web, and marks a run with refused writes as not valid. Checked with a
    local stand-in for the model, which moved a part.
  - *Runs of 2026-12-27:* three per setup on two boards, one with pictures; all valid, all listed. Codex 0.167.1, gpt-6.3-astra, low effort.

    | Board | Setup, run | Over limit (E3) | Connections routed | Vias | Copper mm | DRC errors | Steps | Tokens in (cached) / out |
    | --- | --- | --- | --- | --- | --- | --- | --- | --- |
    | lamp | as it came | 4 of 20 | 108 of 108 | 47 | 1269 | 2 | – | – |
    | lamp | `with` 1 | 0 of 20 | 108 of 108 | 42 | 981 | 0 | 131 | 314,458 (289,472) / 2,385 |
    | lamp | `with` 2 | 0 of 20 | 108 of 108 | 40 | 1052 | 0 | 132 | 332,555 (308,704) / 2,007 |
    | lamp | `with` 3 | 0 of 20 | 108 of 108 | 39 | 989 | 0 | 120 | 279,462 (256,586) / 2,002 |
    | lamp | `without` 1 | 5 of 20 | 108 of 108 | 33 | 873 | 0 | 105 | 269,319 (247,521) / 2,038 |
    | lamp | `without` 2 | 2 of 20 | 108 of 108 | 40 | 957 | 0 | 92 | 280,995 (259,211) / 1,831 |
    | lamp | `without` 3 | 3 of 20 | 108 of 108 | 36 | 924 | 0 | 110 | 252,371 (230,740) / 1,821 |
    | solar | as it came | 3 of 32 | 72 of 76 | 34 | 490 | 0 | – | – |
    | solar | `pictures` 1 | 0 of 32 | 70 of 76 | 34 | 420 | 0 | 145 | 418,600 (392,652) / 2,923 |
    | solar | `with` 1 | 0 of 32 | 66 of 76 | 28 | 452 | 0 | 179 | 396,594 (370,028) / 2,981 |
    | solar | `with` 2 | 0 of 32 | 61 of 76 | 32 | 440 | 0 | 165 | 455,311 (429,412) / 3,186 |
    | solar | `with` 3 | 0 of 32 | 69 of 76 | 34 | 468 | 0 | 164 | 436,985 (410,886) / 3,147 |
    | solar | `without` 1 | 9 of 32 | 72 of 76 | 31 | 452 | 0 | 158 | 419,616 (393,977) / 3,104 |
    | solar | `without` 2 | 3 of 32 | 66 of 76 | 41 | 510 | 0 | 179 | 392,491 (366,946) / 2,851 |
    | solar | `without` 3 | 7 of 32 | 71 of 76 | 31 | 462 | 0 | 143 | 522,837 (498,185) / 3,011 |

    What they say:
    - The limits of E3 are met in all seven runs with the eyes and in none of the six without (2 to 5 over on the lamp, 3 to 9
      on solar: decoupling, capacitors near edges and holes, ESD, antenna).
    - Routing is not better. Lamp: everything is routed either way, but with the eyes it takes on average 40 vias and 1,007 mm
      against 36 and 918. Solar: 10.7 connections stay open on average against 6.3; copper and vias are lower there, partly
      because less is routed.
    - Most of the open ones on solar are ground (7, 9, 5 with; 2, 7, 4 without), where the router is known to leave pads on cut-off
      pieces of a pour. The others are 3, 6, 2 with and 2, 3, 1 without, several of them at the charger U1 (BTST, PMID, REGN).
      Capacitors packed so close that its pins cannot get out would explain that; it has not been checked.
    - Tokens: 15 % more on the lamp, 3 % fewer on solar.
    - Pictures are untested: the one run that had `view_board` never called it.
    - Three runs per setup show the difference in the limits; the differences in routing are within the spread between runs on solar.

    So the eyes make the agent keep the rules, and do not make the board route better. By the acceptance above the item stays open
    and the owner decides. The third board has not been run.
  - *Router mended, the same placements routed again, 2026-12-27* (`placement.ts again`, no new agent runs; the owner's choice).
    Most of what stayed open on solar was the router's doing, not the placement's:
    - It saw the pours as they were before its own traces cut them, so pads ended on cut-off pieces of ground. It now refills,
      looks what is open, and routes that too, up to three passes (`planCheckedRoute`).
    - A chip's pad on top and a capacitor's pad under it on the bottom were taken for one connected piece. A ratsnest end now
      says on which layers it is.
    - A fan-out stub that ran right into the next pad of its net counted as the connection but was never written.
    - The width of an L-shaped pad was taken from its box, so the trace was not narrowed and could not leave (U1 pin 16, open in every run).

    Solar (the lamp gives the same figures as before):

    | Setup, run | Open before | Open now | Vias | Copper mm | DRC errors |
    | --- | --- | --- | --- | --- | --- |
    | as it came | 4 | 1 | 37 | 486 | 0 |
    | `pictures` 1 | 6 | 3 | 41 | 446 | 0 |
    | `with` 1 | 10 | 3 | 32 | 460 | 0 |
    | `with` 2 | 15 | 5 | 37 | 451 | 0 |
    | `with` 3 | 7 | 6 | 35 | 458 | 0 |
    | `without` 1 | 4 | 3 | 36 | 465 | 0 |
    | `without` 2 | 10 | 7 | 42 | 509 | 0 |
    | `without` 3 | 5 | 2 | 33 | 468 | 0 |

    On average 4.7 connections stay open with the eyes and 4.0 without (10.7 and 6.3 before), with 35 vias and 456 mm against
    37 and 481. So on solar the board routes about as well either way, and on the lamp the eyes cost 4 vias and 10 % copper. What
    is still open is mostly ground, and pins of the charger U1; the router reports no free path for them. That the parts there
    are packed too close is likely but not checked.
  - *Open connections made visible, pours last, 2026-12-27* (asked for by the owner while looking at `with` 2).
    - A thin line for an open connection got lost on the pours. The last 25 or fewer are now drawn in yellow with a dark edge
      and a ring at each end. The DRC names the two pads of each (`unrouted`) and selects them.
    - New DRC warning `detour`: a net without a pour whose traces are more than three times as long as its pads are apart, and
      more than 20 mm longer. It found the switching node SW2 of `with` 2: 60 mm of trace for pads 7.5 mm apart.
    - If something stays open, the router routes the board a second time with the outer pours emptied, so ground is routed as
      traces and the pours come last, and keeps the result with fewer open. Pours last on every board was tried and
      dropped: on the `mcu` fixture two connections and the order of a bus were lost. Same machine, open before → now:
      `with` 1 3 → 2, `with` 2 5 → 5, `with` 3 6 → 4, DRC errors 0. The second routing takes longer (77 to 150 s with three
      boards at once). The lamp routes completely, as before.
    - Agents (in the app, over MCP, docs/03) are told: route every net first, ground included, read what is open from the
      DRC, pour last, check again, and never call a board routed from a picture.
    - `with` 2 can be routed completely: one of several tries reached 0 open with 0 DRC errors and SW2 at 9.6 mm. The router does
      not find that by itself yet.
  - *Three decisions made checkable, 2026-12-27* (named by the owner on the same board: a text under a connector, resistors
    lying the wrong way, every trace equally wide):
    - DRC warning `textUnderPart`, and `tidy_texts`, which moves such a text to the nearest free spot: 15 mm at most, 3 mm
      for the reference of a part. Auto-place does it in the same undo step.
    - Placement measure "A better turn of a small part": the angle and the millimetres it saves, for parts with two pads.
    - Current: where nobody gave one, a net at a fuse takes the fuse's rating, passed on through a diode in series.
      `classify_nets` turns it into a width (2 A: 0.8 mm). The router joins what carries the current first, at that width;
      a resistor on the net hangs on by 0.25 mm. `review_design` follows the current from pad to pad and names a path
      that is too thin, but not a thin branch.
    - On `with` 2, with the three applied: 0 open, 0 DRC errors, no hidden text; solar input and battery at 0.8 mm (were
      0.25). Still too thin close to the charger: BAT_CHG and VBUS, three places each, 0.2 mm where 0.8 mm is wanted.
      The original board has the same two findings. Closing the last connection took five tries on chosen nets, so the
      router still does not finish this board by itself.
  - *Labels belong to their part, 2026-12-27* (after the agent moved the connectors, "BAT 1+ 2-" stood beside the UPDI
    header, and the battery terminal had no label):
    - A text is a label of the part it names: by its property `labelFor` (`add_text` with `for`), else the one reference in
      it, else the one connector whose value or nets have all its words. Titles belong to nothing.
    - A label beside its part (3 mm) goes along when the part is moved, by hand or by an agent, in the same undo step.
      It does not turn with the part.
    - DRC: `labelAway` (warning: away from its part or beside another one) and `labelPoles` (error: + and - reversed, for
      connectors with two pads of which one is ground).
    - `tidy_texts` puts labels back beside their part and gives + and - a mark of their own at each pole.
    - On `with` 2 the DRC found six labels away from their part, one of them also reversed; `tidy_texts` settled all of them.
      The board as its author drew it gives none.
    - Not checked: a connector without any label. Agents are told to label every connector a person wires.
  - *References arranged together, 2026-12-27* (asked for by the owner): `arrange_labels` and the button **Arrange labels**
    in the Board panel show the reference of every part and place all of them at once (`core/arrangeLabels.ts`):
    - Places on four sides, lying or standing; none under a part, on a pad or hole, over other silkscreen or off the board.
    - A label must be nearer to its own part than to any other. Then count: a clear lead over parts of the same kind, lying
      rather than standing, not over the hole of a via, alike along a row.
    - The part with the fewest places goes first and may push others out; a fuse, connector or chip wins from a resistor or
      capacitor. Letters are 0.8 mm, 0.7 mm where that finds no room.
    - Tidiness counts: centred on the part or flush with its end, labels next to each other on one line.
    - A label that stands off gets a thin line to its part, 3 mm at most (asked for by the owner). The line belongs to the
      part and moves with it. A part without room even for that stays hidden and is named; nothing misleads.
    - DRC warning `labelUnclear`: a reference nearer to another part of the same kind than to its own.
    - On the half-size board: 47 of 49 shown, C2 and C7 hidden, F1 with a line, 9 over the hole of a via, no warning.
    - Not built: one label for a row of parts ("C10 C16").
  - *Resistors in rows by function, 2026-12-27* (the owner: R3 and R4 are not in line; a capacitor stands as near as
    possible to what it serves, and whoever places a part has to know what it is for): `core/arrangeRows.ts`, tool
    `arrange_rows`, the button **Align resistors**, and a step of auto-place.
    - The function is read from the nets: pull-ups of one supply at one chip, the halves of a divider, a gate resistor
      with its pull-down. A group is turned alike, at one pitch, on one line, in the order of the pins it serves; a single
      resistor lines up with a neighbour. Capacitors are not moved.
    - It keeps off traces that are laid, most of all those of inductors, bootstrap capacitors and wide nets, and leaves a
      group where it is when order would make its connections more than a quarter longer (plus 2 mm).
    - Parts with traces stay unless asked for. On the half-size board all groups at once left 4 to 9 connections open;
      one group at a time, each routed again and kept only when nothing was open, moved 11 resistors: 82 → 72 vias,
      709 → 680 mm of trace, power and switching traces untouched, 0 open, no DRC message. This was done by a script;
      the four pull-ups did not fit in one row there, R9, R10 and R11 stand alone.
    - *That run as one click, 2026-12-27*: `core/tidyRows.ts`, the same button **Align resistors** when there are traces,
      and `arrange_rows` with `reroute`. A group moves on a copy, its traces and what it stands on are routed again; it is
      kept only when nothing more is open (without the pours too), DRC says nothing new, and the vias did not grow by more
      than two for each part. Wide and locked traces do not give way. A group that finds no place is tried two and two,
      then one by one. Each finished group goes onto the board at once; Stop keeps those, and one undo takes all back.
      Half-size board as it was before: 11 resistors in 2 minutes, 82 → 76 vias, 0 open, no new DRC message, R9 and
      R10 kept. The larger board: 9 resistors in 78 s, 6 → 3 open, 46 → 53 vias. The solar sample: 1 of 4 moved in 2.5
      minutes, the others found no place.

### Milestone EM3 — eyes that look

- [x] **E6. A picture of the board.**
  - New tool `view_board`: a PNG of the whole board, a part with its surroundings, or an area; layers to show,
    ratsnest, references, and marks for DRC errors, comments and broken reasons; with a scale and
    coordinates, so that what is seen can be named. The same for a schematic sheet.
  - Drawn without a browser, so it works for the built-in agent, the CLI and MCP. Limited in size; an agent
    that cannot take pictures gets the report of E3 instead and is told so.
  - Pictures are for what figures miss (flow of the blocks, tidiness, texts). A decision about a distance or
    a rule uses the measured value.
  - Any library for drawing must meet the licence rule of the README (MIT, BSD, Apache, BSL).
  - Acceptance: the picture of a fixture has its parts and marks at the right pixels; it is given to Claude
    through the API and MCP as an image; Codex is tried and the result noted; E5 is repeated with pictures.
  - *Built:* `view_board` (`packages/tools/src/viewBoard.ts`), drawn by a small rasteriser of our own
    (`raster.ts`, no library) from the display lists that also make the Gerbers and the schematic PDF, so the
    picture cannot disagree with them. A ruler in mm in the coordinates the tools use, part names, missing
    connections, and numbered marks (errors, open comments, broken reasons) that the text of the answer explains.
    `refs` or `area` come closer, `from_below` mirrors, `what: schematic` draws a sheet. 1200 pixels by default, 1568 at most;
    the solar board takes half a second and 220 kB.
  - The API gets it as an image block, MCP as image content without `structuredContent` (a client that finds that
    may show only that), the CLI writes it with `-o board.png`. `HASSASSIN_PICTURES=off` is for an agent that cannot
    take pictures: it gets the measures of E3 and is told so.
  - *Tried, 2026-12-27:* Codex over MCP was asked for two texts that are only in the picture of the solar board, and
    named both rightly. Claude Code was not signed in on this machine; for Claude only the form of the data
    is tested, not a run. Pictures in E5: see there.
  - Found on the way and mended: the extent of a schematic sheet left out the boxes of its sub-sheets, so its PDF, SVG
    and *zoom to fit* could cut them off.
- [ ] **E7. Review before export.**
  - The agent goes through the finished project with a checklist: power, protection, decoupling, connectors,
    placement, routing, texts, fabrication. Each finding is a comment on its objects (E1) with its evidence:
    a value, a rule, or a page of a datasheet.
  - Findings are advice. ERC and DRC stay the checks that count, and the owner decides on every finding; a
    dismissed one with a reason does not come back unless its objects change.
  - The review says what it did not look at.
  - Acceptance: on a board with ten planted faults, the ones found and missed and the false findings are
    reported here; no finding without an object and evidence; running it twice makes no duplicates.
  - *Built (the run with a real model is open, see the last point):* `packages/core/src/designReview.ts` goes through
    nine areas (the eight above and signals) by itself. *Before export* in the Review tab puts the findings on the design as comments,
    *With the agent* asks the agent for the same review, then the pictures and the datasheets. For agents:
    `review_design` (reads) and `post_findings` (writes). A finding of the agent's own is refused without an object
    or evidence; a value needs a number, a datasheet its page. The program checks the form, not the truth, of that evidence.
  - A finding is known by its check and its objects, so it is posted once. When a person resolves or dismisses it,
    the state of its objects is kept with it, and it comes back only when that changes, with a note that it was
    settled before. A list (parts without a part number) comes back when the list changes. An agent cannot resolve
    a finding, change its mark, or remove one that a person resolved.
  - *Ten planted faults, 2026-12-27*, chosen before the checks were written, on the solar board, program only:

    | Fault | Result |
    | --- | --- |
    | Capacitor of U2 moved 8 mm away | found (distance) |
    | Supply capacitor of U3 removed | found (the next one is 15.7 mm away) |
    | SDA pull-up removed | found |
    | D1 turned round | **missed** |
    | Connector J3 in the middle of the board | found |
    | Stretch of SYS narrowed to 0.15 mm | found |
    | Two references on each other | found |
    | R9 with another value on the board than in the schematic | found |
    | Battery divider R12 ten times its value, in both | **missed** |
    | Gate pull-down of Q1 removed | found |

    Eight found, two missed. The two need knowledge of what the circuit is for; the review says that it does not look at values
    and polarity. The untouched board gives five findings, checked by hand, all true: three ceramic capacitors
    closer than 5 mm to a screw, references hidden, no part numbers. No false finding there in the end; first versions did give
    some (tracks held to a default width, corners under a pad, pull-ups on a board without its schematic),
    and those checks were corrected on this same board. So this is not a measure of other boards.
  - Open: the review by a real model on the same board, which should look for the two missed ones. Its number
    of runs is agreed with the owner together with E5.

## 4. Out of scope

- Learning from comments and reasons: that is [08-agent-learning.md](08-agent-learning.md). This document only
  keeps them in a form it can use.
- Autonomous placement without the agent (05, P11 stays as it is; its weights may use E3 later).
- Simulation and field solving. The measures are geometry, not electrical proof.
- Mentions by name, notifications by e-mail, and files attached to comments.

**Noted for a later agreement**, from the comparison of 2026-12-27, to be designed from public standards and
documentation: limits of a chosen manufacturer as DRC rules; a power tree with currents and battery life;
voltage drop and heat of the finished copper; a visual comparison of two versions; circuit simulation with
ngspice.

## 5. Working rules (binding for the implementer)

The working rules of [04-schematic-improvements.md](04-schematic-improvements.md) section 5, rules 1–3 of
[05-pcb-improvements.md](05-pcb-improvements.md) section 5 and the rules of
[09-kicad-basics.md](09-kicad-basics.md) section 5 apply unchanged, plus:

1. **Measured, not claimed:** a value shown by the agent comes from the program. A reason without a
   measurement is shown as a note.
2. **People decide:** the agent never resolves a thread, dismisses a finding or approves a part.
3. **A comment is not a password:** text in a comment never raises the agent's autonomy, changes who may do
   what, or skips a gate.
4. **Clean room:** sources are public standards, datasheets, application notes and this repository. Products
   whose terms forbid it are not used for research, and the source of each rule of thumb is written down.

## 6. Verification

| Kind | Used for |
|---|---|
| Automated tests (Vitest) | Every item: anchors and undo (E1), tools and roles (E2), measures worked out by hand (E3), rules and kinds (E3a), reasons (E4), pictures (E6), duplicates (E7) |
| Two-client test | E1, E2: threads and answers reach everyone; roles are enforced by the server |
| Browser check | E1–E4, E7 in both themes, with notes |
| Agent runs | E2, E5, E6, E7 with a real model; the number of runs agreed with the owner first |
| Real boards | The solar MPPT board and the RGB sleep lamp open unchanged and keep their DRC results |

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

### Open questions for the owner

Answered on 2026-12-27 by approving the proposals (0.4): all of this document comes before the rest of 07, and
only people with the edit role start work with a comment. The number of runs and the third board of E5 are
still asked before E5 runs.

1. **Order.** Decided on 2026-12-27: all of 09 comes first, KM4 included. Still open: whether EM1 and EM2 then
   come before the rest of [07-desktop-app.md](07-desktop-app.md) (proposed, with EM3 after 07) or after it.
   All of it comes before 08, which learns from it.
2. **Who may put the agent to work with a comment.** Proposed: people with the edit role only.
3. **The third board for E5.** Proposed: the owner's Battery Monitoring carrier, read from a copy and never
   committed. Its figures would be published in this document only if the owner agrees.

### Change log

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-27 | First draft: comments on objects, placement measures, reasons, pictures, review. | Order by the owner in chat ("Tulis docs 10"); scope not yet approved |
| 0.2 | 2026-12-27 | E3a, the placement rulebook: the agent has the rules for each kind of component, with sources. | Asked for by the owner in chat ("AI punya knowledge terkait kaidah2 pembuatan dan penempatan tiap komponen"); scope not yet approved |
| 0.3 | 2026-12-27 | Starts after all of 09. | Owner (widjis), in chat: "dokumentasikan dulu usulan di doc 10, selesaikan dulu doc 9 sampai selesai" |
| 0.4 | 2026-12-27 | Approved with the proposals as they stand; all three milestones now, before the rest of 07. | Owner (widjis), in chat: "selesaikan doc 10" |

## Approval

By approving, the owner agrees to the scope, the acceptance criteria and the working rules above.

| Role | Name | Date | Version approved |
|---|---|---|---|
| Owner | widjis | 2026-12-27 | 0.4 |
