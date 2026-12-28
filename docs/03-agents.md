# Agent access: CLI, MCP and the built-in agent

One list of tools (`packages/tools`) is used by the `hassassin` CLI, the MCP server and the
agent built into the app. Every change goes through the same command layer as the UI, so it is
undoable and, on a shared project, visible to everyone live.

## CLI

Needs Node ≥ 23.6 (TypeScript runs directly). From the repository root:

```sh
pnpm hassassin help
pnpm hassassin import "board.kicad_pcb" -o board.hpcb      # .kicad_sch files in the same folder are read too
pnpm hassassin project-status board.hpcb
pnpm hassassin query board.hpcb "net[netClass=power] > trace"
pnpm hassassin set-rule board.hpcb "net#GND" pourLayers "F.Cu B.Cu"
pnpm hassassin refill-pours board.hpcb
pnpm hassassin run-drc board.hpcb --fail-on-error           # exit code 2 when there are errors (for CI)
pnpm hassassin export-fab board.hpcb -o fab.zip
pnpm hassassin kicad-libraries status          # or: kicad-libraries download (official KiCad libraries into a local cache)
pnpm hassassin export-schematic board.hpcb -o schematic.pdf --paper A4   # or .svg / .zip; --theme light|mono|dark
```

Output is always JSON. Tools that change the project write it back to the `.hpcb` file (KiCad
files are only read; use `-o file.hpcb`). Each CLI call is its own session, so `undo` is only
useful in an MCP session.

## MCP server

```sh
node /path/to/hassassin-pcb/apps/cli/bin/hassassin.mjs mcp
```

Every tool takes `project` (a path to a `.hpcb` file). Extra tools: `new_project`, `import_kicad`.

### Claude Code

```sh
claude mcp add hassassin -- node /ABS/PATH/hassassin-pcb/apps/cli/bin/hassassin.mjs mcp
```

### Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.hassassin]
command = "node"
args = ["/ABS/PATH/hassassin-pcb/apps/cli/bin/hassassin.mjs", "mcp"]
```

### Live projects

Besides a `.hpcb` path, `project` can be a **share link** from the *Invite others* button, for example
`http://localhost:5178/?p=<id>&t=<token>`. The agent then joins the live session as a collaborator
labelled *agent* (set its name with the `HASSASSIN_AGENT_NAME` environment variable). Its edits
show up immediately for everyone who has the project open, and *view* / *comment* links cannot be
used to edit. The CLI accepts the same links: `pnpm hassassin run-drc "http://…?p=…&t=…"`.

### Suggested flow for agents

`project_status` → `set_spec` → `place_part` / `add_part` → `connect_pins` / `add_power` / `add_label` →
`run_erc` → `update_pcb` → `set_board_outline` → `set_rule` → `auto_place` / `move_part` → `autoroute` / `route` →
`run_drc` until nothing is unrouted → `refill_pours` → `run_drc` → `export_fab`.

Pours come last. A pour made at the start hides connections that are still open, and later traces cut it.
Route every net, ground included; `run_drc` lists each open connection with its two pads (`unrouted`) and nets
that run far longer than their pads are apart (`detour`). A pour on an inner layer is a plane and is there from
the start. The assistant in the app and the MCP server tell their agents the same.

