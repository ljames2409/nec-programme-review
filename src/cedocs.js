'use strict';
// Compensation event documents (instruction, notification, drawings, quotation): what kind each is, the dates and
// references they give, and the work they describe, so the quotation programme can be checked against them.
const { parseDate, STOP, words } = require('./text');

const KINDS = ['Instruction', 'Notification', 'Quotation', 'Drawing', 'Programme', 'Other'];

// Sort a CE document. The file name decides first (a notification often quotes the instruction it follows).
function classifyCeDoc(name, pages) {
  const nm = String(name || '').toLowerCase().replace(/[_\-.]+/g, ' ');
  const text = (pages || []).join(' ');
  const head = text.slice(0, 1500);
  const perPage = text.length / Math.max(1, (pages || []).length);
  if (/\b(dwg|drawing|drg)\b|\bga\b|general arrangement/.test(nm)) return 'Drawing';
  if (/\b(notification|notice|cen\s*\d*|early warning|ewn)\b/.test(nm)) return 'Notification';
  if (/\b(instruction|pmi\s*\d*|smi\s*\d*)\b/.test(nm)) return 'Instruction';
  if (/\b(activity id|activity name|task name)\b/i.test(head) && /\bstart\b/i.test(head) && /\bfinish\b/i.test(head)) return 'Programme';
  if (/\b(quotation|quote)\b/.test(nm) || /^.{0,300}\bquotation\b/i.test(head)) return 'Quotation';
  if (perPage < 1200 && /\b(drawing (no|number)|dwg\.? no|scale\s*1\s*:)/i.test(head)) return 'Drawing';
  if (/\b(notif(y|ies|ication) of (a )?compensation event|compensation event notification)\b/i.test(head)) return 'Notification';
  if (/\b(project manager'?s instruction|instruction to (change|submit)|i (hereby )?instruct|you are (hereby )?instructed)\b/i.test(head)) return 'Instruction';
  return 'Other';
}

// The date a letter-style document is dated: a "Date:" / "dated" line near the top, else its first date.
function docDate(pages) {
  const head = String((pages || [])[0] || '').slice(0, 2500);
  const m = head.match(/\b(?:date(?:d| of (?:instruction|issue|notification))?|issued)\s*[:\-]?\s*(.{6,30})/i);
  return (m && parseDate(m[1])?.iso) || parseDate(head)?.iso || null;
}
function refOf(name, pages) {
  const m = `${name} ${(pages || [])[0] || ''}`.match(/\b(CE|CEN|PMI|SMI)\s*(?:no\.?|number|ref\.?)?\s*[-_#:.]?\s*0*(\d{1,4})\b/i);
  return m ? `${m[1].toUpperCase() === 'CEN' ? 'CE' : m[1].toUpperCase()} ${+m[2]}` : null;
}

// The subject line of an instruction or notification, e.g. "Signalling Stage E design - Omitted from the Scope".
function subjectOf(text) {
  const t = text.replace(/\s+/g, ' ');
  const m = t.match(/\b(?:instruction|notification|compensation event)\s*(?:no\.?\s*)?(?:PMI|SMI|CEN?|EWN)?\s*[-–#:]?\s*\d+\s*[-–:]?\s*(.{8,160}?)(?=\s*\(?CE[-\s]?\d|\s+In accordance|\s+Dear|\s+The (?:Project|Service) Manager|\s+I (?:hereby )?instruct|$)/i);
  const s = m && m[1].trim().replace(/[-–:\s]+$/, '');
  return s && /[a-z]/i.test(s) && !/^(dated|date|ref|no\b)/i.test(s) ? s : null;
}

// What an instruction asks for: its subject, then sentences with a construction verb, kept short.
const ACTION = /\b(install|construct|build|remove|relocat|divert|excavat|lay|supply|provide|replace|amend|omit|add|extend|realign|re-?align|demolish|break out|reinstate|resurface|erect|dismantle|carry out|undertake|survey|investigate|protect|lower|raise|move|change|alter|increase|decrease|delete)\w*/i;
const ADMIN = /\b(clause|contract|accordance|reply|quotation|programme|submit|project manager|contractor shall|extract|administrative)\b/i;
const PHYSICAL = /\b(drain|kerb|pipe|chamber|wall|road|footway|duct|cable|column|fence|surfac|excavat|concrete|foundation|design|signal|track|bridge|barrier|light)\w*/i;
function workItems(docs) {
  const out = [], seen = new Set();
  const add = (text, from, subject) => {
    const key = words(text).filter(w => !STOP.has(w) && w.length >= 3).slice(0, 6).join(' ');
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ text: text.length > 160 ? `${text.slice(0, 157)}…` : text, from, subject: !!subject });
  };
  for (const d of docs) {
    const text = d.pages.join('\n').replace(/[ \t]+/g, ' ');
    const subj = subjectOf(text);
    if (subj) add(subj, d.name, true);
    for (const raw of text.split(/(?<=[.;!?])\s+|\n+|\s+(?=\(?[a-h1-9]\)\s)|\s+[•▪]\s+/)) {
      const s = raw.trim().replace(/^[([]?[a-h1-9][)\].]\s*/, '');
      if (s.length < 30 || s.length > 300 || !ACTION.test(s)) continue;
      if (/\b(ltd|limited|t\/a|plc|llp)\b/i.test(s) || /^(dear|yours|regards)\b/i.test(s)) continue;
      if (ADMIN.test(s) && !PHYSICAL.test(s)) continue;
      add(s, d.name, false);
      if (out.length >= 10) return out;
    }
  }
  return out;
}

/**
 * The CE documents against the quotation programme.
 * docs: [{ name, pages, kind }], ceActs: the event activities found in the programme, work: all activities.
 */
function analyseCeDocs(docs, { ceActs = [], work = [], submittedDate = null } = {}) {
  if (!docs?.length) return null;
  const list = docs.map(d => ({ name: d.name, kind: d.kind || classifyCeDoc(d.name, d.pages), pages: d.pages.length, date: docDate(d.pages), ref: refOf(d.name, d.pages) }));
  const first = k => list.filter(x => x.kind === k && x.date).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  const instr = first('Instruction'), notif = first('Notification');
  // The instruction (or, failing that, the notification) describes the work.
  const pick = k => docs.filter((d, i) => list[i].kind === k);
  const source = pick('Instruction').length ? pick('Instruction') : pick('Notification').length ? pick('Notification') : pick('Other');
  const items = workItems(source);
  // Is each item shown? Look for its distinctive words in the event activities, then anywhere in the programme.
  const tok = s => [...new Set(words(s).filter(w => !STOP.has(w) && (w.length >= 3 || /^\d+$/.test(w))))];
  const match = (item, acts) => {
    const t = tok(item.text);
    return acts.filter(a => {
      const at = new Set(tok(a.name));
      const hit = t.filter(w => at.has(w) && !/^\d+$/.test(w));
      return hit.length >= Math.min(2, t.length) || (hit.length === 1 && hit[0].length >= 6);
    });
  };
  const checked = items.map(it => {
    const inCe = match(it, ceActs);
    const elsewhere = inCe.length ? [] : match(it, work).slice(0, 3);
    return { ...it, shown: inCe.length ? 'event' : elsewhere.length ? 'elsewhere' : 'no', activities: (inCe.length ? inCe : elsewhere).slice(0, 3).map(a => ({ code: a.code, name: a.name })) };
  });
  const days = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
  const ceRefDoc = list.find(x => x.ref && /^CE/.test(x.ref) && (x.kind === 'Instruction' || x.kind === 'Notification'));
  return {
    list,
    instruction: instr ? { name: instr.name, date: instr.date, ref: instr.ref } : null,
    notification: notif ? { name: notif.name, date: notif.date, ref: notif.ref } : null,
    suggestedDividingDate: instr?.date || notif?.date || null,
    suggestedRef: ceRefDoc?.ref || instr?.ref || notif?.ref || null,
    items: checked,
    quotationDays: instr && submittedDate ? days(instr.date, submittedDate) : null
  };
}

module.exports = { analyseCeDocs, classifyCeDoc, docDate, KINDS };
