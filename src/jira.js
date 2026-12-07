// Jira Cloud REST calls. Every request runs as the user who is chatting, so
// the agent can only see what that user is allowed to see.
import api, { route } from '@forge/api';

const ISSUE_FIELDS = ['summary', 'status', 'issuetype', 'priority', 'assignee', 'updated', 'description', 'issuelinks'];
const MAX_ISSUES = 500; // safety cap for one release

export async function jira(path, options) {
  const res = await api.asUser().requestJira(path, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...options,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Jira answered ${res.status}`);
    err.status = res.status;
    err.body = text.slice(0, 300);
    throw err;
  }
  return text ? JSON.parse(text) : null; // some writes answer 204 with no body
}

/** All versions of a project, oldest first as Jira returns them. */
export function getVersions(projectKey) {
  return jira(route`/rest/api/3/project/${projectKey}/versions`);
}

/** Every issue whose fix version is `versionId`, up to MAX_ISSUES. */
export async function getVersionIssues(projectKey, versionId) {
  const jql = `project = "${projectKey.replace(/["\\]/g, '')}" AND fixVersion = ${Number(versionId)} ORDER BY priority DESC, updated ASC`;
  const issues = [];
  let nextPageToken;
  do {
    const page = await jira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify({ jql, fields: ISSUE_FIELDS, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    issues.push(...(page.issues || []));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && issues.length < MAX_ISSUES);
  return { issues: issues.slice(0, MAX_ISSUES), truncated: Boolean(nextPageToken) };
}
