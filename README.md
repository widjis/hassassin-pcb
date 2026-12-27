# Hassassin PCB

A browser-based PCB designer with schematic capture, board layout, real-time collaboration and an AI agent, built clean-room.

Part of the [Hassassin Mechatronics](https://github.com/widjis/hassassin-mechatronics) ecosystem.

![The AI agent (Claude Code) finishing the layout of an RGB sleep lamp: task list, folded tool steps, and the routed board with GND pours](docs/media/agent-layout.png)

*An RGB sleep lamp designed end to end by the built-in agent from a requirements-only prompt: 52 parts, ERC 0, DRC 0, everything routed inside a curved outline. The agent replies in the language of the prompt (Indonesian here).*

**Demo video (65 s):** the agent drawing the schematic block by block, as a collaborator watching it live sees it.

[![The agent building the schematic: task list, folded tool steps, and the sheet filling in](docs/media/agent-schematic-demo.jpg)](docs/media/agent-schematic-demo.mp4)

| Schematic made by the agent | 3D view and the Board panel |
|---|---|
| ![Schematic: 20 V → 5 V buck, 3.3 V LDO and the ESP-12F module, with power symbols and wires](docs/media/schematic.png) | ![3D view of the routed board next to the stackup and impedance panel](docs/media/3d.png) |

| The board with its parts | The same board bare |
|---|---|
| ![3D view of a solar charger board with terminal blocks, chips and headers standing on it](docs/media/v05-3d-parts.jpg) | ![The same view without parts: gold pads, green mask, traces and white legend](docs/media/v05-3d-bare.jpg) |

## What it does

- **Whole project flow in one place:** requirements → schematic → components → layout → review → fabrication, with a visible gate for each stage.
- **Schematic editor:** symbols, wires, labels, power symbols, hierarchical sheets (created in the editor or imported), multi-unit parts, a symbol editor that builds symbols from a pasted datasheet pin table, a footprint generator from datasheet dimensions and a footprint editor to draw one by hand or finish a generated one, and the official KiCad libraries (installed, or downloaded on demand into a local cache), netlist, ERC, and schematic → PCB sync. Wires follow moved, rotated and mirrored parts; box selection; copy / paste / duplicate; wire segment dragging with automatic junctions; in-place editing of references and values; annotation; wires routed around parts and other nets; align, compact and tidy-wires layout helpers on a configurable grid; a pin ↔ pad check between symbols and footprints; sheet frames with title block; vector PDF / SVG export for printing; buses (`DATA[0..7]`, `I2C{SDA SCL}`) with bus entries; ERC with a per-project pin-type matrix (KiCad's defaults), per-check levels and waivers with a reason; back-annotation of board renames, pin swaps and gate swaps.
- **Board editor:** WebGL2 layout, rules with CSS-like selectors and cascading, routing, copper pours, DRC, an autoplacer that keeps schematic blocks and decoupling capacitors together, an autorouter with rip-up and retry, shoving, fanout, differential pairs and length tuning that routes real boards fully with 0 DRC errors, signal classes from pin metadata (power, switching, high-speed, rf …) that set the layout rules, stackup and impedance, net lengths, prints on paper (PDF, SVG, 1:1, drill map), and a 3D view; by hand, an interactive router that walks around or shoves other copper, box selection, rubber-banding, copy / paste and layout replication, bottom-side parts, locking, drawing tools in the manner of EAGLE (wire bends, miter, dashed guides) for the outline, pours with priority, keep-out areas, silkscreen, mounting holes and fiducials, routing corner modes (45°, 90°, rounded), copper coloured by net, and a measure tool; for manufacturing, DRC with courtyard, silkscreen, annular ring, hole-to-hole and dangling-copper checks, waivers with a reason, teardrops and via stitching.
- **Parts:** generic parametric footprints, the KiCad libraries installed on your machine, BOM with supplier prices and stock.
- **3D and mechanics:** component models from the KiCad library, a STEP file, or made from datasheet sizes; the 3D view with or without parts, saved as a picture; the board with its parts as STEP; dimensions, pictures and DXF outlines.
- **Fabrication output:** Gerber (RS-274X with X2 attributes, board texts in the legend with a built-in stroke font), Excellon drill, BOM and pick-and-place, as one ZIP.
- **KiCad import and export:** opens `.kicad_pcb` and `.kicad_sch` projects, including hierarchical sheets; exports the board as a `.kicad_pcb` with a `.kicad_pro` for its rules (pours filled as here; KiCad's DRC agrees with ours on the benchmark boards), the schematic as `.kicad_sch` files (KiCad 9 / 10) and a KiCad netlist for KiCad's PCB editor, all checked against kicad-cli.
- **Collaboration:** share links with edit, comment or view access, live cursors, pinned comments, version history with restore, fork and clone.
- **AI agent:** works through the same tools as the CLI and MCP server, with a task list and step-by-step progress. It can run on your Claude Code or Codex subscription, or on the Claude API.
- **For other agents:** a `hassassin` CLI (JSON output) and an MCP server, so Claude Code, Codex or any MCP client can design boards too.

## Clean-room rules

- No code, assets, UI text or branding is copied from other products (KiCad, Flux, and so on).
- Reference behaviour comes only from public material and from observing the products as a user; it is written down in `docs/`.
- The implementation refers only to the documents in `docs/`, never to the original products.
- Third-party libraries must be permissively licensed (MIT, BSD, Apache, BSL).

## Documents

- [docs/01-flux-behavior-spec.md](docs/01-flux-behavior-spec.md) — the reference behaviour specification.
- [docs/02-roadmap.md](docs/02-roadmap.md) — development phases, what each one built, and known limitations.
- [docs/03-agents.md](docs/03-agents.md) — the `hassassin` CLI, the MCP server for Claude Code / Codex, and the built-in agent.
- [docs/04-schematic-improvements.md](docs/04-schematic-improvements.md) — the current work agreement for the schematic editor (milestones M1–M3) and its progress.
- [docs/05-pcb-improvements.md](docs/05-pcb-improvements.md) — the work agreement for the PCB layout (milestones PM1–PM3) and its progress.
- [docs/06-agent-plugins.md](docs/06-agent-plugins.md) — work agreement (approved, after PM3): agent plugins, component selection from trusted sources, and checked datasheet reading.
- [docs/07-desktop-app.md](docs/07-desktop-app.md) — work agreement (approved, after 06): desktop app, local-first projects with their agent chats on disk.
- [docs/08-agent-learning.md](docs/08-agent-learning.md) — work agreement (draft, after 07): an agent that learns from its work: the Custom library of approved parts, lessons from corrections, and a benchmark gate.
- [docs/09-kicad-basics.md](docs/09-kicad-basics.md) — work agreement (done, released as v0.5.0): the basics a KiCad user expects, starting with three faults in the fabrication files and the KiCad import.
- [docs/10-agent-eyes.md](docs/10-agent-eyes.md) — work agreement (draft): comments on objects that the agent acts on, placement measures, a rulebook per kind of component and reasons, pictures of the board, and a review before export.

## Running it

```sh
pnpm install
pnpm dev        # http://localhost:5178 — open a .kicad_pcb with the Open button or by drag-and-drop
pnpm run server # local server on :5179 (Vite proxies /api and /ws to it); needed for the Agent tab, comments, history and inviting others
                # (use `pnpm run server`: `pnpm server` is a built-in pnpm command)
pnpm start      # production: builds the web app, then one process serves the app and collaboration on :5179
pnpm test       # unit tests (set KICAD_PROJECT_DIR=/path/to/kicad/project to also test a real project)
pnpm typecheck
pnpm build
```

Sample boards can go in `apps/web/public/samples/` (ignored by git) and be opened with
`http://localhost:5178/?board=samples/<name>.kicad_pcb`.

To use the Claude API backend of the agent, put `ANTHROPIC_API_KEY=…` in a `.env` file at the repository root (ignored by git) before starting the server. The Claude Code and Codex backends need no key: sign in from the Agent tab.

## Layout

- `packages/core` — document tree, units, CSS-like selectors, the rule cascade, per-type defaults, connectivity, DRC/ERC, pours, autorouter, parts and footprints.
- `packages/kicad-import` — S-expression parser and import of `.kicad_pcb`, `.kicad_sch`, `.kicad_sym` and `.kicad_mod`.
- `packages/fab` — Gerber, drill, BOM, pick-and-place, ZIP.
- `packages/tools` — the shared tools used by the CLI, the MCP server and the agent.
- `packages/sync` — collaboration protocol and client.
- `apps/web` — the web editor (WebGL2 layout, Canvas2D schematic, panels, collaboration).
- `apps/cli` — the `hassassin` CLI and MCP server.
- `apps/server` — the local and collaboration server (HTTP + WebSocket, storage in `.data/`), team library and agent backends.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT license](LICENSE-MIT),
at your option. Unless you state otherwise, any contribution you intentionally submit
for inclusion is dual-licensed as above, without additional terms or conditions.

Third-party dependencies keep their own licenses and are not copied into this repository;
they are installed from npm. For example js-angusj-clipper, three.js and ws (MIT), the Codex CLI
(Apache-2.0), and the Claude Code CLI (Anthropic's own license, not open source). KiCad libraries
are read from the KiCad installation on the user's machine and are not bundled.
