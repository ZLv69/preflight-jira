// Run with: npm test   (node --test, no Jira or network needed)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRelease,
  daysUntil,
  hasContent,
  normalizeIssue,
  pickDefaultVersion,
  releaseNotesData,
  summarize,
} from '../src/readiness.js';

const NOW = '2026-12-10T12:00:00Z';
const doc = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });

function raw(key, o = {}) {
  return {
    key,
    fields: {
      summary: o.summary || `Summary of ${key}`,
      issuetype: { name: o.type || 'Story', subtask: Boolean(o.subtask) },
      status: { name: o.status || 'To Do', statusCategory: { key: o.category || 'new' } },
      priority: { name: o.priority || 'Medium' },
      assignee: o.assignee === null ? null : { displayName: o.assignee || 'Ada' },
      updated: o.updated || '2026-12-09T12:00:00Z',
      description: 'description' in o ? o.description : doc('Do the thing'),
      issuelinks: o.links || [],
    },
  };
}
const issues = (...list) => list.map(normalizeIssue);
const ids = (result) => result.findings.map((f) => f.id);
const version = (o = {}) => ({ name: '2.0', released: false, releaseDate: '2026-12-20', ...o });

test('hasContent tells empty documents from real ones', () => {
  assert.equal(hasContent(null), false);
  assert.equal(hasContent(doc('')), false);
  assert.equal(hasContent(doc('   ')), false);
  assert.equal(hasContent(doc('Acceptance criteria')), true);
  assert.equal(hasContent({ type: 'doc', content: [{ type: 'mediaSingle', content: [{ type: 'media' }] }] }), true);
});

test('all work done gives GO with no findings', () => {
  const r = assessRelease(version(), issues(raw('A-1', { category: 'done' }), raw('A-2', { category: 'done' })), { now: NOW });
  assert.equal(r.verdict, 'GO');
  assert.deepEqual(r.findings, []);
  assert.equal(r.progress.percentDone, 100);
  assert.equal(r.version.daysLeft, 10);
});

test('an open blocker-priority item gives NO-GO', () => {
  const r = assessRelease(
    version(),
    issues(raw('A-1', { category: 'done' }), raw('A-2', { priority: 'Highest', type: 'Bug', category: 'indeterminate' })),
    { now: NOW },
  );
  assert.equal(r.verdict, 'NO-GO');
  assert.deepEqual(ids(r), ['open-blockers']);
  assert.equal(r.findings[0].items[0].key, 'A-2');
});

test('a finished blocker-priority item does not block', () => {
  const r = assessRelease(version(), issues(raw('A-1', { priority: 'Highest', category: 'done' })), { now: NOW });
  assert.equal(r.verdict, 'GO');
});

test('unfinished ordinary work gives AT RISK', () => {
  const r = assessRelease(version(), issues(raw('A-1', { category: 'done' }), raw('A-2')), { now: NOW });
  assert.equal(r.verdict, 'AT RISK');
  assert.deepEqual(ids(r), ['unfinished-work']);
});

test('a passed release date with open work gives NO-GO', () => {
  const r = assessRelease(version({ releaseDate: '2026-12-01' }), issues(raw('A-1')), { now: NOW });
  assert.equal(r.verdict, 'NO-GO');
  assert.ok(ids(r).includes('overdue'));
  assert.equal(r.version.daysLeft, -9);
});

test('a passed release date with everything done is still GO', () => {
  const r = assessRelease(version({ releaseDate: '2026-12-01' }), issues(raw('A-1', { category: 'done' })), { now: NOW });
  assert.equal(r.verdict, 'GO');
});

test('much open work close to the date is flagged', () => {
  const r = assessRelease(
    version({ releaseDate: '2026-12-12' }),
    issues(raw('A-1'), raw('A-2'), raw('A-3', { category: 'done' })),
    { now: NOW },
  );
  assert.ok(ids(r).includes('tight-schedule'));
});

test('stale, unassigned, undescribed and blocked items are each reported', () => {
  const blocker = { type: { inward: 'is blocked by' }, inwardIssue: { key: 'B-9', fields: { summary: 'API', status: { statusCategory: { key: 'new' } } } } };
  const solved = { type: { inward: 'is blocked by' }, inwardIssue: { key: 'B-1', fields: { status: { statusCategory: { key: 'done' } } } } };
  const r = assessRelease(
    version(),
    issues(
      raw('A-1', { category: 'indeterminate', updated: '2026-11-20T00:00:00Z' }),
      raw('A-2', { assignee: null }),
      raw('A-3', { description: doc('') }),
      raw('A-4', { links: [blocker, solved] }),
      raw('A-5', { description: null, subtask: true }),
    ),
    { now: NOW },
  );
  const by = Object.fromEntries(r.findings.map((f) => [f.id, f]));
  assert.deepEqual(by['stale-in-progress'].items.map((i) => i.key), ['A-1']);
  assert.equal(by['stale-in-progress'].items[0].daysSinceUpdate, 20);
  assert.deepEqual(by.unassigned.items.map((i) => i.key), ['A-2']);
  assert.deepEqual(by['no-description'].items.map((i) => i.key), ['A-3']); // the sub-task is not reported
  assert.deepEqual(by['blocked-items'].items[0].blockedBy, ['B-9']); // the finished blocker is ignored
  assert.equal(r.verdict, 'AT RISK');
});

