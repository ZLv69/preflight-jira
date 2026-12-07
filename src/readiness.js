// Release-readiness rules. Pure functions: no Jira calls here, so they can be
// unit-tested with plain objects (see test/readiness.test.js).

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULTS = {
  staleDays: 7, // an in-progress item untouched for this long counts as stale
  listLimit: 8, // at most this many example items per finding
  blockerPriorities: ['highest', 'blocker', 'critical'],
  riskOpenShare: 0.2, // more than this share of items still open, close to the date, is a risk
  riskDaysLeft: 3,
};

/** Reduces a Jira REST issue to the few fields the rules use. */
export function normalizeIssue(raw) {
  const f = raw.fields || {};
  const links = (f.issuelinks || [])
    .filter((l) => l.inwardIssue && /blocked by/i.test(l.type?.inward || ''))
    .map((l) => ({
      key: l.inwardIssue.key,
      summary: l.inwardIssue.fields?.summary || '',
      done: l.inwardIssue.fields?.status?.statusCategory?.key === 'done',
    }));
  return {
    key: raw.key,
    summary: f.summary || '',
    type: f.issuetype?.name || 'Work item',
    isSubtask: Boolean(f.issuetype?.subtask),
    status: f.status?.name || '',
    category: f.status?.statusCategory?.key || 'new', // new | indeterminate | done
    priority: f.priority?.name || '',
    assignee: f.assignee?.displayName || null,
    updated: f.updated || null,
    hasDescription: hasContent(f.description),
    blockedBy: links,
  };
}

/** True when an Atlassian Document Format value (or a string) holds any text. */
export function hasContent(doc) {
  if (!doc) return false;
  if (typeof doc === 'string') return doc.trim().length > 0;
  if (doc.type === 'text') return typeof doc.text === 'string' && doc.text.trim().length > 0;
  if (Array.isArray(doc.content)) return doc.content.some(hasContent);
  // A leaf that is not text: media, mentions, emoji and the like count as content.
  return Boolean(doc.type) && !['doc', 'paragraph', 'hardBreak'].includes(doc.type);
}

/** Whole calendar days from `now` (UTC) to a YYYY-MM-DD date; negative when the date has passed. */
export function daysUntil(date, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - today) / DAY_MS);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const brief = (i, extra = {}) => ({
  key: i.key,
  summary: i.summary,
  status: i.status,
  category: i.category,
  assignee: i.assignee,
  ...extra,
});

function finding(id, severity, title, items, limit, detail) {
  return {
    id,
    severity, // blocker | risk | note
    title,
    count: items.length,
    items: items.slice(0, limit),
    ...(items.length > limit ? { more: items.length - limit } : {}),
    ...(detail ? { detail } : {}),
  };
}

/**
 * Judges one release.
 * @param {object} version Jira version: { name, released, releaseDate, ... }
 * @param {object[]} issues normalized issues (see normalizeIssue)
 * @param {object} [opts] overrides for DEFAULTS, plus `now` (Date) for tests
 */
export function assessRelease(version, issues, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = opts.now ? new Date(opts.now) : new Date();
  const open = issues.filter((i) => i.category !== 'done');
  const done = issues.length - open.length;
  const findings = [];

  const blockers = open.filter((i) => cfg.blockerPriorities.includes(i.priority.toLowerCase()));
  if (blockers.length) {
    findings.push(
      finding('open-blockers', 'blocker', 'Open work items with blocker-level priority',
        blockers.map((i) => brief(i, { priority: i.priority, assignee: i.assignee })), cfg.listLimit),
    );
  }

  const blocked = open
    .map((i) => ({ i, by: i.blockedBy.filter((b) => !b.done) }))
    .filter((x) => x.by.length);
  if (blocked.length) {
    findings.push(
      finding('blocked-items', 'risk', 'Open work items blocked by unfinished work',
        blocked.map(({ i, by }) => brief(i, { blockedBy: by.map((b) => b.key) })), cfg.listLimit),
    );
  }

  const stale = open.filter(
    (i) => i.category === 'indeterminate' && i.updated && now - new Date(i.updated) > cfg.staleDays * DAY_MS,
  );
  if (stale.length) {
    findings.push(
      finding('stale-in-progress', 'risk', `In progress but not updated for more than ${cfg.staleDays} days`,
        stale.map((i) => brief(i, {
          daysSinceUpdate: Math.floor((now - new Date(i.updated)) / DAY_MS),
          assignee: i.assignee,
        })), cfg.listLimit),
    );
  }

  const unassigned = open.filter((i) => !i.assignee);
  if (unassigned.length) {
    findings.push(finding('unassigned', 'risk', 'Open work items with no assignee', unassigned.map((i) => brief(i)), cfg.listLimit));
  }

  const undescribed = open.filter((i) => !i.hasDescription && !i.isSubtask);
  if (undescribed.length) {
    findings.push(finding('no-description', 'note', 'Open work items with an empty description', undescribed.map((i) => brief(i)), cfg.listLimit));
  }

  // Schedule. Jira release dates are calendar days (YYYY-MM-DD).
  let daysLeft = null;
  if (version.releaseDate) {
    daysLeft = daysUntil(version.releaseDate, now); // 0 = due today
    if (daysLeft < 0 && open.length) {
      findings.push(finding('overdue', 'blocker', 'The release date has passed with work still open', [], cfg.listLimit,
        `${plural(-daysLeft, 'day')} late, ${open.length} of ${plural(issues.length, 'work item')} open`));
    } else if (daysLeft <= cfg.riskDaysLeft && issues.length && open.length / issues.length > cfg.riskOpenShare) {
      findings.push(finding('tight-schedule', 'risk', 'Too much work is open this close to the release date', [], cfg.listLimit,
        `${plural(daysLeft, 'day')} left, ${open.length} of ${plural(issues.length, 'work item')} open`));
    }
  }

  const remaining = open.filter((i) => !blockers.includes(i));
  if (remaining.length) {
    findings.push(
      finding('unfinished-work', 'risk', 'Unfinished work items',
        remaining.map((i) => brief(i, { assignee: i.assignee })), cfg.listLimit),
    );
  }

  let verdict = 'GO';
  if (!issues.length) verdict = 'AT RISK'; // an empty release cannot be judged ready
  else if (findings.some((x) => x.severity === 'blocker')) verdict = 'NO-GO';
  else if (findings.some((x) => x.severity === 'risk')) verdict = 'AT RISK';

  return {
    version: {
      name: version.name,
      released: Boolean(version.released),
      releaseDate: version.releaseDate || null,
      daysLeft,
    },
    verdict,
    progress: {
      total: issues.length,
      done,
      inProgress: open.filter((i) => i.category === 'indeterminate').length,
      toDo: open.filter((i) => i.category === 'new').length,
      percentDone: issues.length ? Math.round((done / issues.length) * 100) : 0,
    },
    findings,
    ...(issues.length ? {} : { note: 'This version has no work items.' }),
  };
}

