// Creates a small sample release so Preflight can be tried on a project that
// has no versions yet. Everything is created as the current user, in the
// current project, and can be deleted like any other version or work item.
import { route } from '@forge/api';
import { getVersions, jira } from './jira.js';
import { normalizeIssue } from './readiness.js';

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// A checkout release with one urgent bug, one blocked story, unassigned and
// undescribed work, and finished work, due in three days: a NO-GO to start from.
export const SAMPLE_ITEMS = [
  { ref: 'bug', type: 'Bug', summary: 'Payment page times out for cards that need 3-D Secure', priority: 'Highest', state: 'indeterminate', description: 'Customers whose bank asks for 3-D Secure see a spinner for 30 seconds, then an error.' },
  { ref: 'cards', type: 'Story', summary: 'Save cards for faster checkout', state: 'done', description: 'Returning customers can pick a saved card.' },
  { ref: 'summary', type: 'Story', summary: 'Show an order summary before payment', state: 'done', description: 'List items, shipping and tax before the customer pays.' },
  { ref: 'analytics', type: 'Task', summary: 'Send checkout events to analytics', state: 'done', description: 'Track start, payment and completion.' },
  { ref: 'tax', type: 'Bug', summary: 'Fix tax rounding on orders with many items', state: 'done', description: 'Tax was rounded per item instead of per order.' },
  { ref: 'discount', type: 'Story', summary: 'Apply discount codes at checkout', state: 'new', description: 'Customers can enter one code per order.', blockedBy: 'api' },
  { ref: 'api', type: 'Task', summary: 'Add a discount-code endpoint to the pricing API', state: 'indeterminate', description: 'Validate a code and return the discount.' },
  { ref: 'receipt', type: 'Story', summary: 'Email a receipt after purchase', state: 'new', unassigned: true, description: 'Send the receipt within a minute of payment.' },
  { ref: 'help', type: 'Task', summary: 'Update the checkout help article', state: 'new' },
];

function isoDay(offsetDays, now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
  return d.toISOString().slice(0, 10);
}

