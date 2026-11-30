'use strict';
// What each NEC contract requires of a programme. Clause content is paraphrased (not quoted) with clause numbers;
// the review always tells the reader to check against the actual contract and Contract Data.

const BASE_ITEMS = [
  { id: '31.2-dates', group: 'Contract dates', text: 'Shows the {starting}, access dates, Key Dates and Completion Date' },
  { id: '31.2-planned', group: 'Contract dates', text: 'Shows planned Completion' },
  { id: '31.2-order', group: 'Operations', text: 'Shows the order and timing of the operations the {submitter} plans to do' },
  { id: '31.2-others', group: 'Client and Others', text: 'Shows the order and timing of the work of the {client} and Others, as last agreed with them (or as stated in the {scope} if not agreed)' },
  { id: '31.2-conditions', group: 'Contract dates', text: 'Shows the dates when the {submitter} plans to meet each Condition for the Key Dates and to complete other work needed to allow the {client} and Others to do their work' },
  { id: '31.2-float', group: 'Float and risk', text: 'Shows provisions for float' },
  { id: '31.2-tra', group: 'Float and risk', text: 'Shows time risk allowances' },
  { id: '31.2-hs', group: 'Health and safety', text: 'Shows provisions for health and safety requirements' },
  { id: '31.2-procedures', group: 'Procedures', text: 'Shows provisions for the procedures set out in the contract (for example submissions, acceptance periods and notifications)' },
  { id: '31.2-needs', group: 'Client and Others', text: 'Shows the dates when, to meet the {accepted}, the {submitter} will need access to parts of the Site, acceptances, {things} and other things to be provided by the {client}, and information from Others' },
  { id: '31.2-method', group: 'Method and resources', text: 'For each operation, includes a statement of how the {submitter} plans to do the work, identifying the principal {equipment} and other resources' },
  { id: '31.2-scope', group: 'Scope', text: 'Includes any other information the {scope} requires the programme to show' }
];

const REVISED_ITEMS = [
  { id: '32.1-progress', group: 'Revised programme', text: 'Shows the actual progress achieved on each operation and its effect on the timing of the remaining work' },
  { id: '32.1-ces', group: 'Revised programme', text: 'Shows the effects of implemented compensation events' },
  { id: '32.1-delays', group: 'Revised programme', text: 'Shows how the {submitter} plans to deal with any delays and to correct notified Defects' },
  { id: '32.1-changes', group: 'Revised programme', text: 'Shows any other changes the {submitter} proposes to make to the {accepted}' }
];

const REASONS = [
  { id: 'not_practicable', text: "The {submitter}'s plans which it shows are not practicable" },
  { id: 'missing_required_information', text: 'It does not show the information which the contract requires' },
  { id: 'not_realistic', text: "It does not represent the {submitter}'s plans realistically" },
  { id: 'not_compliant_with_scope', text: 'It does not comply with the {scope}' }
];

// Programme submitted with a compensation event quotation (clause 62.2), and how its time effect is assessed.
const CE_ITEMS = [
  { id: '62.2-based', group: 'Quotation programme', text: 'Is based on the {accepted} current at the dividing date' },
  { id: '62.2-alterations', group: 'Quotation programme', text: 'Shows the alterations to the {accepted} caused by the compensation event (clause {quote})' },
  { id: '62.2-linked', group: 'Quotation programme', text: 'Shows the compensation event work as activities linked into the programme logic' },
  { id: '62.2-only', group: 'Quotation programme', text: 'Contains no changes that are not caused by the compensation event' },
  { id: '62.2-docs', group: 'Quotation programme', text: 'Shows the work described in the instruction or notification' },
  { id: 'ce-completion', group: 'Time assessment', text: 'Shows the effect on planned Completion, which is how delay to the Completion Date is assessed (clause {delay})' },
  { id: 'ce-keydates', group: 'Time assessment', text: 'Shows the effect on the planned dates for meeting Key Dates (clause {delay})' },
  { id: 'ce-risk', group: 'Time assessment', text: 'Includes time risk allowances for matters with a significant chance of occurring (clause {risk})' }
];
const CE_REASONS = [
  { id: 'ce_not_based_on_accepted', text: 'It is not based on the {accepted} current at the dividing date' },
  { id: 'ce_not_shown', text: 'It does not show the alterations caused by the compensation event' },
  { id: 'ce_unrelated_changes', text: 'It includes changes that are not caused by the compensation event' },
  { id: 'ce_impact_not_demonstrated', text: 'It does not demonstrate the time effect in the quotation' }
];
const CE_NEC4 = { quote: '62.2', reply: '62.3', revise: '62.4', delay: '63.5', risk: '63.8', assess: '64.1', noAccepted: '64.2' };

