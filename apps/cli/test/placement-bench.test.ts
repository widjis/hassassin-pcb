/** The benchmark of docs/10, E5: what an agent without the eyes must not get. */
import { expect, it } from 'vitest';
import { filterMessage } from '../bench/placement.ts';

const answer = () => {
  const r = { moved: ['C1'], placement: { better: 1 }, reasonsBroken: [{ id: 'w' }], deep: [{ placement: 1, x: 2 }] };
  return { id: 1, result: { content: [{ type: 'text', text: JSON.stringify(r) }], structuredContent: r } };
};
const list = () => ({ id: 2, result: { tools: ['move_part', 'placement_report', 'placement_rules', 'set_reason', 'view_board', 'autoroute', 'review_design'].map((name) => ({ name, description: 'Moves a part. Look at placement_report after it.' })) } });

it('takes the measures, the rules and the reasons out of what the agent sees, and only there', () => {
  const blind = filterMessage(answer(), 'without').result;
  expect(JSON.parse(blind.content[0].text)).toEqual({ moved: ['C1'], deep: [{ x: 2 }] });
  expect(blind.structuredContent).toEqual({ moved: ['C1'], deep: [{ x: 2 }] });
  expect(filterMessage(answer(), 'with')).toEqual(answer());
  const names = (s: 'without' | 'with' | 'pictures') => filterMessage(list(), s).result.tools.map((t: { name: string }) => t.name);
  expect(names('without')).toEqual(['move_part']);
  expect(names('with')).toEqual(['move_part', 'placement_report', 'placement_rules', 'set_reason']);
  expect(names('pictures')).toEqual(['move_part', 'placement_report', 'placement_rules', 'set_reason', 'view_board']);
  expect(filterMessage(list(), 'without').result.tools[0].description).toBe('Moves a part.');
});
