/**
 * Datasheet benchmark and release gate (docs/06-agent-plugins.md, A11).
 *
 *   node apps/cli/bench/datasheets.ts [--set <parts.json>] [--forms <folder>] [--out <results.json>]
 *                                     [--baseline <results.json>] [--tolerance 0.05] [--verbose]
 *
 * The parts (`datasheet-parts.json` beside this file) are names in the official KiCad libraries; their
 * symbols and footprints are read from the local KiCad install (or the downloaded copy), never copied into
 * the repository. No network.
 *
 * - Without `--forms`: synthetic forms written from each known-good part, then the same form with one known
 *   mistake each. Measures false flags on correct forms, what the footprint builder can build and how close
 *   it comes, and which mistakes the checks catch.
 * - With `--forms <folder>`: the agent's recorded forms (`<MPN>.json`, as `get_part_data` returns them; the
 *   MPN with / replaced by _), or the agent's `propose_part_data` input, read as the tool reads it; the
 *   stored datasheet's page texts from `<MPN>.pages.json` (an array of strings) or from the datasheets store
 *   by SHA-256 (`--store`, default ~/.cache/hassassin/datasheets), for the A8 measure. Scored in fit mode
 *   (see `scoreForm`). These clear package families for automatic proposals: at least 5 parts and no
 *   wrong-but-passed part.
 * - `--baseline`: exit 1 when a family got worse than the recorded results (the release gate).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkAgainstText,
  clearedFamilies,
  compareMutations,
  compareWithBaseline,
  familyTable,
  MUTATIONS,
  mutate,
  mutationTable,
  readPartData,
  scoreForm,
  syntheticForm,
  truthOf,
  type FamilyRow,
  type MutationRow,
  type PartData,
  type PartScore,
  type Truth,
} from '@hassassin/tools';
import { kicadSystemLibrary } from '../../../packages/tools/src/nodeLib.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const here = dirname(fileURLToPath(import.meta.url));
const setPath = opt('--set') ?? join(here, 'datasheet-parts.json');
const formsDir = opt('--forms');
const tolerance = Number(opt('--tolerance') ?? 0.05);
const verbose = args.includes('--verbose');
const store = opt('--store') ?? join(homedir(), '.cache', 'hassassin', 'datasheets');

const lib = kicadSystemLibrary();
if (!lib) throw new Error('No KiCad libraries found: install KiCad, or set KICAD_SYMBOL_DIR and KICAD_FOOTPRINT_DIR');
const set = JSON.parse(readFileSync(setPath, 'utf8')) as { parts: { mpn: string; symbol: string; footprint?: string }[] };

const truths: Truth[] = [];
const missing: string[] = [];
for (const e of set.parts) {
  const part = await lib.getPart(`kicad:${e.symbol}`);
  const fpName = e.footprint ?? part?.footprint;
  const fp = fpName ? await lib.getFootprint(fpName) : null;
  if (!part || !fp || !fpName) {
    missing.push(`${e.mpn} (${e.symbol}${fpName ? `, ${fpName}` : ''})`);
    continue;
  }
  truths.push(truthOf(e.mpn, part, fp, fpName));
}
if (missing.length) console.log(`Not in the local KiCad libraries (left out): ${missing.join(', ')}`);

const fmt = (n: number | null) => (n === null ? '–' : n.toFixed(3));
function printFamilies(title: string, rows: FamilyRow[]) {
  console.log(`\n${title}`);
  console.log('| Family | Parts | Pin map exact | Footprint built | Max pad position error (mm) | Max pad size error (mm) | Flagged | Wrong | Wrong but passed | … one footprint path |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.family} | ${r.parts} | ${r.pinMapExact} | ${r.footprintBuilt} | ${fmt(r.maxPosError)} | ${fmt(r.maxSizeError)} | ${r.flagged} | ${r.wrong} | ${r.wrongPassed} | ${r.wrongPassedOnePath} |`);
  const t = rows.reduce((a, r) => ({ parts: a.parts + r.parts, exact: a.exact + r.pinMapExact, built: a.built + r.footprintBuilt, flagged: a.flagged + r.flagged, wrong: a.wrong + r.wrong, wp: a.wp + r.wrongPassed, wp1: a.wp1 + r.wrongPassedOnePath }), { parts: 0, exact: 0, built: 0, flagged: 0, wrong: 0, wp: 0, wp1: 0 });
  console.log(`| **All** | ${t.parts} | ${t.exact} | ${t.built} | | | ${t.flagged} | ${t.wrong} | ${t.wp} | ${t.wp1} |`);
}
const detail = (s: PartScore) => `${s.mpn} [${s.family}, ${s.variant}]: ${[...s.pinDiffs, ...s.pads.diffs].slice(0, 4).join('; ') || 'right'}${s.flagged ? ` — flagged by ${s.failedChecks.join(', ')}` : ''}`;

const results: Record<string, unknown> = { set: basename(setPath), tolerance, parts: truths.length };

if (!formsDir) {
  const correct = truths.map((t) => scoreForm(t, syntheticForm(t), 'correct', { tolerance }));
  const muts: PartScore[] = [];
  for (const t of truths) {
    const f = syntheticForm(t);
    for (const { kind } of MUTATIONS) {
      const g = mutate(f, kind);
      if (g) muts.push(scoreForm(t, g, kind, { tolerance }));
    }
  }
  const fam = familyTable(correct);
  printFamilies(`Synthetic correct forms (${truths.length} parts): the builder and the checks on a right reading`, fam);
  const wrongOnes = correct.filter((s) => s.wrong || s.flagged);
  if (wrongOnes.length) {
    console.log('\nCorrect forms built wrong or flagged:');
    for (const s of verbose ? wrongOnes : wrongOnes.slice(0, 25)) console.log(`- ${detail(s)}`);
    if (!verbose && wrongOnes.length > 25) console.log(`- … ${wrongOnes.length - 25} more (--verbose)`);
  }
  const mt = mutationTable(muts);
  const mutFam = familyTable(muts.filter((s) => s.wrong));
  console.log('\nOne known mistake per form: caught by the checks, or wrong but passed');
  console.log('| Mistake | Wrong forms | Caught | Wrong but passed | … one footprint path |');
  console.log('|---|---|---|---|---|');
  for (const r of mt) console.log(`| ${r.label} | ${r.wrong} | ${r.caught} | ${r.escaped} | ${r.escapedOnePath} |`);
  printFamilies('The mistaken forms per family', mutFam);
  if (verbose) for (const s of muts.filter((x) => x.wrong && !x.flagged)) console.log(`- passed: ${detail(s)}`);
  Object.assign(results, { mode: 'synthetic', families: fam, mutations: mt.map(({ escapedParts, ...r }) => ({ ...r, escapedParts })), mutationFamilies: mutFam });
} else {
  const scores: PartScore[] = [];
  const noForm: string[] = [];
  const refused: string[] = [];
  for (const t of truths) {
    const base = join(formsDir, t.mpn.replace(/[/\\]/g, '_'));
    if (!existsSync(`${base}.json`)) {
      noForm.push(t.mpn);
      continue;
    }
    const raw = JSON.parse(readFileSync(`${base}.json`, 'utf8')) as Record<string, unknown>;
    // The stored datasheet's pages: beside the form, or in the datasheets store by its SHA-256.
    const sha = typeof raw.datasheet_sha256 === 'string' ? raw.datasheet_sha256 : (raw.datasheet as { sha256?: string } | undefined)?.sha256;
    const pages = existsSync(`${base}.pages.json`) ? (JSON.parse(readFileSync(`${base}.pages.json`, 'utf8')) as string[]) : sha && existsSync(join(store, `${sha}.json`)) ? (JSON.parse(readFileSync(join(store, `${sha}.json`), 'utf8')) as { pages: string[] }).pages : null;
    let f: PartData;
    if (raw.check) f = raw as unknown as PartData;
    else {
      // propose_part_data's input, read as the tool reads it (a form it refuses is counted as refused).
      try {
        const form = readPartData(raw, pages ? pages.length : null);
        f = { ...form, state: 'proposed', by: 'agent', at: '', check: pages ? { against: 'datasheet text', ...checkAgainstText(form, pages) } : { against: 'not available', values: 0, notOnPage: [] } };
      } catch (e) {
        refused.push(`${t.mpn} (${(e as Error).message})`);
        continue;
      }
    }
    scores.push(scoreForm(t, f, 'recorded', { tolerance, pages, mode: 'fit' }));
  }
  if (noForm.length) console.log(`No recorded form (left out): ${noForm.join(', ')}`);
  if (refused.length) console.log(`Refused by propose_part_data (as the agent would be told): ${refused.join('; ')}`);
  const fam = familyTable(scores);
  printFamilies(`Recorded forms (${scores.length} parts)`, fam);
  const withPages = scores.filter((s) => s.values !== undefined);
  if (withPages.length) console.log(`\nA8: ${withPages.filter((s) => s.notOnPage === 0).length}/${withPages.length} forms with every filled value on its page (${withPages.reduce((a, s) => a + (s.notOnPage ?? 0), 0)} of ${withPages.reduce((a, s) => a + (s.values ?? 0), 0)} values not found)`);
  for (const s of scores.filter((x) => x.wrong)) console.log(`- ${s.flagged ? 'flagged' : 'PASSED'}: ${detail(s)}`);
  const cleared = clearedFamilies(fam);
  console.log(`\nFamilies with no wrong-but-passed part (may be switched on for automatic proposals): ${cleared.join(', ') || 'none'}`);
  Object.assign(results, { mode: 'recorded', refused: refused.length, families: fam, cleared, a8: withPages.map((s) => ({ mpn: s.mpn, values: s.values, notOnPage: s.notOnPage })) });
}

const out = opt('--out');
if (out) writeFileSync(out, `${JSON.stringify(results, null, 1)}\n`);
const basePath = opt('--baseline');
if (basePath) {
  const base = JSON.parse(readFileSync(basePath, 'utf8')) as { mode: string; families: FamilyRow[]; mutations?: MutationRow[] };
  if (base.mode !== results.mode) throw new Error(`The baseline is a ${base.mode} run, this one ${String(results.mode)}`);
  const worse = [...compareWithBaseline(results.families as FamilyRow[], base.families), ...(base.mutations ? compareMutations(results.mutations as MutationRow[], base.mutations) : [])];
  if (worse.length) {
    console.log(`\nRelease held: worse than ${basePath}\n${worse.map((w) => `- ${w}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log(`\nNo family worse than ${basePath}.`);
}