/** A version name not used in the project yet: "Checkout 1.0 (sample)", then "... (sample 2)" and so on. */
export function freeVersionName(existing) {
  const taken = new Set(existing.map((v) => v.name.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? 'Checkout 1.0 (sample)' : `Checkout 1.0 (sample ${n})`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Maps each wanted type name to an issue type of the project, falling back to any standard type. */
export function chooseTypes(issueTypes) {
  const standard = issueTypes.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const byName = (name) => standard.find((t) => t.name.toLowerCase() === name.toLowerCase());
  const fallback = byName('Task') || byName('Story') || standard[0];
  if (!fallback) return null;
  return { Bug: byName('Bug') || fallback, Story: byName('Story') || fallback, Task: byName('Task') || fallback };
}

async function tryJira(path, options) {
  try {
    return { ok: true, data: await jira(path, options) };
  } catch (err) {
    console.warn('Preflight sample: optional step failed', err.status, err.body);
    return { ok: false, err };
  }
}

async function moveTo(key, category) {
  if (category === 'new') return;
  const { transitions = [] } = await jira(route`/rest/api/3/issue/${key}/transitions`);
  const t = transitions.find((x) => x.to?.statusCategory?.key === category);
  if (t) await tryJira(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
}

/** Makes `blockedKey` "is blocked by" `blockerKey`, checking the direction Jira stored. */
async function addBlock(blockedKey, blockerKey) {
  const create = (inward, outward) =>
    tryJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      body: JSON.stringify({ type: { name: 'Blocks' }, inwardIssue: { key: inward }, outwardIssue: { key: outward } }),
    });
  const read = async () => {
    const issue = await jira(route`/rest/api/3/issue/${blockedKey}?fields=issuelinks`);
    return issue.fields.issuelinks || [];
  };
  if (!(await create(blockerKey, blockedKey)).ok) return;
  let links = await read();
  if (normalizeIssue({ key: blockedKey, fields: { issuelinks: links } }).blockedBy.some((b) => b.key === blockerKey)) return;
  // Jira stored it the other way round: replace it with the reverse link.
  const wrong = links.find((l) => l.outwardIssue?.key === blockerKey && /blocks/i.test(l.type?.outward || ''));
  if (wrong) await tryJira(route`/rest/api/3/issueLink/${wrong.id}`, { method: 'DELETE' });
  await create(blockedKey, blockerKey);
}

async function createItem(item, { projectId, typeId, versionId, accountId }) {
  const base = { project: { id: projectId }, issuetype: { id: typeId }, summary: item.summary };
  if (item.description) base.description = adf(item.description);
  const full = { ...base, fixVersions: [{ id: versionId }] };
  if (item.priority) full.priority = { name: item.priority };
  if (!item.unassigned && accountId) full.assignee = { accountId };

  let created = await tryJira(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields: full }) });
  if (!created.ok) {
    // Some create screens hide priority, assignee or fix versions: create plainly, then set them one by one.
    created = { data: await jira(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields: base }) }) };
    const { key } = created.data;
    await jira(route`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields: { fixVersions: [{ id: versionId }] } }) });
    if (item.priority) await tryJira(route`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields: { priority: { name: item.priority } } }) });
    if (!item.unassigned && accountId) await tryJira(route`/rest/api/3/issue/${key}/assignee`, { method: 'PUT', body: JSON.stringify({ accountId }) });
  }
  const key = created.data.key;
  if (item.priority) {
    const check = await jira(route`/rest/api/3/issue/${key}?fields=priority`);
    if (check.fields.priority?.name !== item.priority) {
      const fixed = await tryJira(route`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields: { priority: { name: item.priority } } }) });
      if (!fixed.ok) console.warn('Preflight sample: could not set priority', key, item.priority, 'kept', check.fields.priority?.name);
    }
  }
  // Projects can auto-assign new work (for example to the project lead): clear it where the sample wants no assignee.
  if (item.unassigned) await tryJira(route`/rest/api/3/issue/${key}/assignee`, { method: 'PUT', body: JSON.stringify({ accountId: null }) });
  return key;
}

/**
 * Picks the priorities to use from a project's allowed list (highest first).
 * Projects can default new work to any priority, so every sample item gets one explicitly.
 */
export function choosePriorities(priorities) {
  const names = priorities.map((p) => p.name);
  const find = (name) => names.find((n) => n.toLowerCase() === name);
  return {
    top: find('highest') || names[0] || null,
    normal: find('medium') || names[Math.floor(names.length / 2)] || null,
  };
}

export async function createSampleRelease({ projectId, projectKey, accountId }) {
  const [versions, meta] = await Promise.all([
    getVersions(projectKey),
    jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`),
  ]);
  const types = chooseTypes(meta.issueTypes || meta.values || []);
  if (!types) return { error: 'This project has no work item type that Preflight can create.' };

  // The priorities this project allows, in scheme order (highest first), per work item type.
  const levels = {};
  await Promise.all(
    [...new Set(Object.values(types).map((t) => t.id))].map(async (typeId) => {
      const fields = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${typeId}?maxResults=100`)
        .then((r) => r.fields || r.values || [])
        .catch(() => []);
      const field = fields.find((f) => (f.fieldId || f.key) === 'priority');
      levels[typeId] = choosePriorities(field?.allowedValues || []);
    }),
  );
  console.log('Preflight sample priorities', JSON.stringify(levels));

  const version = await jira(route`/rest/api/3/version`, {
    method: 'POST',
    body: JSON.stringify({
      name: freeVersionName(versions),
      projectId: Number(projectId),
      releaseDate: isoDay(3),
      description: 'Sample release created by Preflight. Delete it when you are done.',
    }),
  });

  const keys = {};
  await Promise.all(
    SAMPLE_ITEMS.map(async (item) => {
      const typeId = types[item.type].id;
      const priority = item.priority ? levels[typeId].top : levels[typeId].normal;
      keys[item.ref] = await createItem({ ...item, priority }, { projectId, typeId, versionId: version.id, accountId });
    }),
  );
  await Promise.all(SAMPLE_ITEMS.map((item) => moveTo(keys[item.ref], item.state)));
  await Promise.all(SAMPLE_ITEMS.filter((i) => i.blockedBy).map((i) => addBlock(keys[i.ref], keys[i.blockedBy])));

  console.log('Preflight sample release created', projectKey, version.name, Object.keys(keys).length, 'items');
  return { version: { id: version.id, name: version.name }, created: Object.values(keys) };
}
