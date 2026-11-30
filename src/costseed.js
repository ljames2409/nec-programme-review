'use strict';
// A project's cost report starts from the project details already entered for programme reviews.
const EDITION = { ECC4: 'NEC4 ECC', ECC3: 'NEC3 ECC', ECS4: 'NEC4 ECS', TSC4: 'NEC4 TSC', PSC4: 'NEC4 PSC' };
function costSeed(p) {
  const d = p.dates || {};
  return {
    name: p.name, ref: p.ref || '', client: p.client || '', contractor: p.contractor || '', pm: p.acceptorName || '',
    edition: EDITION[p.contract] || 'NEC4 ECC', option: p.mainOption || 'B', x5: !!p.secondary?.x5,
    startDate: d.startingDate || null, completionDate: d.currentCompletionDate || d.completionDate || null
  };
}
module.exports = { costSeed };
