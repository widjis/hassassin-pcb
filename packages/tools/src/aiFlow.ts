/**
 * How a project works with the AI (docs/06-agent-plugins.md, A14): **AI Full** (the agent takes the project
 * through its stages, stopping after each one for the user's go-ahead) or **AI Assisted** (the user works,
 * the agent helps when asked). Kept in the project: `meta.aiFlow` (mode, current stage, whether the agent is
 * waiting for the user) and `meta.agentLimits` (the limits the user set for the agent's choices).
 */
import type { Doc } from '@hassassin/core';
import { SPEC_FIELDS, type Spec } from './gates.ts';

export type AiMode = 'full' | 'assisted';
export const AI_STAGES = ['requirements', 'schematic', 'components', 'layout', 'review'] as const;
export type AiStage = (typeof AI_STAGES)[number];

export const STAGE_TITLES: Record<AiStage, string> = {
  requirements: 'Requirements',
  schematic: 'Schematic',
  components: 'Components',
  layout: 'Layout',
  review: 'Review',
};

/** What each stage of AI Full covers (told to the agent). */
const STAGE_WORK: Record<AiStage, string> = {
  requirements: 'Complete the requirements with set_spec: ask the user about essentials that are missing (one short list of questions), propose values for the fields they left to you, and say which values are your proposals. Choose the main blocks and the key parts to use (research them with the web tools if they are on), but do not draw the schematic yet.',
  schematic: 'Draw the schematic block by block with real or generic parts, wire it, finish it (compact_blocks, tidy_wires, group boxes, sheet frame) and make run_erc clean. Do not place parts on the board yet.',
  components: 'Give every part a real footprint and a manufacturer part number within the project\'s limits (distributors, package sizes, budget), with price and stock where known; never invent part numbers. Then update_pcb so the board has every part.',
  layout: 'Set the board outline, place the parts, route every net (ground included), finish what run_drc still lists as unrouted, and only then fill the pours and check again, until run_drc has no errors and nothing is unrouted.',
  review: 'Review the whole design (decoupling, current capacity, thermal, ESD, manufacturability, the limits) and list the findings by severity, fixing what is clearly wrong after saying so.',
};

export interface AiFlow {
  mode: AiMode;
  stage: AiStage;
  /** The agent finished the stage and waits for the user's go-ahead. */
  waiting: boolean;
  /** The agent's summary of the finished stage, and what is still open. */
  summary?: string;
  open?: string;
  /** Every stage finished: the project went through review. */
  done?: boolean;
}

export type Autonomy = 'ask' | 'auto' | 'full';

/** Limits the user set for the agent's choices (A6, A13). */
export interface AgentLimits {
  distributors: string[];
  /** Smallest passive package the agent may use, e.g. "0402". */
  smallestPackage?: string;
  /** Budget per board (parts), free text with currency, e.g. "USD 8". */
  budget?: string;
  layers?: number;
  boardSize?: string;
  /** Packages the agent must not use (e.g. BGA, QFN). */
  avoid?: string[];
  autonomy: Autonomy;
  /** Removing more parts or nets than this at once always needs the user's OK (A13 gate; default 5). */
  bulkLimit?: number;
  /** Budget per part (unit price at the project quantity), e.g. "USD 1.50" (A6). */
  budgetPerPart?: string;
  /** Least stock a chosen part must have (A6). */
  minStock?: number;
  /** Manufacturers to prefer (A6). */
  preferManufacturers?: string[];
  /** Weights of the ranking, 0…3 (A5, A6). */
  weights?: { price?: number; availability?: number; size?: number; reuse?: number };
  /** Boards to build, for prices at the project quantity (A6). */
  boards?: number;
}

export const DEFAULT_LIMITS: AgentLimits = { distributors: ['LCSC', 'Mouser'], smallestPackage: '0402', layers: 2, avoid: ['BGA'], autonomy: 'auto' };

export const AUTONOMY_LABEL: Record<Autonomy, string> = { ask: 'Ask every time', auto: 'Automatic within limits', full: 'Full' };

