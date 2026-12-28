// Run with: node src/app/lib/needs.check.mjs
import assert from 'node:assert/strict';
import { rankNeeds } from './needs.ts';

const none = { plans: [], renewals: [], expiring: [], inactive: [] };
assert.deepEqual(rankNeeds(none), []);

const ranked = rankNeeds({
  plans: [{ patient_id: 1, patient_name: 'A' }, { patient_id: 2, patient_name: 'B' }],
  renewals: [{ patient_id: 2, patient_name: 'B' }, { patient_id: 3, patient_name: 'C' }],
  expiring: [{ patient_id: 4, name: 'D', daysLeft: 6 }, { patient_id: 5, name: 'E', daysLeft: 1 }],
  inactive: [{ patient_id: 6, name: 'F' }, { patient_id: 2, name: 'B' }],
});
assert.deepEqual(ranked.map(n => n.id), [2, 1, 3, 5, 4, 6]);   // each patient once, most urgent first
assert.deepEqual(ranked[0], { id: 2, name: 'B', plan: true, renewal: true, daysLeft: null, silent: true });
console.log('needs: ok');
