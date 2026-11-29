'use strict';
// A blank project, shared by the desktop server and the web version.
const { uid } = require('./util');

function newProject(name) {
  return {
    id: uid(), name: name || 'New project', ref: '', client: '', contractor: '', acceptorName: '',
    contract: 'ECC4', mainOption: 'A',
    secondary: { x5: false },
    dates: { startingDate: null, accessDates: [], completionDate: null, currentCompletionDate: null, keyDates: [], sections: [] },
    scope: {},
    accepted: null, createdAt: new Date().toISOString()
  };
}

module.exports = { newProject };
