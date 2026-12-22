// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Decisions in three steps on Stage OS (Stage contract v1, section 6): 1 Explanation, 2 Plan, 3 Decide, by Mantiq's
// own shared rules (lib/decide.js, copied from the Stage's /shared/decide.mjs by tools/vendor-decide.sh, never edited
// here). When the Stage speaks another version of the rules, Stage OS does not guess: the card opens the decision in
// the Stage's own viewer. Pure: tested in test/unit.
import * as Decide from './decide.js';

export const DECIDE_VERSION = Decide.VERSION;
export const DECIDE_SHA256 = '0671c73115ef4eab993a74de3acd2a66786e3bfff27367f4153766b8c196f82a';

// our copy is the Stage's: true when the snapshot does not say (an older Stage) or says the same version
export const rulesMatch = shared => !shared?.decide || String(shared.decide) === DECIDE_VERSION;

// A decision's face: its words, its step rail and its buttons. Each button carries what it sends:
//   decision  POST /decision (Approve, Not now, Invoverse's options)
//   step      POST /decision/step {id, step} (Read the explanation, See the plan; `fly` is the plan card)
//   explain   POST /decision/explain {id, lang, client}
//   question  the words line opens with these words
//   open      the Stage's viewer (@decision/<id>)
export function decisionFace(d, {cards = [], shared = null, lang = 'en', detail = []} = {}) {
    const id = String(d.id), title = String(d.title || 'A decision');
    const notNow = {label: 'Not now', decision: {id, approve: false}};
    if (!rulesMatch(shared))
        return {lines: detail, steps: [], ready: false, actions: [{label: 'Open on the Stage', open: `@decision/${id}`}, notNow]};
    const s = Decide.steps(d, cards);
    if (s.simple) {
        const options = Array.isArray(d.options) ? d.options.filter(o => typeof o === 'string' && o) : [];
        const actions = d.source === 'invoverse' && options.length
            ? options.map(o => ({label: o, decision: {id, choice: o}}))
            : [{label: d.source === 'install' ? 'Install' : 'Approve', decision: {id, approve: true}}];
        return {lines: detail, steps: [], ready: true, actions: [...actions, notNow]};
    }
    const explainLines = Decide.explainLines(d.explain);
    const plan = Decide.planCard(d, cards);
    const question = {label: 'I have a question', question: Decide.questionText(title, lang)};
    const askExplain = (label) => ({label, explain: {id, lang, client: 'stage-os'}});
    let first;
    if (s.explain === 'todo') first = explainLines.length ? {label: 'Read why', step: {id, step: 'explain'}} : askExplain('Explain');
    else if (s.explain === 'asked') first = null;
    else if (s.plan === 'todo') first = {label: 'See the plan', step: {id, step: 'plan'}, fly: plan?.id ?? null};
    else first = {label: 'Approve', decision: {id, approve: true}};
    const actions = [first, notNow, question].filter(Boolean);
    if (s.explain === 'done') actions.push(askExplain('Explain more'));
    // the rail: done, the step the user is on, then the next
    const rail = [{label: s.explain === 'asked' ? 'Mantiq is explaining' : 'Explanation', state: s.explain === 'done' ? 'done' : 'now'}];
    if (s.plan !== 'none') rail.push({label: 'Plan', state: s.plan === 'done' ? 'done' : s.explain === 'done' ? 'now' : 'next'});
    rail.push({label: 'Decide', state: s.ready ? 'now' : 'next'});
    return {lines: s.explain === 'done' && explainLines.length ? explainLines : detail, steps: rail, ready: s.ready, actions};
}