/** Groups completed items by type, as raw material for release notes. */
export function releaseNotesData(version, issues, limit = 60) {
  const done = issues.filter((i) => i.category === 'done' && !i.isSubtask);
  const groups = {};
  for (const i of done.slice(0, limit)) {
    (groups[i.type] ||= []).push({ key: i.key, summary: i.summary });
  }
  return {
    version: { name: version.name, releaseDate: version.releaseDate || null, description: version.description || null },
    completed: done.length,
    ...(done.length > limit ? { omitted: done.length - limit } : {}),
    notStarted: issues.filter((i) => i.category !== 'done').length,
    byType: groups,
  };
}

/**
 * The release a team most likely means: the unreleased version due soonest.
 * Versions more than `graceDays` overdue are treated as abandoned and only
 * chosen when nothing else is left.
 */
export function pickDefaultVersion(versions, { now = new Date(), graceDays = 14 } = {}) {
  const open = versions.filter((v) => !v.released && !v.archived);
  const dated = open.filter((v) => v.releaseDate).sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  return (
    dated.find((v) => daysUntil(v.releaseDate, new Date(now)) >= -graceDays) ||
    open.find((v) => !v.releaseDate) ||
    dated[dated.length - 1] ||
    null
  );
}


/** Two plain sentences for a verdict banner: what decided it, and the schedule. */
export function summarize(result) {
  const phrase = {
    'open-blockers': (f) => `${plural(f.count, 'open work item')} with blocker-level priority`,
    overdue: () => 'the release date has passed',
    'blocked-items': (f) => `${plural(f.count, 'work item')} blocked by unfinished work`,
    'stale-in-progress': (f) => `${plural(f.count, 'stalled work item')}`,
    unassigned: (f) => `${plural(f.count, 'unassigned work item')}`,
    'tight-schedule': () => 'too much open work for the time left',
    'unfinished-work': (f) => `${plural(f.count, 'unfinished work item')}`,
  };
  const list = (severity) =>
    result.findings.filter((f) => f.severity === severity && phrase[f.id]).map((f) => phrase[f.id](f)).join('; ');
  const { total } = result.progress;
  let headline;
  if (!total) headline = 'This release has no work items yet, so it cannot be judged ready.';
  else if (result.verdict === 'GO') {
    headline = total === 1
      ? 'The only work item is done and nothing blocks the release.'
      : `All ${total} work items are done and nothing blocks the release.`;
  } else if (result.verdict === 'NO-GO') headline = `Fix before shipping: ${list('blocker')}.`;
  else headline = `Review before shipping: ${list('risk')}.`;

  const v = result.version;
  let schedule;
  if (v.released) schedule = 'This version is already marked as released.';
  else if (v.daysLeft === null || v.daysLeft === undefined) schedule = 'No release date is set.';
  else if (v.daysLeft < 0) schedule = `The release date (${v.releaseDate}) passed ${plural(-v.daysLeft, 'day')} ago.`;
  else if (v.daysLeft === 0) schedule = `The release is due today (${v.releaseDate}).`;
  else if (v.daysLeft === 1) schedule = `The release is due tomorrow (${v.releaseDate}).`;
  else schedule = `The release is due in ${v.daysLeft} days (${v.releaseDate}).`;
  return { headline, schedule };
}