test('long lists are cut and say how many were left out', () => {
  const many = Array.from({ length: 12 }, (_, n) => raw(`A-${n + 1}`));
  const r = assessRelease(version(), issues(...many), { now: NOW });
  const f = r.findings.find((x) => x.id === 'unfinished-work');
  assert.equal(f.count, 12);
  assert.equal(f.items.length, 8);
  assert.equal(f.more, 4);
});

test('an empty release cannot be GO', () => {
  const r = assessRelease(version(), [], { now: NOW });
  assert.equal(r.verdict, 'AT RISK');
  assert.match(r.note, /no work items/);
});

test('release notes data groups finished items by type and skips sub-tasks', () => {
  const r = releaseNotesData(
    version({ description: 'Winter release' }),
    issues(
      raw('A-1', { category: 'done', type: 'Bug' }),
      raw('A-2', { category: 'done', type: 'Story' }),
      raw('A-3', { category: 'done', subtask: true }),
      raw('A-4'),
    ),
  );
  assert.equal(r.completed, 2);
  assert.equal(r.notStarted, 1);
  assert.deepEqual(Object.keys(r.byType).sort(), ['Bug', 'Story']);
  assert.equal(r.version.description, 'Winter release');
});

test('daysUntil counts calendar days in UTC', () => {
  assert.equal(daysUntil('2026-12-10', new Date('2026-12-10T23:59:00Z')), 0);
  assert.equal(daysUntil('2026-12-11', new Date(NOW)), 1);
  assert.equal(daysUntil('2026-12-01', new Date(NOW)), -9);
});

test('the default release is the soonest one that is not long overdue', () => {
  const old = { id: 1, name: 'old', released: false, releaseDate: '2026-10-01' }; // 70 days late: abandoned
  const shipped = { id: 2, name: '1.9', released: true, releaseDate: '2026-12-01' };
  const next = { id: 3, name: '2.1', released: false, releaseDate: '2027-01-15' };
  const slipping = { id: 4, name: '2.0', released: false, releaseDate: '2026-12-08' }; // 2 days late: still current
  const undated = { id: 5, name: 'someday', released: false };
  assert.equal(pickDefaultVersion([old, shipped, next, slipping, undated], { now: NOW }).name, '2.0');
  assert.equal(pickDefaultVersion([old, shipped, next, undated], { now: NOW }).name, '2.1');
  assert.equal(pickDefaultVersion([old, undated], { now: NOW }).name, 'someday');
  assert.equal(pickDefaultVersion([old], { now: NOW }).name, 'old');
  assert.equal(pickDefaultVersion([shipped], { now: NOW }), null);
});

test('summaries count the deciding problems and describe the schedule', () => {
  const nogo = assessRelease(version({ releaseDate: '2026-12-01' }), issues(raw('A-1', { priority: 'Highest' })), { now: NOW });
  assert.equal(summarize(nogo).headline, 'Fix before shipping: 1 open work item with blocker-level priority; the release date has passed.');
  assert.equal(summarize(nogo).schedule, 'The release date (2026-12-01) passed 9 days ago.');

  const risky = assessRelease(version(), issues(raw('A-1'), raw('A-2', { assignee: null })), { now: NOW });
  assert.equal(summarize(risky).headline, 'Review before shipping: 1 unassigned work item; 2 unfinished work items.');
  assert.equal(summarize(risky).schedule, 'The release is due in 10 days (2026-12-20).');

  const go = assessRelease(version({ releaseDate: '2026-12-11' }), issues(raw('A-1', { category: 'done' })), { now: NOW });
  assert.equal(summarize(go).headline, 'The only work item is done and nothing blocks the release.');
  assert.equal(summarize(go).schedule, 'The release is due tomorrow (2026-12-11).');

  const empty = assessRelease(version({ releaseDate: undefined }), [], { now: NOW });
  assert.match(summarize(empty).headline, /no work items/);
  assert.equal(summarize(empty).schedule, 'No release date is set.');
});

test('listed items carry their status category and assignee', () => {
  const r = assessRelease(version(), issues(raw('A-1', { category: 'indeterminate', assignee: 'Lin' })), { now: NOW });
  const item = r.findings.find((f) => f.id === 'unfinished-work').items[0];
  assert.equal(item.category, 'indeterminate');
  assert.equal(item.assignee, 'Lin');
});