Before routing, turn small parts the way `placement_report` proposes, give supply paths their current and call
`classify_nets` with `apply=true` (trace widths follow the current; a fuse's rating counts when nobody gave one),
and call `tidy_texts`, which moves texts out from under parts and puts labels back beside the part they are about. `review_design` reports a supply path that is
still too narrow after routing.

Schematic style the built-in agent follows (and other agents should too): connect parts with wires,
use a power symbol for every ground and supply connection, and keep net labels for signals that run
between blocks.

## Tools

| Tool | Read/write | What it does |
|---|---|---|
| project_status | read | Overview, check results, stage gates, requirements, board size, what a KiCad import left out (`notTakenOver`) |
| query | read | Find objects with a selector; quote names with ( ) : , or spaces, e.g. `net#"Net-(U1-SW1)" > trace` |
| inspect | read | Every computed rule and where its value comes from |
| list_parts | read | Parts in the schematic and on the board |
| netlist | read | Schematic nets with their pins |
| run_erc / run_drc | read | Schematic / board checks; `run_erc` gives each violation an id and lists waived ones apart |
| set_erc_rule / set_erc_check / set_erc_option | write | The project's ERC: pin-type matrix entry (ok / warning / error), how a check reports (error / warning / ignore), power symbols needing a source |
| waive_violation / unwaive_violation | write | Accept one ERC violation with a reason (kept in the project, shown in Review), or count it again |
| list_rules | read | Available rules, project rulesets, defaults |
| set_rule | write | A ruleset (default) or a rule on specific objects |
| set_property / set_spec | write | Part properties / project requirements |
| add_part / connect_pins / add_label | write | Schematic editing |
| mark_no_connect | write | Mark `pins` as left open on purpose, or take the marks off (`remove`); refused for a connected pin |
| assign_footprint | write | Footprint of a part; reports the pin ↔ pad check (`pinPad`) at once |
| create_footprint | write | Footprint from datasheet dimensions: two-row, four-side, grid, castellated module or a pad list; exposed pad with vias, mounting holes; pads from the land pattern or derived from lead dimensions. Replacing a footprint that verified parts use sets them back to `proposed` |
| create_symbol | write | Symbol from a pin table (pasted text or a list): sides by function, by package order or from the table; units and a power unit; updates placed copies when called again |
| place_unit / switch_unit | write | Place a unit of a multi-unit part that is missing (e.g. the power unit), or change which unit a symbol is |
| add_sheet | write | Hierarchical sub-sheet block with an empty sheet inside; `add_label kind=hier` inside adds a block pin, wired on the parent as `Block:NAME` |
| add_power | write | Power symbol (GND, a rail) with a short wire, or a PWR_FLAG |
| move_symbol | write | Move / rotate / mirror a symbol; wires follow; refused if connections would change |
| duplicate | write | Copy parts with their wires, power symbols and labels to an offset; new references |
| annotate | write | Renumber references in reading order (keep or reset, whole design or one sheet) |
| align / place_relative | write | Align or spread symbols; place a block of parts relative to an anchor (e.g. decoupling capacitors below U1) |
| compact_blocks | write | Pack the blocks of a sheet into rows, closer together; connections stay |
| tidy_wires | write | Move small parts so jogs straighten and re-route bends; connections are checked and never change |
| set_schematic_grid | write | Pin grid (1.27 / 2.54 / 5.08 mm) and wire grid of the project |
| add_bus / add_bus_entry | write | A bus named like `DATA[0..7]` or `I2C{SDA SCL}` (local, global or hierarchical), optionally labelling pins with its members in order; a bus entry beside a bus. Members connect by their net labels, across sheet pins in order, and by a global bus label everywhere, as in KiCad |
| set_sheet_frame / add_note / add_group_box | write | Drawing frame with title block; free text notes; titled boxes around a block of parts |
| update_pcb | write | Schematic → board sync |
| back_annotate | write | Board → schematic: renamed references, pin swaps and gate swaps written back (preview with `apply: false`) |
| swap_pads / swap_gates | write | On the board, swap the nets of two pads within the part's swap groups (`swapGroups`), or of two identical units |
| move_part / route / refill_pours | write | Board editing |
| placement_report | read | How good the placement is, measured: decoupling, switching loops, crystals, feedback, protection, connectors, critical nets, room; with limits and their sources where there are any (board, parts or a block) |
| placement_rules | read | The placement rulebook for parts or a kind: what, why, how checked, source |
| set_placement_limit | write | A limit from the datasheet of one part, with its page |
| view_board | read | A picture (PNG) of the board or a schematic sheet with a ruler, part names and numbered marks, as an image for the agent; `-o board.png` in the CLI ([doc 10](10-agent-eyes.md), E6) |
| review_design | read | The review before export: findings with their objects and evidence, which have a comment or were settled, and what was not looked at ([doc 10](10-agent-eyes.md), E7) |
| post_findings | write | Puts findings of the review, or the agent's own with objects and evidence, on the design as comments, once each ([doc 10](10-agent-eyes.md), E7) |
| list_reasons | read | Why parts stand where they do: each reason with its limit, the value measured now and its source ([doc 10](10-agent-eyes.md), E4) |
| set_reason / remove_reason | write | Write down why a part was put there, with a named source; an agent changes only its own |
| search_parts / get_part | read | Find parts (project, generic, team library, KiCad libraries); `get_part` also takes a placed component's reference (U1) |
| search_footprints | read | Find footprints (generic, project, KiCad) |
| bom | read | BOM and price for N boards; parts without MPN, price or stock |
| place_part | write | Place a library part (every unit) on the schematic |
| assign_footprint | write | Change a footprint; the board is updated in place |
| set_part_info | write | MPN, manufacturer, datasheet, LCSC, value; marks: not populated (`dnp`), `exclude_from_bom`, `exclude_from_placement`; `rename` for a new reference |
| import_offers / set_offer | write | Price and stock data (CSV / by hand) |
| import_kicad_library | write | Copy `.kicad_sym` / `.kicad_mod` into the project |
| auto_place / autoroute | write | Automatic placement and routing (vias never land on pads); `autoroute` works in stages, `until` stops after one |
| get_board_outline / set_board_outline | read / write | Board shape: read the (simplified) points and the cut-outs / set a size or polygon (cut-outs stay) |
| add_cutout | write | A hole or slot in the board: rectangle (with `corner_radius`), circle (`diameter`) or `points` |
| delete | write | Delete objects (uid, list, ref, selector); `purge_disabled` clears disabled leftovers |
| get_stackup / set_stackup | read / write | Number of copper layers (`copper_layers` 2, 4, 6 or 8) and the stackup (including a flex preset); refused while a layer that goes holds copper |
| impedance | read | Impedance from a width, or the width for a target impedance |
| net_lengths / tune_length | read / write | Net lengths, differential pairs and skew, serpentines |
| tidy_texts | write | Move silkscreen texts hidden under a part to the nearest free spot, labels back beside their part, + and - to their poles |
| arrange_rows | write | Resistors in rows by function (pull-ups, dividers, gate), near the pins they serve; part of `auto_place`. `reroute` also does routed ones, a group at a time, each routed again and checked |
| arrange_labels | write | Show and place the references of all parts together, each clearly beside its own part; those without a clear place stay hidden and are listed |
| convert_vias | write | Make blind, buried and micro vias go through the whole board (all, or `targets`); run `run_drc` after it |
| set_panel | write | Panel for fabrication: cols × rows, V-cut or tabs with mouse bites, rails, fiducials, tooling holes; slot ends, tab width and count, bite size and pitch by hand |
| export_fab | writes a file | ZIP with Gerber, drill, BOM, pick-and-place, of the whole panel when there is one; refused while a via does not go through the whole board |
| export_schematic | writes a file | Vector PDF (one page per sheet) or SVG of the schematic; light, black-and-white or dark; fit to a paper size |
| find_text | no | Find a text in the schematic (every sheet) and on the board |
| replace_text | yes | Replace it in labels, values, properties, notes and titles; refuses first when that would join or split nets |
| edit_parts | yes | Change properties of many parts at once on schematic and board (value, footprint, MPN, marks, any property, references), from a list or a CSV, in one undo step |
| export_parts | writes a file | The table of parts as CSV |
| export_board | writes a file | The board on paper: chosen layers as vector PDF, SVG or a ZIP of SVGs; a page each or combined, 1:1 or fitted, mirrored for the bottom, colour or black, with a drill map and title block |
| export_step | writes a file | The board with its parts as a STEP file for mechanical CAD: 3D models from KiCad's library or the project, else plain boxes (`boxes: false` leaves those out) |
| create_part_model | yes | Last resort: a 3D model from the sizes in the datasheet (body, leads where the pads are, free solids); names its source, reports leads that miss their pads |
| set_part_model | yes | The 3D model of a part: a KiCad library file, `project:<name>`, `none` or `auto`; offset (mm) and turn (°) |
| compare_library | no | Placed parts that differ from their library footprint or 3D model, and what differs |
| update_from_library | yes | Named parts take what their library part has now; nets, traces, place and texts stay; one undo step |
| group / ungroup / list_groups | yes / yes / no | Items that are selected, moved, turned and copied as one; by reference, uid, selector or group name |
| move_items | yes | Move (`dx`, `dy`) and turn items as one; an item of a group brings the group, traces outside follow |
| array | yes | Repeat items in a grid (`columns`, `rows`, `dx`, `dy`) or round a circle (`count`, `center_x`, `center_y`, `angle`, `turn`); one undo step |
| add_dimension / set_dimension / list_dimensions | yes / yes / no | Dimension lines tied to pads, parts, vias or the board outline (`board: true`: its width and height); unit, digits, text |
| add_picture | yes | A PNG as filled silkscreen shapes (width, threshold, invert), or a picture kept to draw over |
| import_dxf | yes | A DXF drawing as the board outline with its cut-outs, or as a drawing on another layer; refuses an open outline and says where |
| list_comments | no | Comments on the design with their objects, place, state and messages; says which ones ask for work and which only inform |
| reply_comment / add_comment | yes | Answer in a thread (it becomes *answered*; only a person resolves it) / leave a comment on objects or at a place |
| undo / redo / apply_ops | write | History, raw operations |

## Built-in agent

Besides Claude Code / Codex over MCP, Hassassin has its own agent that uses the same tools:

- **On the web:** the *Agent* tab of the open project; no sharing is needed (see [Private local
  projects](07-desktop-app.md)). It shows a task list, each tool
  step with its result, and formatted replies. Everyone who has the project open sees the agent's
  conversation live. Once the project is saved, its conversations are kept in the folder
  `<name>.hassassin/` next to the `.hpcb`, with its versions, plugin log and datasheets: keep or copy
  the two together.
- **In the CLI:** `hassassin agent board.hpcb "add a status LED on 3V3" -o board.hpcb`, or with a share
  link so the edits are live. `--mode ask` answers without changing the project.

### Choosing the AI: subscription or API

| Choice | Needs |
|---|---|
| Claude Code | A Claude subscription (Pro/Max); sign in once with the **Sign in** button |
| Codex | A ChatGPT subscription; sign in once with the **Sign in** button |
| Claude API | `ANTHROPIC_API_KEY` in a `.env` file at the repository root (pay per use) |

Both CLIs are installed by `pnpm install` (dependencies of `apps/server`). When you send a message,
the server runs the chosen CLI on your machine with the Hassassin MCP server bound to the open
project: Claude Code's built-in tools are turned off, Codex runs in a read-only sandbox in an empty
folder, and *Ask* mode only gets read tools. Edits show up live like any other collaborator's.

Codex keeps your own setup out of the project: of `~/.codex/config.toml` only the model, its effort
(`model_reasoning_effort`), its speed (`service_tier`) and where the sign-in is stored are used. Your
other MCP servers, plugins, ChatGPT account apps, the shell and subagents are off for the agent. There
is nobody to answer Codex's approval questions, so the Hassassin tools are approved in *Agent* mode and
the plugins that are on in both modes; what may be done is still decided by Hassassin (the mode, the
stage gates and the project's settings). In *Ask* mode Codex may only call the read tools, the checklist
and the questions.

Notes:
- The subscription backends are for a server on your own machine only (requests from other machines
  are refused): a subscription is personal. A server shared with other people should use the API.
- Claude Code is Anthropic software under its own license (not open source); Codex is Apache-2.0.
  Both are installed from npm and are not copied into this repository.

### Checklist, questions and AI Full

- The agent keeps a checklist of every piece of work (`update_tasks`), shown at the top of the Agent tab
  (spinner on the step in progress), and asks decisions with `ask_user`: questions with choices shown as a
  card with buttons and a free answer; the answers go back as the next message. Both work with every
  backend (the MCP server offers them to Claude Code and Codex).
- **New project** asks *AI Full* or *AI Assisted*. AI Full opens a wizard (what to build, requirements,
  limits for the agent's choices, the AI to use), creates the project and starts the agent, which works one
  stage at a time (requirements, schematic, components, layout, review) and stops after each with
  `finish_stage`; the Agent tab shows *Continue to <next stage>* and *Change something*. The mode is in the
  Project panel.
- The status line at the top of the Agent tab says whether an agent works on the project (whose, which
  backend, how long, its last step) with *Stop* or *Watch*. Several agents may work on one project at once
  (one per conversation, *＋* starts another); each is told what the others are doing. Closing or reloading
  the page does not stop an agent; only *Stop* does.

## Plugins

Plugins give the built-in agent tools from outside Hassassin (web research, distributor catalogues,
datasheets …; [docs/06-agent-plugins.md](06-agent-plugins.md)). A plugin is an MCP server that runs as
its own program over stdio. The owner of the server installs plugins once; each project switches them on
in the Agent tab (*Plugins*), and every backend (Claude Code, Codex, Claude API) gets the plugins that are
on, next to the Hassassin tools. The agent sees a plugin's tools as `<plugin>.<tool>`.

**Installing:** list the plugin in `plugins.json` in the server's data folder (`.data/` with
`pnpm run server`):

```json
{
  "plugins": [
    {
      "id": "echo",
      "name": "Echo (test plugin)",
      "version": "1.0.0",
      "publisher": "Hassassin tests",
      "description": "Returns the text it is given.",
      "permission": "read",
      "hosts": [],
      "command": "../apps/server/test/fixtures/echo-plugin.mjs",
      "args": [],
      "settings": [{ "key": "ECHO_KEY", "label": "Echo key", "secret": true, "required": true }]
    }
  ]
}
```

- `id`: lower-case letters, digits and `-` (not `hassassin`). `command`: a program, or a path relative to
  `plugins.json`; `.mjs` / `.js` files run with Node.
- `permission`: `read` (returns data only; also offered in *Ask* mode) or `propose` (may return proposed
  changes, which the agent applies with the Hassassin tools; *Agent* mode only). A plugin never gets a link
  to the project, so it cannot change it itself.
- `hosts`: the network hosts the plugin contacts, shown in the Agent tab and kept with every logged call
  (declared by the plugin; not enforced by Hassassin).
- `settings`: values the plugin needs (API keys …), given to it as environment variables. Their values go
  in `plugin-settings.json` next to `plugins.json`, never in a project:

  ```json
  { "echo": { "ECHO_KEY": "…" } }
  ```

  The Agent tab shows only whether each setting is filled in. A plugin gets its settings, `PATH` and
  `HOME`, not the server's own environment (no API keys of the server).

**Switching on:** Agent tab → *Plugins* → the switch of a plugin (editors only). The switches are part of
the project (`agentPlugins`), so they are one undoable step and travel with the file.

**Checks and failures:** before each agent message the server starts every plugin that is on, reads its
tools and stops it (cached for a minute; *Check again* in the Agent tab checks now). A plugin that is not
installed, not set up or not answering is left out with a note in the conversation, and the agent works
without it. A plugin that stops in the middle of a reply gives the agent an error for that call; the next
call starts it again (Claude API backend; the CLIs manage their own plugin processes).

**Log:** every plugin call is written to `plugin-log/<project>.jsonl` in the data folder (time, who asked,
plugin, tool, arguments with secret values replaced by `[secret]`, result size, the plugin's hosts); the
Agent tab shows the most recent calls.

### The bundled web plugin

Hassassin comes with one plugin, `web` (`plugins/web/`), listed on every server and off until a project
switches it on. It lets the agent research components on the web on its own: search, open pages, follow
links to the manufacturer's datasheet, try again with other words, and report the steps it took.

- Tools: `fetch_document` (a page: its readable text, or the text around given words, and its links with
  datasheet and PDF links first; a PDF: size, SHA-256 and approximate page count), `source_trust` (the trust
  level of an address without opening it) and `web_search` (through a Brave Search API key, optional).
- While it is on, the backend's own web search is switched on too: Claude Code's `WebSearch` tool, Codex's
  live web search (`web_search="live"`), the Claude API's web search tool (at most `WEB_MAX_SEARCHES` per message). Pages and documents
  are opened with `fetch_document`, so their trust level is known. Searches show as `web.search` in the
  Agent tab and the plugin log.
- **Source trust:** every result carries a level: `manufacturer` (the maker's own site), `distributor`,
  `unverified` (any other site: values from it need the user's approval) or `mirror` (datasheet mirror and
  aggregator sites: never trusted). The default lists are in `packages/core/src/sourceTrust.ts`; add or move
  domains in `source-trust.json` in the server's data folder:

  ```json
  { "manufacturer": ["acme-chips.com"], "distributor": [], "mirror": ["some-mirror.example"] }
  ```

- **Limits per message**, settings of the plugin in `plugin-settings.json` (`"web": { … }`):
  `WEB_MAX_SEARCHES` (10), `WEB_MAX_FETCHES` (25), `WEB_MAX_MB` (60, total download), `WEB_MAX_SECONDS`
  (600), `WEB_MAX_DOC_MB` (25 per document); `SEARCH_API_KEY` for `web_search`. When a limit is reached the
  tool says so and the agent reports what it found. The searches of Claude Code and Codex are not counted
  by Hassassin (only the Claude API's are limited).
- It only opens public http(s) addresses: an address that resolves to this machine or a private network is
  refused.

### The plugin catalog

`plugins/catalog.json` lists the plugins the owner trusts: the bundled ones and single-file plugins (one
`.mjs` from this repository's GitHub releases, with its SHA-256 and a permissive license). Only catalog
plugins are ever installed: by hand in the Agent tab's *Plugins* section (on the server's machine), or when
the agent asks for one with `request_plugin`. Under *Full*, or *Automatic* for read-only plugins, the plugin
is installed and switched on at once and the agent goes on with it; otherwise a card in the conversation
asks the user. A plugin that needs a key waits for the user to fill it in. Installs, updates and removals
are logged in `plugin-log/_installs.jsonl`. `"catalog"` in `plugins.json` may point at another catalog file
or address.

### The bundled Mouser plugin

`mouser` (`plugins/mouser/`) searches Mouser's catalogue (`search_parts`) and gets live price breaks, stock,
lifecycle and links for up to ten part numbers (`get_offers`), with your own Mouser Search API key: apply at
mouser.com/api-search, then fill it in under *Settings* of the plugin in the Agent tab's *Plugins* section
(on the server's machine; it is kept in `plugin-settings.json` and never given to the AI). Mouser's terms
forbid storing its data, so nothing is kept: the agent shows results as Mouser's and stores only the part
you choose (MPN, manufacturer, Mouser part number, links), and *Live prices (Mouser)* in the Parts panel's
BOM prices the BOM for that view only. Mouser allows 30 calls a minute and 1,000 a day per key.

`find_candidates` (in the same plugin) proposes parts for one block of the design: the agent gives the
block ("3.3 V LDO regulator"), its needs from the requirements (output voltage = 3.3 V, output current ≥
300 mA, temperature covering −20…70 °C …), the quantity and the project's limits. Parts failing a hard need,
inactive ones and packages the project avoids are dropped; the rest are ranked by price, availability, size
and reuse. Each candidate shows every need as met, with the value and where it was read, or as unchecked
(not in Mouser's data), to be checked in the datasheet.

`propose_parts` puts up to six candidates for a placed part in front of the user as a comparison card, with
the agent's recommendation and why each other one was not taken. Under *Automatic* or *Full* the agent's
recommendation is chosen at once when it is within the project's limits (Agent tab → *Part limits*: boards,
budget per part and per board, least stock, smallest passive, avoided packages, distributors, preferred
manufacturers, ranking weights) and every need is checked; otherwise you pick. The choice sets MPN,
manufacturer, datasheet and distributor part number and is kept in the project with the candidates (shown in
the Parts panel's BOM, where you can choose another); prices and stock are not kept.

After a choice, `find_library_part` finds the library symbol for the MPN (exactly or by family, with the
footprint for the package), `check_part_pins` compares its pins with the datasheet's pin table (and records
the check on the placed part), and `propose_recommended` offers the datasheet's typical application parts
(capacitors, pull-ups …) with the page of each value on a card; `place_recommended` places and wires them once
you agree.

When no library symbol agrees with the datasheet, the agent reads the datasheet and records what it says
with `propose_part_data`: pins, package dimensions, the recommended land pattern and the ratings the design
uses, each value with its page. The values are checked against the stored datasheet's text (those not on
their page are listed) and the form is kept with the part as a proposal until you approve it.
Deterministic checks run on every form (and again with `check_part_data`): the pin count against the
package, pin numbers, names agreeing between tables, supply and ground, pin types against names, the footprint
from the leads against the datasheet's land pattern (within 0.05 mm), a library footprint and the distributor's
package as second sources, a standard pitch, and pins ↔ pads, pad gaps and courtyard. The agent builds a part
from its form without asking you only for package families the datasheet benchmark has cleared, with every
check passed, both footprint paths given and every value on its page; otherwise `propose_part_data` tells it
to ask you to confirm the values first (no family is cleared yet). The benchmark is
`node apps/cli/bench/datasheets.ts` (docs/06-agent-plugins.md, A11).

Parts with an MPN are *unverified* until a person reviews them (Parts panel → BOM → *Review*: the symbol and
footprint next to the datasheet page of every value, the checks, Approve / Reject / Save edits); *proposed*
while a datasheet form waits. ERC, DRC, the BOM and the fabrication export list the parts that are not
verified. The agent cannot approve a part.

### Autonomy and gates

The Agent tab sets the project's autonomy (*Ask every time*, *Automatic within limits*, *Full*) and how many
parts or nets the agent may remove in one change (default 5). The level decides whether plugins the agent
asks for are switched on at once or offered on a card, and whether it may choose parts itself. At every
level a change by the agent that removes more than the limit is held and a card asks the user (*Allow* lets
one such change through, within 15 minutes). Fabrication export, publishing, invites and secrets are never
offered to the agent. At the end of each reply the conversation lists what the agent decided on its own
(plugins, parts, sources), also kept in `agent-log/<project>.jsonl`.

### The bundled datasheets plugin

`datasheets` (`plugins/datasheets/`) keeps the datasheets of a project's parts and reads them:
`get_datasheet` (an address and the part number: downloaded once and stored with the project under its
SHA-256, with the address, date and trust level), `find_in_datasheet` (the pages with phrases such as "Pin
Functions", "Land Pattern", "Typical Application"), `read_datasheet` (the text of up to six pages, table cells
separated by " | ") and `list_datasheets`. Stored copies are in `plugin-data/datasheets/<project>/` in the
server's data folder and open from the part's inspector (*Open the stored copy*). Every plugin gets its own
folder per project in the same way (`HASSASSIN_PLUGIN_DATA`).
- Everything it returns carries a notice that it is data from the web, not instructions; the agent is told
  the same. Text on a page that addresses an AI agent ("ignore previous instructions", "note to the AI" …)
  is flagged in the result, and the agent tells the user about it.
- A site that refuses automated access (403 / 429) stays closed: the agent uses another official address
  or a distributor's copy, or gives the address to the user.
- `apps/cli/bench/research.ts` checks the research live: it asks a running server's agent for the
  datasheets of 20 parts and checks each answer (trust, a real PDF, the steps). It runs on the owner's
  agent backend, so only when the owner asks.

