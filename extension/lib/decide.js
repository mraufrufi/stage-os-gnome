// Shared rule module (Stage contract v1, section 6). MIT licence: Stage OS may vendor this file.
// Pure ESM: no window, DOM, fetch or node: imports, no side effects. Served at /shared/decide.mjs;
// the page (/decide.js) and the Stage server get the same rules wrapped. Bump VERSION on any change.
// Decisions in three steps (2026-12-01: approvals go through a proper channel: explanation first, then a
// plan, then approve or not). A decision may carry:
//   explain: up to 6 short lines (what it is, why, what it costs, what the user must do, how to undo)
//   plan:    the id of a card on the Stage with the plan
//   simple:  true for small routine approvals the user already asked for (e.g. installing a build they said yes to)
// A simple decision works as before: Approve / Not now. Install decisions (tools/self-build.sh ready) and Invoverse's
// own decisions (their buttons go straight back to Invoverse) are always simple. Every other decision shows three
// steps: 1 Explanation, 2 Plan, 3 Decide. Approve opens only after the explanation was opened (or, for a decision
// without explain lines, Mantiq answered its "Explain") AND, when its plan card is on the Stage, the plan was seen, on
// any screen. The Stage keeps that per decision in state.json ("explained", "planSeen": when). Nothing here approves.
//
// Pure rules, shared by the page, the Stage server and Stage OS.
export const VERSION = '1.1';
const MAX_LINES = 6, LINE_LEN = 160;
const isSimple = (d) => !!d && (d.simple === true || d.source === 'install' || d.source === 'invoverse');
// Cleans what Mantiq sent: explain as a list of short lines (a single string is split on new lines).
function explainLines(v) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n/) : [];
  return list.map((l) => String(l == null ? '' : l).replace(/\s+/g, ' ').replace(/^[-•*]\s*/, '').trim().slice(0, LINE_LEN)).filter(Boolean).slice(0, MAX_LINES);
}
// The plan counts only when its card is on the Stage (a plan that isn't there can't be seen, so it can't hold Approve).
const planCard = (d, cards) => (d && d.plan ? (cards || []).find((c) => c && c.id === d.plan) || null : null);
// Where a decision stands: explain 'done' | 'asked' (Mantiq is answering) | 'todo'; plan 'done' | 'todo' | 'none'.
function steps(d, cards) {
  if (isSimple(d)) return { simple: true, explain: 'done', plan: 'none', ready: true };
  const explain = d.explained ? 'done' : d.explainAsked ? 'asked' : 'todo';
  const plan = !planCard(d, cards) ? 'none' : d.planSeen ? 'done' : 'todo';
  return { simple: false, explain, plan, ready: explain === 'done' && plan !== 'todo', lines: explainLines(d.explain).length };
}
const ready = (d, cards) => steps(d, cards).ready;
// What "Explain more" / "Explain" sends as the user, and what "I have a question" puts in the words line.
const urdu = (lang) => /^ur/i.test(String(lang || ''));
const explainText = (title, lang) => (urdu(lang)
  ? `فیصلہ کرنے سے پہلے یہ سمجھائیں: ${title}۔ یہ کیا کرتا ہے، کیوں، اس پر کیا لاگت آئے گی، آپ کو مجھ سے کیا چاہیے، اور اسے واپس کیسے کیا جائے۔`
  : `Explain this before I decide: ${title}. What it does, why, what it costs, what you need from me, how to undo it.`);
const questionText = (title, lang) => (urdu(lang) ? `${title} کے بارے میں سوال: ` : `Question about ${title}: `);
// The user typed or said the Explain words themselves: which waiting decision it is about (its answer counts too).
function explainFor(text, decisions) {
  const t = String(text || '');
  if (!/^(Explain this before I decide: |فیصلہ کرنے سے پہلے یہ سمجھائیں: )/.test(t)) return null;
  const hits = (decisions || []).filter((d) => d && d.title && !isSimple(d) && t.includes(d.title));
  return hits.sort((a, b) => b.title.length - a.title.length)[0] || null;
}

export { MAX_LINES, isSimple, explainLines, planCard, steps, ready, explainText, questionText, explainFor };
