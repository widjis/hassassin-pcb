/**
 * K4 (docs/09-kicad-basics.md): no-connect marks are placed and taken off here, move with their part, go when
 * the pin is wired, and mean the same to KiCad.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kicadSchematic, noConnectPins, runErc } from '@hassassin/core';
import { newProject, openProject, runTool, type Project } from '@hassassin/tools';

/** R1 and R2 side by side with nothing wired, and U1 with four pins. */
async function board(): Promise<Project> {
  const p = newProject('nc');
  await runTool(p, 'add_part', { kind: 'resistor', x: 0, y: 0 });
  await runTool(p, 'add_part', { kind: 'resistor', x: 25.4, y: 0 });
  await runTool(p, 'add_part', { kind: 'ic', x: 60.96, y: 0, pins: 4 });
  return p;
}
const open = (p: Project) => runErc(p.doc, p.engine).violations.filter((v) => v.kind === 'unconnectedPin').map((v) => v.message.replace(/^(\S+) pin (\S+).*/, '$1.$2')).sort();
const marks = (p: Project) => [...noConnectPins(p.doc, p.engine)].map((u) => { const n = p.doc.nodes.get(u)!; return `${p.doc.nodes.get(n.parent!)!.name}.${n.props.number}`; }).sort();
const nodes = (p: Project) => [...p.doc.nodes.values()].filter((n) => n.type === 'noconnect').length;

describe('K4: no-connect marks', () => {
  it('marks pins, which clears their ERC error, and takes the mark off again; one undo step each', async () => {
    const p = await board();
    expect(open(p)).toHaveLength(8);
    await runTool(p, 'mark_no_connect', { pins: ['U1.1', 'U1.2'] });
    expect(marks(p)).toEqual(['U1.1', 'U1.2']);
    expect(open(p)).toEqual(['R1.1', 'R1.2', 'R2.1', 'R2.2', 'U1.3', 'U1.4']);
    // Again: nothing doubles.
    await runTool(p, 'mark_no_connect', { pins: 'U1.1 U1.2' });
    expect(nodes(p)).toBe(2);
    await runTool(p, 'mark_no_connect', { pins: ['U1.1'], remove: true });
    expect(marks(p)).toEqual(['U1.2']);
    p.history.undo();
    expect(marks(p)).toEqual(['U1.1', 'U1.2']);
    p.history.undo();
    expect(nodes(p)).toBe(0);
  });

  it('refuses a connected pin, says to what, and then marks none of them', async () => {
    const p = await board();
    await runTool(p, 'connect_pins', { from: 'R1.2', to: 'R2.2' });
    await expect(runTool(p, 'mark_no_connect', { pins: ['R1.1', 'R1.2'] })).rejects.toThrow(/R1\.2 is connected/);
    await runTool(p, 'add_label', { pin: 'U1.1', name: 'SDA' });
    await expect(runTool(p, 'mark_no_connect', { pins: ['U1.1'] })).rejects.toThrow(/U1\.1 is connected.*SDA/);
    await expect(runTool(p, 'mark_no_connect', { pins: ['U1.9'] })).rejects.toThrow();
    expect(nodes(p)).toBe(0);
  });

  it('moves and turns with its part, and goes with it when it is deleted', async () => {
    const p = await board();
    await runTool(p, 'mark_no_connect', { pins: ['U1.1', 'U1.3'] });
    await runTool(p, 'move_symbol', { ref: 'U1', x: 81.28, y: 30.48, rotation: 90 });
    expect(marks(p)).toEqual(['U1.1', 'U1.3']);
    await runTool(p, 'delete', { target: 'U1' });
    expect(nodes(p)).toBe(0);
    p.history.undo();
    expect(marks(p)).toEqual(['U1.1', 'U1.3']);
  });

  it('wiring, labelling or powering the pin takes the mark off, and undo brings it back', async () => {
    const p = await board();
    await runTool(p, 'mark_no_connect', { pins: ['R1.2', 'R2.2', 'U1.1', 'U1.2'] });
    await runTool(p, 'connect_pins', { from: 'R1.2', to: 'R2.2' });
    expect(marks(p)).toEqual(['U1.1', 'U1.2']);
    p.history.undo();
    expect(marks(p)).toEqual(['R1.2', 'R2.2', 'U1.1', 'U1.2']);
    await runTool(p, 'add_label', { pin: 'U1.1', name: 'SDA' });
    await runTool(p, 'add_power', { pin: 'U1.2', net: 'GND' });
    expect(marks(p)).toEqual(['R1.2', 'R2.2']);
    expect(runErc(p.doc, p.engine).violations.filter((v) => v.kind === 'noConnectConnected')).toEqual([]);
  });

  it('leaves a mark on a pin that was already connected in an opened file: ERC says so', async () => {
    const p = await board();
    await runTool(p, 'connect_pins', { from: 'R1.2', to: 'R2.2' });
    const s = kicadSchematic(p.doc, p.engine, { project: 'nc' });
    const root = s.files.find((f) => f.name === s.root)!;
    const wire = /\(wire \(pts \(xy ([-\d.]+) ([-\d.]+)\)/.exec(root.text)!;
    const text = root.text.trimEnd().replace(/\)$/, `(no_connect (at ${wire[1]} ${wire[2]}) (uuid "0f0f0f0f-0000-4000-8000-000000000001")))`);
    const q = openProject([{ name: 'nc.kicad_sch', text }]);
    const bad = () => runErc(q.doc, q.engine).violations.filter((v) => v.kind === 'noConnectConnected').length;
    expect(bad()).toBe(1);
    await runTool(q, 'add_label', { pin: 'U1.1', name: 'X' });
    expect(bad()).toBe(1);
    // Taking such a mark off is always allowed.
    const pin = marks(q)[0]!;
    await runTool(q, 'mark_no_connect', { pins: [pin], remove: true });
    expect(bad()).toBe(0);
  });
});

const KICAD_CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli'].find((x) => existsSync(x));
describe.runIf(!!KICAD_CLI)('K4 against KiCad (kicad-cli)', { timeout: 60_000 }, () => {
  it('KiCad finds the same unconnected pins before and after marking', async () => {
    const p = await board();
    const kicad = (): number => {
      const r = kicadSchematic(p.doc, p.engine, { project: 'nc' });
      const dir = mkdtempSync(join(tmpdir(), 'hk4-'));
      try {
        for (const f of r.files) writeFileSync(join(dir, f.name), f.text);
        try {
          execFileSync(KICAD_CLI!, ['sch', 'erc', '--format', 'json', '-o', join(dir, 'e.json'), join(dir, r.root)], { stdio: 'ignore' });
        } catch {
          /* exits non-zero when it finds errors */
        }
        const k = JSON.parse(readFileSync(join(dir, 'e.json'), 'utf8')) as { sheets: { violations: { type: string }[] }[] };
        const all = k.sheets.flatMap((s) => s.violations.map((v) => v.type));
        expect(all.filter((t) => t.startsWith('no_connect'))).toEqual([]);
        return all.filter((t) => t === 'pin_not_connected').length;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    expect(kicad()).toBe(open(p).length);
    await runTool(p, 'mark_no_connect', { pins: ['R1.1', 'U1.1', 'U1.4'] });
    expect(open(p)).toHaveLength(5);
    expect(kicad()).toBe(5);
  });
});
