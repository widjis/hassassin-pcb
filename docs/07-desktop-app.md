# Work agreement: desktop app, local-first projects and chats

| | |
|---|---|
| Document | `docs/07-desktop-app.md` |
| Version | 0.3 |
| Status | **Approved on 2026-11-16 (0.3); to start after every item of [06-agent-plugins.md](06-agent-plugins.md) is done (AM1–AM3)** |
| Owner | Repository owner (widjis) |
| Implementer | AI coding agent working in this repository |
| Based on | Hassassin PCB 0.4.0 (tag `v0.4.0`) and the fixes after it |

This document proposes turning Hassassin into an installable desktop app that works **local-first**: the
editor, the server and the agent run on the user's machine; projects and their agent chats are files on the
user's disk; a collaboration server is only needed to work with other people, and it never stores chats or
runs agents for them. Once approved (see [Approval](#approval)), the implementer works through it in order;
changes only happen through the [change process](#9-change-process).

## 1. Goal

Install Hassassin like any desktop program, open or create a project, and work with the agent at once: no
"Share" step, no browser storage, nothing leaving the machine unless the user shares a project or the agent
uses a model or plugin. Each project keeps its own chats next to it, so opening a project opens its
conversations, and a new project starts with none.

## 2. Background

- **How it runs in v0.4.0:** `pnpm dev` (web app on 5178) plus `pnpm run server` (collaboration server on
  5179), or `pnpm start` (both in one process on 5179). Both need the repository, Node and pnpm.
- **Where things are stored today:**
  - A project opened from a file lives in the browser tab; autosave is one slot in the browser's
    `localStorage` (`hassassin:autosave:v1`); saving downloads a `.hpcb`.
  - A shared project lives on the server (`.data/projects/<id>/`: snapshot, transaction log, versions).
  - Agent chats: the visible history in the browser's `localStorage`, per shared project (last 200
    items); the running conversation in the server's memory (last 1200 events, dropped after 20 minutes
    idle); the CLI backends keep their own session files in their folders on the machine.
- **Problems this causes** (some found by the owner while using it):
  - The agent only works on a shared project, so a new or opened project needs "Share" first, and the
    agent's work is tied to a server project, not to the file the user opened.
  - Until `cc49148`, New project / Open kept the tab on the old shared project, so the agent read the old
    project; now the tab leaves it, but the user still has to share again to use the agent.
  - Chats live in one browser's storage: lost with the browser's data, not on another machine, not with the
    project file.
  - A hosted server that kept everyone's chats and ran everyone's agents would carry all that load; the
    subscription backends (Claude Code, Codex) may only run on the user's own machine anyway.
- **Owner's rules that apply:** Hassassin is a personal project; a release is GitHub only, never a
  deployment to office servers. The desktop app is therefore published as downloads on GitHub Releases, and
  any collaboration server is run by whoever wants one.

## 3. Scope

Three milestones, in order, started once [06-agent-plugins.md](06-agent-plugins.md) is done. DM1 makes the existing web app local-first (useful with `pnpm start` too), DM2
wraps it as a desktop app, DM3 keeps collaboration working between desktop apps. Each item has acceptance
criteria that can be checked; an item is done only when all of them pass.

### Milestone DM1 — local-first projects and chats

- [x] **D1. The agent works on a project without sharing it.**
  - Every project open in the app is also open on the local server as a **private local project** (no share
    link, no tokens shown, reachable only from this machine), so the agent joins it as today's collaborator
    does: edits live, undoable, visible in History.
  - "Share" becomes "Invite others": it publishes the project to a collaboration server (DM3); until then
    nothing about the project leaves the machine.
  - New project / Open start a new local project; the previous one stays as it was (saved or autosaved).
  - Acceptance: File → New project, then a message to the agent: the agent reads the new, empty project and
    edits it, with no Share step; the old project is untouched; nothing is sent to another host (checked
    with the server's request log).
  - *Built (2026-12-26). DM1 was started on the owner's word ("Ya, mulai D1") with A4, A5, A6, A8 and A11 of
    [06-agent-plugins.md](06-agent-plugins.md) still open.*
    - **Local projects:** New project and Open (also drag-and-drop and `?board=`) upload the document to the
      server as a project marked `local`. The open document stays in use with its undo history; edits made
      while it uploads are sent after it. The address is `?p=<id>` without a token: the key stays in this
      browser, so a reload opens the project again, and the app shows no link.
    - **Only this machine:** the server answers for a local project only when the connection, the `Host` and
      the `Origin` are all loopback (a reverse proxy, another web site or a rebound DNS name is refused, even
      with the key). Copies of a local project are local; it cannot be made public.
    - **"Share" is now "Invite others":** until D9 it opens the same project to links on the same server, as
      sharing did in v0.4.0. On a server on another machine, where local projects are refused, it uploads the
      project as before.
    - **Without a server** the editor works as before; the Agent tab says so and "Try again" opens the
      project, with the edits made meanwhile.
    - **Agent tab:** switching projects no longer shows the previous project's conversation or its "working"
      state; that agent finishes in its own project. Its later messages are not in the browser's copy of
      the chat (D3 stores chats with the project).
    - **Disk:** local projects opened over 7 days ago and never changed are removed when the server starts.
    - **Fixed on the way:** two changes arriving together could be announced in the other order than they
      were applied, leaving the editors different from the server; changes of a project now run in turn.
    - Tests: `apps/server/test/localProjects.test.ts` (6), and the order of changes in `sync.test.ts`.
      Browser check with a scripted model: new project → message → C1 added with no Share step; a second
      project empty, the first unchanged; reload, invite, open a file, server stopped and started; every
      request of the page went to `localhost`. Not checked with a real model.
    - Limits: a local project can be opened again only from its address in the same browser (the list of
      recent projects is D4); its agent still sends the design to the model provider the user chose.
- [x] **D2. A project on disk with its own data.**
  - A project is a `.hpcb` file with a companion folder (owner's choice) next to it (`<name>.hassassin/`) holding what belongs
    to the project but not to the design: agent chats (D3), the plugin call log (A1), stored datasheets (A3),
    saved versions, the undo history since opening, and the autosave.
  - Opening a `.hpcb` without a companion folder works as today; the folder is made on first save. A KiCad
    project opened directly gets its folder next to the `.kicad_pcb` once saved as `.hpcb`.
  - Acceptance: a project saved, closed and opened again comes back with its chats, versions and plugin log;
    copying the file and its folder to another machine carries all of it; the `.hpcb` alone still opens.
  - *Built (2026-12-26).*
    - **Save, Save as, Open** (Cmd/Ctrl+S, Shift+Cmd/Ctrl+S, File menu) work on real files through the local
      server, with the app's own file dialog until D6 brings the system's. Without a local server, and for
      dropped files, the browser's file picker and "Download a copy" work as before, without a folder.
    - **The folder** holds `project.json`, the project as it is now (`snapshot.hpcb` and `log.jsonl`, the
      autosave), `undo.jsonl`, `versions/`, `chats/`, `plugin-log.jsonl`, `decisions.jsonl` and `plugins/`
      (datasheets). The first save moves this data there. Share keys stay in the server's own data, so a
      copied folder gives no access.
    - **Unsaved changes** are in the folder at once, while the `.hpcb` changes only on Save. Opening a project
      with unsaved changes asks whether to go on with them or go back to the file (they become a version).
    - **Changed elsewhere:** when another program changed the `.hpcb`, the file wins on Open and what the
      folder had becomes a version; Save asks before replacing it.
    - **Moved or copied:** a project moved with its folder is the same project; a copy on the same machine
      becomes its own project. "Save as" does too, and never writes over another project's folder.
    - **Chats** are written when a reply ends and shown again on opening; "Undo these changes" on a reply still
      works after the server restarts. Distributor prices and stock are left out (A4), and so are plugin keys.
    - **Only this machine** can list, open and save files (same check as D1); others in a shared project
      never see the path.
    - Tests: `apps/server/test/projectFiles.test.ts` (9). Browser check with a scripted model: chat, save, the
      copied file and folder opened by a second server with empty data, unsaved changes kept and dropped,
      a file changed outside, Save as, a `.hpcb` alone. Not checked with a real model or on a second computer.
    - Limits: a reply still running when the server stops abruptly is not in the stored chat (its edits are)
      (D3); a stored chat can be read, not continued by the agent, after a restart (D3); recent projects are D4.
- [ ] **D3. Chats belong to their project.**
  - Each project can hold several chats (list, new, rename, delete), stored in its folder as one file per
    chat (the full transcript, append-only); opening a project shows its chats, a new project has none.
  - The server keeps only the running conversation in memory; finished turns are written to the project's
    folder at once, so nothing is lost when the app closes.
  - Long chats stay usable: the transcript on disk keeps everything, while the model gets the recent turns
    plus a summary of the earlier ones (the summary is stored with the chat and shown on request).
  - Chats from the browser's storage (v0.4.0) are offered for import into the project they belong to.
  - Acceptance: two projects with their own chats, switching between them shows each one's chats only; a chat
    of 500 turns opens in under a second and the agent still answers with its context; closing the app in the
    middle of a reply keeps every finished turn.
- [ ] **D4. Saving and autosave on disk.**
  - Save writes the `.hpcb` in place (no download); Save as; a list of recent projects.
  - Autosave writes to the project's folder every few seconds after a change; after a crash the app offers to
    restore it, per project (not one slot for all).
  - Acceptance: edits survive killing the app; two projects edited one after the other each restore their
    own work.

### Milestone DM2 — desktop app

- [ ] **D5. The app shell.**
  - The shell is **Electron** (owner's choice; it carries Node, which the server and the agent CLIs need). It
    starts the local server (on a free `127.0.0.1` port, with a secret per launch so other
    programs on the machine cannot use it) and opens the editor in its window. One instance; opening a file
    while it runs opens it in the running app.
  - Native menus (File: New, Open, Open recent, Save, Save as, Export; Edit; View; Help), file associations
    for `.hpcb` and `.kicad_pcb`, drag-and-drop of files onto the window.
  - The browser version (`pnpm dev`, `pnpm start`) keeps working from the same code.
  - Acceptance: double-clicking a `.hpcb` opens it in the app; a second launch focuses the first; the
    server refuses requests without the launch secret and from other hosts.
- [ ] **D6. Files through the system.**
  - Open and save through the system dialogs; exports (Gerber ZIP, KiCad board and schematic, netlist, PDF
    / SVG) written to a folder the user picks, with "Show in Finder / Explorer".
  - The KiCad libraries (S21) are found where KiCad installs them, or downloaded into the app's own data
    folder.
  - Acceptance: every export of v0.4.0 works from the app's menus and writes real files.
- [ ] **D7. Agent backends and secrets on the desktop.**
  - The Claude Code and Codex backends come with the app (installed as today's server dependencies) and sign
    in from the Agent tab as today; the Claude API key and plugin secrets (A1) are kept in the system's
    keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux), not in `.env` files.
  - Acceptance: a fresh install signs in to Claude Code and runs the agent on a new project; an API key typed
    once is used after a restart and is not found in any file of the app or the project.
- [ ] **D8. Packages and releases.**
  - **macOS first** (owner's choice): builds for Apple silicon and Intel, made by a script in the repository
    and attached to a GitHub Release; versions follow the repository's tags. Windows (x64) and Linux
    (AppImage) builds come once the app is ready for version 1.0.0; until then the code keeps them possible
    (no macOS-only calls outside the shell's small interfaces), but they are not built or tested.
  - The app checks GitHub Releases for a newer version and says so (it does not update itself).
  - **Unsigned builds for now** (no Apple Developer account yet): the release notes say how to open them
    (right-click → Open, or System Settings → Privacy & Security → Open Anyway). Signing and notarisation
    are added when an account exists, as a change to this document.
  - **3D models without KiCad** (asked by the owner on 2026-12-27; details to be agreed before D8 starts):
    models of the standard packages (chip resistors and capacitors, SOIC, QFN, BGA, pin headers) are made by
    Hassassin itself from their sizes and come with the installer. The search order is the project's own
    model, an installed KiCad, our own, one downloaded, a plain box. Other shapes are offered one by one from
    KiCad's public repository (gitlab.com/kicad/libraries/kicad-packages3D), asked first and kept on the
    computer. What is nowhere is made from its datasheet (`create_part_model`, built with
    [09](09-kicad-basics.md)). KiCad's library is not in the installer: it is large, and passing it on needs its CC-BY-SA 4.0
    licence and attribution (designs made with it are free).
  - Acceptance: the macOS builds install and open the solar sample on the owner's Mac (Apple silicon) and on
    an Intel Mac or under Rosetta; the Windows and Linux checks are part of the 1.0.0 release.

### Milestone DM3 — collaboration between desktop apps

- [ ] **D9. Invite others through a collaboration server.**
  - A project can be published to a collaboration server the user names (one they or a colleague run with
    `pnpm run server` or a container); the link invites others, who open it in their own app or browser.
  - The collaboration server keeps the shared document, its versions, presence and comments only: **no agent
    chats and no agent runs.** An agent always runs in the app of the person who asks it, joins the shared
    project as their collaborator, and keeps its chat in that person's project folder.
  - The local copy stays in sync while online and can be saved as a file at any time.
  - Acceptance: two apps on two machines edit one project through a collaboration server; each person's agent
    edits it live for both; the server's data folder holds no chat and its process starts no agent.

## 4. Out of scope

- A hosted service: accounts, billing, a public collaboration server run by this project.
- Mobile and tablet apps.
- Automatic updates that replace the app by themselves (the app only tells about a new version).
- App store distribution (Mac App Store, Microsoft Store).
- Offline models (the agent needs Claude Code, Codex or the Claude API as today).

## 5. Working rules (binding for the implementer)

The working rules of [04-schematic-improvements.md](04-schematic-improvements.md) section 5 apply
unchanged (clean room, permissive dependencies, English in the repository, every change through the
command layer, editor actions also as tools, no regressions, order of this document, honest reports),
plus:

1. **Local-first:** nothing about a project leaves the machine unless the user invites others (D9) or the
   agent uses a model or a plugin; each of those is shown in the app.
2. **One code base:** the desktop app and the browser version share the editor and server code; desktop-only
   parts (shell, keychain, dialogs) sit behind small interfaces with a browser fallback.
3. **No hosting:** releases are GitHub downloads; nothing is deployed to any server by this work (the
   owner's rule for this personal project).
4. **Secrets in the keychain:** API keys and plugin secrets are never written to project files, the app's
   data files or logs.
5. **Old projects keep opening:** every `.hpcb` of v0.4.0 opens unchanged; chats in the browser's storage
   can be imported (D3).

## 6. Verification

| Kind | Used for |
|---|---|
| Automated tests (Vitest) | Local projects without sharing (D1), project folder round trip (D2), chats per project, summaries and crash safety (D3), autosave per project (D4), server secret and host checks (D5), no chats on the collaboration server (D9) |
| Browser / app check | D1–D7 and D9 with screenshots in the milestone notes |
| Install check | D8: the macOS packages on the owner's Mac (Windows and Linux at 1.0.0) |

## 7. Definition of done (per milestone)

- Every item of the milestone checked in this document, with its acceptance criteria met.
- `pnpm typecheck` clean, `pnpm test` passing, `pnpm build` succeeding (and the packages building, DM2).
- `docs/02-roadmap.md`, `docs/03-agents.md` and the README updated; a short demo added.
- A tagged release with notes listing what changed and what is still limited.

## 8. Progress tracking

The checkboxes in [section 3](#3-scope) are the status. The implementer ticks an item in the same commit
that completes it, and adds the commit id after the item name.

## 9. Change process

- Adding, removing or changing an item needs the owner's approval in writing (chat or commit).
- Every approved change is recorded below, with the date and a short reason, and the document version
  goes up (0.2, 0.3 …).

### Owner's answers to the open questions (2026-11-16)

1. Desktop shell: Electron (D5).
2. Systems: macOS first; Windows and Linux when the app reaches 1.0.0 (D8).
3. Code signing: no Apple Developer account yet, so unsigned builds for now (D8).
4. Project on disk: a `.hpcb` with a companion folder (D2).
5. Order: after every item of [06-agent-plugins.md](06-agent-plugins.md) is done.

### Change log

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-11-16 | First draft | — |
| 0.2 | 2026-11-16 | Owner's answer on systems: macOS first, Windows and Linux at 1.0.0 (D8, verification). Other open questions still open. | Answer by the owner in chat |
| 0.3 | 2026-11-16 | Owner's answers: Electron (D5), unsigned macOS builds until there is an Apple Developer account (D8), `.hpcb` with a companion folder (D2), work after all of 06 (AM1–AM3). | Owner (widjis), in chat: "Setuju" |

## Approval

By approving, the owner agrees to the scope, the acceptance criteria and the working rules above.

| Role | Name | Date | Version approved |
|---|---|---|---|
| Owner | widjis | 2026-11-16 | 0.3 |

Approval was given by the owner in the working chat ("Setuju" — "Agreed") and recorded here by the
implementer.