/**
 * What the project's autonomy level (A13) lets the agent do without asking, told with every message (all
 * projects, AI Full or not).
 */
export function autonomyNote(doc: Doc | null | undefined): string {
  const l = limitsOf(doc);
  const bulk = l.bulkLimit ?? 5;
  const lines = [`Autonomy level of this project: ${AUTONOMY_LABEL[l.autonomy]}.`];
  if (l.autonomy === 'ask') lines.push('- Choosing parts: propose candidates with propose_parts; the user picks each part on its card. Plugins: ask for them with request_plugin; the user decides on a card.');
  else if (l.autonomy === 'auto') lines.push('- Choosing parts: propose_parts chooses your recommendation when it is within the project\'s limits (otherwise the user picks on its card). Plugins: read-only ones you ask for are switched on at once; others need the user on a card.');
  else lines.push('- Choosing parts: propose_parts chooses your recommendation when it is within the project\'s limits (otherwise the user picks on its card). Plugins you ask for are switched on at once.');
  lines.push(`- To choose a part: find_candidates (from the requirements and these limits), check unchecked needs of your favourite in its datasheet, then propose_parts with up to six candidates, your recommendation, its reason and why each other one was not taken. Limits for choosing parts: ${limitText(l)}.`);
  lines.push('- After a part is chosen: find_library_part for its MPN and package, check_part_pins of the match against the datasheet\'s pin table (with the page) and use it only if the pins agree (otherwise read the datasheet with find_in_datasheet / read_datasheet and record its pins, package, land pattern and ratings with propose_part_data, every value with its page, leaving out what you do not find; its checks run at once (check_part_data runs them again, also on a footprint you made): fix what fails or tell the user; when its answer says ask_user, ask the user to confirm the values first; then build the symbol and footprint from it), then propose_recommended with the parts of the datasheet\'s typical application, each with its page; place_recommended once the user agreed.');
  lines.push(`- Always ask the user first, whatever the level: removing or replacing more than ${bulk} parts or nets at once (the change is held for their OK on a card). Fabrication files, publishing to the team library, inviting people and secrets are not yours to handle.`);
  lines.push('- At the end of a reply, say what you decided on your own (plugins, parts, sources) and why; the user sees it listed.');
  return lines.join('\n');
}

export function aiFlowOf(doc: Doc | null | undefined): AiFlow | null {
  const v = doc?.meta.aiFlow as Partial<AiFlow> | undefined;
  if (!v || (v.mode !== 'full' && v.mode !== 'assisted')) return null;
  const stage = AI_STAGES.includes(v.stage as AiStage) ? (v.stage as AiStage) : 'requirements';
  return { mode: v.mode, stage, waiting: !!v.waiting, ...(v.summary ? { summary: String(v.summary) } : {}), ...(v.open ? { open: String(v.open) } : {}), ...(v.done ? { done: true } : {}) };
}

export function limitsOf(doc: Doc | null | undefined): AgentLimits {
  const v = (doc?.meta.agentLimits ?? {}) as Partial<AgentLimits>;
  // With no limit set, the layers the board has.
  const copper = Array.isArray(doc?.meta.layers) ? (doc.meta.layers as { kind: string }[]).filter((l) => l.kind === 'copper').length : 0;
  return {
    ...DEFAULT_LIMITS,
    ...(copper ? { layers: copper } : {}),
    ...v,
    distributors: Array.isArray(v.distributors) ? v.distributors.map(String) : DEFAULT_LIMITS.distributors,
    autonomy: v.autonomy === 'ask' || v.autonomy === 'full' ? v.autonomy : 'auto',
  };
}

export const nextStage = (s: AiStage): AiStage | null => AI_STAGES[AI_STAGES.indexOf(s) + 1] ?? null;

