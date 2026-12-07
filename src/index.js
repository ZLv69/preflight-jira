// Rovo action handlers. The same actions back the Preflight agent, the
// release-readiness skill and the MCP tools. Each receives the action inputs
// plus a `context` object, and returns plain data for the agent to explain.
import { checkProjectKey, explain, listReleases as list, readiness, releaseNotes } from './service.js';

// In Jira the agent knows the project the user is looking at; MCP clients must name it.
const projectOf = (payload) => checkProjectKey(payload.projectKey || payload.context?.jira?.projectKey);

async function run(name, payload, work) {
  const project = projectOf(payload);
  let result;
  if (project.error) result = project;
  else {
    try {
      result = await work(project.key);
    } catch (err) {
      result = explain(err, project.key);
    }
  }
  // One line per call for `forge logs`: project keys and version names only, no user data.
  console.log(`Preflight ${name}`, project.key || '-', payload.versionName || '', '->', result.verdict || result.error || 'ok');
  return result;
}

export const listReleases = (payload) => run('list-releases', payload, (key) => list(key));

export const checkReleaseReadiness = (payload) =>
  run('check-release-readiness', payload, (key) => readiness(key, { name: payload.versionName }));

export const draftReleaseNotes = (payload) =>
  run('draft-release-notes', payload, (key) => releaseNotes(key, { name: payload.versionName }));
