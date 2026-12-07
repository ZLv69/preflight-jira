// Release lookups shared by the Rovo actions, the MCP tools and the project page.
// Jira calls run as the current user, so each caller sees only what that user can see.
import { getVersions, getVersionIssues } from './jira.js';
import { assessRelease, normalizeIssue, pickDefaultVersion, releaseNotesData, summarize } from './readiness.js';

const PROJECT_KEY = /^[A-Za-z][A-Za-z0-9_]{1,19}$/;

/** Validates a project key. Returns { key } or { error }. */
export function checkProjectKey(raw) {
  const key = String(raw || '').trim();
  if (!key) return { error: 'No project given. Ask the user for the Jira project key.' };
  if (!PROJECT_KEY.test(key)) return { error: `"${key}" is not a valid Jira project key.` };
  return { key: key.toUpperCase() };
}

/** Turns a failed Jira call into a message the user can act on. */
export function explain(err, projectKey) {
  if (err.status === 404) return { error: `Project ${projectKey} was not found, or the user cannot see it.` };
  if (err.status === 401 || err.status === 403) return { error: 'The user does not have permission to read this project.' };
  console.error('Preflight: Jira call failed', err.status, err.body || err.message);
  return { error: 'Jira could not be reached. Try again in a moment.' };
}

/** Finds a version by id, or by name (exact first, then a partial match). */
export function findVersion(versions, { id, name } = {}) {
  if (id !== undefined && id !== null && id !== '') return versions.find((v) => String(v.id) === String(id));
  const wanted = String(name || '').trim().toLowerCase();
  if (!wanted) return undefined;
  return (
    versions.find((v) => v.name.toLowerCase() === wanted) ||
    (wanted.length >= 2 ? versions.find((v) => v.name.toLowerCase().includes(wanted)) : undefined)
  );
}

const versionBrief = (v) => ({
  id: v.id,
  name: v.name,
  released: Boolean(v.released),
  archived: Boolean(v.archived),
  startDate: v.startDate || null,
  releaseDate: v.releaseDate || null,
  overdue: Boolean(v.overdue),
  description: v.description || null,
});

export async function listReleases(projectKey) {
  const versions = (await getVersions(projectKey)).filter((v) => !v.archived);
  const suggested = pickDefaultVersion(versions);
  return {
    projectKey,
    unreleased: versions.filter((v) => !v.released).map(versionBrief),
    recentlyReleased: versions.filter((v) => v.released).slice(-3).map(versionBrief),
    suggestedVersion: suggested ? { id: suggested.id, name: suggested.name } : null,
    ...(versions.length ? {} : { note: 'This project has no versions. Releases are created on the project Releases page.' }),
  };
}

async function loadRelease(projectKey, selector) {
  const versions = await getVersions(projectKey);
  const version = findVersion(versions, selector);
  if (!version) {
    const asked = selector.name ? `named "${selector.name}"` : `with id ${selector.id}`;
    return {
      error: `No version ${asked} in project ${projectKey}.`,
      availableVersions: versions.filter((v) => !v.archived).map((v) => v.name),
    };
  }
  const { issues, truncated } = await getVersionIssues(projectKey, version.id);
  return { version, issues: issues.map(normalizeIssue), truncated };
}

export async function readiness(projectKey, selector) {
  const r = await loadRelease(projectKey, selector);
  if (r.error) return r;
  const result = assessRelease(r.version, r.issues);
  return {
    projectKey,
    ...result,
    version: { id: r.version.id, ...result.version },
    summary: summarize(result),
    ...(r.truncated ? { warning: 'Only the first 500 work items were checked.' } : {}),
  };
}

export async function releaseNotes(projectKey, selector) {
  const r = await loadRelease(projectKey, selector);
  if (r.error) return r;
  return { projectKey, ...releaseNotesData(r.version, r.issues) };
}
