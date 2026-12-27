import { describe, expect, it } from 'vitest';
import { maskColorOf } from '@hassassin/core';
import { newProject, openProject, runTool, saveProject } from '@hassassin/tools';

describe('solder mask colour', () => {
  it('is kept with the project, leaves the stackup alone and can be undone', async () => {
    const p = newProject();
    await runTool(p, 'set_stackup', { thickness: 0.8 });
    const before = structuredClone(p.doc.meta.stackup);
    expect(await runTool(p, 'get_stackup')).toMatchObject({ maskColor: null });
    expect(await runTool(p, 'set_stackup', { mask_color: 'black' })).toMatchObject({ maskColor: 'black', thickness: 0.8 });
    expect(p.doc.meta.stackup).toEqual(before);
    const again = await openProject([{ name: 'board.hpcb', text: saveProject(p) }]);
    expect(maskColorOf(again.doc)).toBe('black');
    p.history.undo();
    expect(maskColorOf(p.doc)).toBeUndefined();
  });
  it('refuses a colour it does not know', async () => {
    await expect(runTool(newProject(), 'set_stackup', { mask_color: 'pink' })).rejects.toThrow(/mask_color must be one of green/);
  });
});