const limitText = (l: AgentLimits) =>
  [
    `distributors: ${l.distributors.length ? l.distributors.join(', ') : 'any'}`,
    l.smallestPackage ? `smallest passive package: ${l.smallestPackage}` : '',
    l.avoid?.length ? `avoid packages: ${l.avoid.join(', ')}` : '',
    l.budget ? `parts budget per board: ${l.budget}` : '',
    l.budgetPerPart ? `budget per part: ${l.budgetPerPart}` : '',
    l.minStock !== undefined ? `least stock: ${l.minStock}` : '',
    l.preferManufacturers?.length ? `preferred manufacturers: ${l.preferManufacturers.join(', ')}` : '',
    l.boards ? `boards to build: ${l.boards}` : '',
    l.weights ? `ranking weights: ${Object.entries(l.weights).map(([k, v]) => `${k} ${v}`).join(', ')}` : '',
    l.layers ? `copper layers: ${l.layers}` : '',
    l.boardSize ? `board size: ${l.boardSize}` : '',
    `choosing parts: ${l.autonomy === 'ask' ? 'ask the user to pick each part' : 'choose within these limits and list what you chose'}`,
  ]
    .filter(Boolean)
    .join('; ');

/**
 * The context the agent gets with each message of an AI Full project: the stage it is in, what that stage
 * covers, the limits, and that it stops at the end of the stage. Empty for AI Assisted.
 */
export function aiFlowNote(doc: Doc | null | undefined): string {
  const f = aiFlowOf(doc);
  if (!f || f.mode !== 'full') return '';
  const l = limitsOf(doc);
  const next = nextStage(f.stage);
  if (f.done) return `This project is in AI Full mode and has been through every stage. Help with what the user asks. Limits for your choices: ${limitText(l)}.`;
  return [
    `This project is in AI Full mode: you take it through its stages, one at a time, and stop after each for the user's go-ahead.`,
    `Current stage: ${STAGE_TITLES[f.stage]}. ${STAGE_WORK[f.stage]}`,
    `Limits for your choices: ${limitText(l)}.`,
    f.waiting
      ? `You finished this stage and the user has not continued yet: do what they ask in this message (changes within this stage), then call finish_stage again with an updated summary. Do not start ${next ? `the ${STAGE_TITLES[next]} stage` : 'anything else'}.`
      : `When the stage is done, mark your checklist done, call finish_stage with a short summary of what you did and what is open, then end your reply. Decisions only the user can make (a choice between options, a value to confirm) go to them with ask_user in the same reply, as buttons, not as prose in the summary. Never start ${next ? `the ${STAGE_TITLES[next]} stage` : 'anything beyond the review'} yourself: the user starts it.`,
  ].join('\n');
}

export interface WizardAnswers {
  description: string;
  spec: Partial<Spec>;
  limits: AgentLimits;
}

/** The first message of an AI Full project, built from the wizard. */
export function wizardPrompt(a: WizardAnswers): string {
  const given = SPEC_FIELDS.filter((f) => f.key !== 'goal' && (a.spec[f.key] ?? '').trim()).map((f) => `- ${f.label}: ${a.spec[f.key]!.trim()}`);
  const open = SPEC_FIELDS.filter((f) => f.key !== 'goal' && !(a.spec[f.key] ?? '').trim()).map((f) => f.label);
  return [
    `I want to build: ${a.description.trim()}`,
    given.length ? `Requirements I know:\n${given.join('\n')}` : 'I have not given other requirements.',
    open.length ? `Propose values for: ${open.join(', ')} (say they are your proposals).` : '',
    `Limits for your choices: ${limitText(a.limits)}.`,
    'Start with the Requirements stage.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A message that only says "go on" (English or Indonesian): while a stage waits it starts the next one. */
export function isGoAhead(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[.!…]+$/, '');
  return /^(lanjut(kan)?( aja| saja| ya)?|ya,? lanjut(kan)?|oke?,? lanjut(kan)?|gas|next|continue|go( on| ahead)?|ok(ay)?,? (continue|go on)|proceed|lanjut ke (tahap )?(berikut(nya)?|selanjutnya))$/.test(t);
}

/** A short project name from the wizard's description. */
export function projectNameFrom(description: string): string {
  const words = description.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
  return words.slice(0, 40) || 'New project';
}