const CONTRACTS = {
  ECC4: {
    label: 'NEC4 Engineering and Construction Contract', short: 'NEC4 ECC',
    terms: { acceptor: 'Project Manager', submitter: 'Contractor', client: 'Client', scope: 'Scope', doc: 'programme', accepted: 'Accepted Programme', starting: 'starting date', things: 'Plant and Materials', equipment: 'Plant' },
    clauses: { first: '31.1', contents: '31.2', reply: '31.3', revised: '32.1', interval: '32.2', retention: '50.5', deemed: '31.3' },
    ce: CE_NEC4,
    options: ['A', 'B', 'C', 'D', 'E', 'F'],
    deemedAcceptance: true,
    notes: [
      'Under clause 31.3 the Project Manager replies within two weeks, either accepting the programme or giving reasons for not accepting it.',
      'Under NEC4 the Contractor may notify a failure to reply; if the Project Manager still does not reply within one week of that notification, the programme is treated as accepted.',
      'Under clause 50.5, if no programme is identified in the Contract Data, one quarter of the Price for Work Done to Date is retained until the Contractor submits a first programme showing the information the contract requires.'
    ]
  },
  ECC3: {
    label: 'NEC3 Engineering and Construction Contract', short: 'NEC3 ECC',
    terms: { acceptor: 'Project Manager', submitter: 'Contractor', client: 'Employer', scope: 'Works Information', doc: 'programme', accepted: 'Accepted Programme', starting: 'starting date', things: 'Plant and Materials', equipment: 'Equipment' },
    clauses: { first: '31.1', contents: '31.2', reply: '31.3', revised: '32.1', interval: '32.2', retention: '50.3' },
    ce: { quote: '62.2', reply: '62.3', revise: '62.4', delay: '63.3', risk: '63.6', assess: '64.1', noAccepted: '64.2' },
    options: ['A', 'B', 'C', 'D', 'E', 'F'],
    deemedAcceptance: false,
    notes: [
      'Under clause 31.3 the Project Manager replies within two weeks, either accepting the programme or giving reasons for not accepting it. NEC3 has no deemed acceptance; failure to reply is a compensation event (clause 60.1(6)).',
      'Under clause 50.3, if no programme is identified in the Contract Data, one quarter of the price for work done to date is retained until the Contractor submits a first programme showing the information the contract requires.'
    ]
  },
  ECS4: {
    label: 'NEC4 Engineering and Construction Subcontract', short: 'NEC4 ECS',
    terms: { acceptor: 'Contractor', submitter: 'Subcontractor', client: 'Contractor', scope: 'Scope', doc: 'programme', accepted: 'Accepted Programme', starting: 'starting date', things: 'Plant and Materials', equipment: 'Plant' },
    clauses: { first: '31.1', contents: '31.2', reply: '31.3', revised: '32.1', interval: '32.2', retention: '50.5' },
    ce: CE_NEC4,
    options: ['A', 'B', 'C', 'D', 'E'],
    deemedAcceptance: true,
    notes: ['Under clause 31.3 the Contractor replies within the period for reply, either accepting the programme or giving reasons for not accepting it.']
  },
  TSC4: {
    label: 'NEC4 Term Service Contract', short: 'NEC4 TSC',
    terms: { acceptor: 'Service Manager', submitter: 'Contractor', client: 'Client', scope: 'Scope', doc: 'plan', accepted: 'Accepted Plan', starting: 'starting date', things: 'Plant and Materials', equipment: 'Plant' },
    clauses: { first: '31.1', contents: '31.2', reply: '31.3', revised: '32.1', interval: '32.2' },
    ce: CE_NEC4,
    options: ['A', 'C', 'E'],
    deemedAcceptance: true,
    notes: ['Under the TSC the Contractor submits a plan rather than a programme. Check the clause references below against the contract in use; the plan may have no Completion Date or critical path in the ECC sense.']
  },
  PSC4: {
    label: 'NEC4 Professional Service Contract', short: 'NEC4 PSC',
    terms: { acceptor: 'Client', submitter: 'Consultant', client: 'Client', scope: 'Scope', doc: 'programme', accepted: 'Accepted Programme', starting: 'starting date', things: 'information', equipment: 'people' },
    clauses: { first: '31.1', contents: '31.2', reply: '31.3', revised: '32.1', interval: '32.2' },
    ce: CE_NEC4,
    options: ['A', 'C', 'E', 'G'],
    deemedAcceptance: true,
    notes: ['Professional service programmes are judged on the order and timing of the services, information needed from the Client and Others, and the people resourcing each stage.']
  }
};

function fill(text, terms) {
  return text.replace(/\{(\w+)\}/g, (_, k) => terms[k] ?? k);
}

// The contract framework for a project, with any role names the user has overridden.
function framework(project) {
  const c = CONTRACTS[project.contract] || CONTRACTS.ECC4;
  const terms = { ...c.terms, ...(project.acceptorRole ? { acceptor: project.acceptorRole } : {}) };
  const map = items => items.map(i => ({ ...i, text: fill(i.text, { ...terms, ...c.ce }) }));
  return {
    key: project.contract, label: c.label, short: c.short, terms, clauses: { ...c.clauses, ce: c.ce }, options: c.options,
    deemedAcceptance: c.deemedAcceptance, notes: c.notes,
    items: map(BASE_ITEMS), revisedItems: map(REVISED_ITEMS), reasons: map(REASONS),
    ceItems: map(CE_ITEMS), ceReasons: map(CE_REASONS)
  };
}

module.exports = { CONTRACTS, framework };
