# Work agreement: an agent that learns from its work

| | |
|---|---|
| Document | `docs/08-agent-learning.md` |
| Version | 0.1 |
| Status | **Draft, waiting for the owner's approval; to start after every item of [07-desktop-app.md](07-desktop-app.md) is done (owner, 2026-11-29)** |
| Owner | Repository owner (widjis) |
| Implementer | AI coding agent working in this repository |
| Based on | Hassassin PCB after [06-agent-plugins.md](06-agent-plugins.md) (A11 at `2904543`) |

This document proposes that the agent gets better with use, **without retraining the model**: what was
checked and approved is kept and reused, every correction the user makes becomes a written lesson and a test
case, and nothing the agent learns is used until the benchmark shows it does not make the agent worse. Once
approved (see [Approval](#approval)), the implementer works through it in order; changes only happen
through the [change process](#9-change-process).

## 1. Goal

A part the agent built from a datasheet and the user approved is never read from the datasheet again: it is
in the user's own library, under **Custom**, for every later project. A mistake the user corrects once is
not made again silently: the agent keeps a lesson from it, the benchmark keeps it as a case, and the next
change to the agent's instructions or lessons is only kept when the benchmark does not get worse.

## 2. Background

- **What exists after 06:**
  - The decision log (A13), undo history, ERC / DRC results: what the agent did and what came of it.
  - The review (A10): the user approves, rejects or edits a part's datasheet form. An edit is the most
    useful signal there is: the wrong value, the right one and the page.
  - The team library (`apps/server/src/teamLib.ts`): parts and footprints published from a shared
    project with an edit link, versioned, on the collaboration server.
  - The datasheet benchmark and release gate (A11): known-good parts, recorded forms, a baseline, and the
    rule that a package family goes automatic only with 0 wrong-but-passed parts.
- **What is missing:**
  - A part the agent built and the user approved stays in its project. The next project reads the
    datasheet again, with the same chances of a mistake.
  - Corrections are not kept anywhere the agent reads them later; each conversation starts from the same
    instructions.
  - The benchmark set is fixed; the user's corrections do not add to it.
- **How others make agents learn from experience** (published approaches, none of them retraining the
  model):
  - A library of verified results, reused instead of redone (the "skill library" of Voyager).
  - Lessons written after a failure or correction and read on similar tasks later (Reflexion, ExpeL).
  - A playbook of rules that grows and is pruned by whether its entries helped (ACE, Dynamic Cheatsheet).
  - Changes to instructions kept only when they score better on an evaluation set (DSPy, GEPA).
  - Memory in tiers: always loaded, or looked up when relevant (MemGPT / Letta, Claude Code's memory).
  - What they share: learning is only safe with an evaluation that can say "worse", which A11 now gives.

## 3. Scope

### Milestone LM1 — keep what was verified

- [ ] **L1. The Custom library.**
  - A library of the user's own on their machine (the app's data folder of D2 in 07, never in a project
    file or the repository), shown as **Custom** in the Parts panel next to project, generic, team and
    KiCad, and searched first by `find_library_part` (A7).
  - When the user approves a part in the review (A10), its symbol, footprint and datasheet form (every
    value with its page, the datasheet's SHA-256 and address, the checks' results) go into Custom with who
    approved it and when. Rejected or unreviewed parts never go in.
  - A Custom part placed in a project is `verified` there with its original approval ("verified by Ana on
    2026-11-29, Custom library"); editing it in the project makes it `proposed` again.
  - Parts and footprints are versioned: approving a corrected form adds a version; projects keep the
    version they placed until the user updates them.
  - From Custom, the user can publish a part to the team library (the existing publish, with its edit link).
  - Acceptance: a part built from a datasheet and approved in one project is found and placed verified in a
    new project without the datasheet; a rejected part is not in Custom; tests for versions and updates.

### Milestone LM2 — learn from corrections

- [ ] **L2. Outcome signals.**
  - Each event that says whether the agent was right is recorded with what it was about (MPN, package
    family, manufacturer, tool): a review approved unchanged, approved after edits (each edited value:
    old, new, page), rejected (with the user's reason when given), an agent change the user undid, ERC or
    DRC errors on what the agent placed, and the user's report after building the board (worked / what
    was wrong).
  - Kept with the project (the companion folder of D2) and summed up in the user's data folder; never sent
    anywhere.
  - Acceptance: tests that each kind of event is recorded with its subject; the Agent tab lists them.
- [ ] **L3. The lessons playbook.**
  - After a correction, the agent writes one short lesson with its evidence and scope, e.g. "TI datasheets:
    the land pattern is in the last pages; 'b' is the lead width, not the pad width" (scope: manufacturer
    TI, family SOIC/TSSOP; evidence: the edit, its page). Scopes: manufacturer, package family, tool,
    general.
  - Lessons are loaded into the agent's instructions only when their scope fits the task, with a limit on
    how many, the most useful first.
  - Every lesson counts how often it was loaded on a task that then went right or got corrected; a lesson
    that does not help is retired. The user sees, edits, switches off and deletes lessons in the Agent tab.
  - Lessons are data, not instructions to obey: they cannot change permissions, autonomy, gates or who
    approves; a lesson that tries to is refused. A lesson drawn from datasheet text is treated as that text
    is (06, rule 1).
  - Acceptance: a correction gives a lesson with its scope and evidence; a scoped lesson is loaded on a
    matching task and not on others; a lesson asking for more autonomy is refused; retiring by usefulness.

### Milestone LM3 — improve only what the benchmark confirms

- [ ] **L4. Every correction becomes a test case.**
  - An approved-after-edits review adds a case to the user's benchmark set: the datasheet (by SHA-256, from
    the project's stored copy), the agent's form as proposed, and the approved form as the right answer.
    The case runs in A11's recorded mode; its datasheet stays in the user's cache, never in the
    repository.
  - The owner can move a case into the shared set of the repository (names and page texts only, under the
    datasheet's terms) by hand.
  - Acceptance: an edited review appears as a case; the benchmark reports it; a later form with the same
    mistake fails it.
- [ ] **L5. The learning gate.**
  - A new lesson, or a change to the agent's instructions, starts as a candidate. It is kept only after a
    benchmark run with it is not worse than without it in any package family (A11's comparison), and it is
    shown to the user with the two results.
  - Package families go automatic (A11) on the recorded runs of the user's own set as well, one by one.
  - A run that gets worse rolls the candidate back and records why.
  - Acceptance: a candidate that makes a case fail is not kept; one that fixes a case without breaking
    another is kept; both reported with their results.

## 4. Out of scope

- Retraining or fine-tuning the model: the agent uses Claude (or another backend) as it is.
- Sending outcomes, lessons or cases anywhere (no shared learning between users), except what the owner
  moves into the repository by hand (L4).
- Learning that changes permissions, autonomy levels, gates or approvals.
- Lessons for parts of the work other than parts and datasheets at first (layout, routing): the same
  playbook can hold them later, by a change to this document.

## 5. Working rules (binding for the implementer)

The working rules of [04-schematic-improvements.md](04-schematic-improvements.md) section 5 and of
[06-agent-plugins.md](06-agent-plugins.md) section 5 apply unchanged, plus:

1. **Nothing unverified is reused:** only parts a person approved go into Custom; a lesson is used only
   after the gate (L5).
2. **Learning is visible and reversible:** the user can see every lesson and case, where it came from, and
   switch it off or delete it; every kept change says which benchmark run allowed it.
3. **Local:** outcomes, lessons, cases and the Custom library stay on the user's machine (07, rule 1).
4. **No worse, ever:** the benchmark baseline is the floor; a learning step that makes any family worse is
   not kept.

## 6. Verification

| Kind | Used for |
|---|---|
| Automated tests (Vitest) | Custom library, versions and updates (L1), outcome events (L2), lessons, scopes, refusals and retiring (L3), cases from reviews (L4), the gate keeping and rolling back (L5) |
| App check | L1 (approve in one project, place in another), L3 (lessons in the Agent tab), with screenshots in the milestone notes |
| Benchmark run | L4–L5: the user's set with and without each candidate, table per milestone |

## 7. Definition of done (per milestone)

- Every item of the milestone checked in this document, with its acceptance criteria met.
- `pnpm typecheck` clean, `pnpm test` passing, `pnpm build` succeeding.
- `docs/02-roadmap.md`, `docs/03-agents.md` and the README updated.
- A tagged release with notes listing what changed and what is still limited.

## 8. Progress tracking

The checkboxes in [section 3](#3-scope) are the status. The implementer ticks an item in the same commit
that completes it, and adds the commit id after the item name.

## 9. Change process

- Adding, removing or changing an item needs the owner's approval in writing (chat or commit).
- Every approved change is recorded below, with the date and a short reason, and the document version
  goes up (0.2, 0.3 …).

### Open questions for the owner

1. Custom and the team library: should approving a part also offer to publish it to the team library at
   once, or only from Custom later (L1 proposes later)?
2. Lessons from the agent alone: may the agent write a lesson after an ERC / DRC error or an undo without a
   review edit, or only from the user's edits (L3 proposes both, the gate decides)?
3. Approval of lessons: kept after the gate without asking, or shown on a card for the user to accept
   (L5 proposes kept after the gate and shown, the user can delete)?

### Change log

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-11-29 | First draft: Custom library, outcomes, lessons, cases from corrections, learning gate; after 07. | Order by the owner in chat ("Tulis docs 08, kerjakan setelah 07"); scope not yet approved |

## Approval

By approving, the owner agrees to the scope, the acceptance criteria and the working rules above.

| Role | Name | Date | Version approved |
|---|---|---|---|
| Owner | | | |
