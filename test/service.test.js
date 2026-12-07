// Run with: npm test. Imports the service module without calling Jira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkProjectKey, findVersion } from '../src/service.js';

test('project keys are validated and upper-cased', () => {
  assert.deepEqual(checkProjectKey(' abc '), { key: 'ABC' });
  assert.match(checkProjectKey('').error, /No project/);
  assert.match(checkProjectKey('A B').error, /not a valid/);
  assert.match(checkProjectKey('1AB').error, /not a valid/);
});

test('versions are found by id, then exact name, then partial name', () => {
  const versions = [
    { id: '10', name: 'Web 2.0' },
    { id: '11', name: '2.0' },
    { id: '12', name: 'Mobile 3.1' },
  ];
  assert.equal(findVersion(versions, { id: 12 }).name, 'Mobile 3.1');
  assert.equal(findVersion(versions, { name: '2.0' }).id, '11'); // the exact name wins over "Web 2.0"
  assert.equal(findVersion(versions, { name: 'mobile' }).id, '12');
  assert.equal(findVersion(versions, { name: 'x' }), undefined); // one letter is too short to guess from
  assert.equal(findVersion(versions, {}), undefined);
  assert.equal(findVersion(versions, { id: '99' }), undefined);
});

test('sample release names never clash and types fall back sensibly', async () => {
  const { chooseTypes, freeVersionName, SAMPLE_ITEMS } = await import('../src/sample.js');
  assert.equal(freeVersionName([{ name: '2.0' }]), 'Checkout 1.0 (sample)');
  assert.equal(freeVersionName([{ name: 'checkout 1.0 (sample)' }, { name: 'Checkout 1.0 (sample 2)' }]), 'Checkout 1.0 (sample 3)');

  const types = chooseTypes([
    { id: '1', name: 'Epic', hierarchyLevel: 1 },
    { id: '2', name: 'Task', hierarchyLevel: 0 },
    { id: '3', name: 'Subtask', subtask: true, hierarchyLevel: -1 },
  ]);
  assert.deepEqual([types.Bug.id, types.Story.id, types.Task.id], ['2', '2', '2']); // no Bug or Story: use Task
  assert.equal(chooseTypes([{ id: '1', name: 'Epic', hierarchyLevel: 1 }]), null);

  // Every blocker reference points at another sample item.
  const refs = new Set(SAMPLE_ITEMS.map((i) => i.ref));
  for (const i of SAMPLE_ITEMS.filter((x) => x.blockedBy)) assert.ok(refs.has(i.blockedBy));
});

test('sample priorities use Highest and Medium when the site has them', async () => {
  const { choosePriorities } = await import('../src/sample.js');
  const jiraDefault = ['Highest', 'High', 'Medium', 'Low', 'Lowest'].map((name) => ({ name }));
  assert.deepEqual(choosePriorities(jiraDefault), { top: 'Highest', normal: 'Medium' });
  const custom = ['P1', 'P2', 'P3'].map((name) => ({ name }));
  assert.deepEqual(choosePriorities(custom), { top: 'P1', normal: 'P2' });
  assert.deepEqual(choosePriorities([]), { top: null, normal: null });
});
