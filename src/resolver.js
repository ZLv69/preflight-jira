// Backend for the Preflight project page. The project always comes from the
// page's own context, never from the browser.
import Resolver from '@forge/resolver';
import { checkProjectKey, explain, listReleases, readiness } from './service.js';
import { createSampleRelease } from './sample.js';

const resolver = new Resolver();
const projectOf = (context) => checkProjectKey(context?.extension?.project?.key);

resolver.define('getReleases', async ({ context }) => {
  const project = projectOf(context);
  if (project.error) return project;
  try {
    return await listReleases(project.key);
  } catch (err) {
    return explain(err, project.key);
  }
});

resolver.define('getReadiness', async ({ payload, context }) => {
  const project = projectOf(context);
  if (project.error) return project;
  if (!payload?.versionId) return { error: 'Choose a release to check.' };
  try {
    return await readiness(project.key, { id: payload.versionId });
  } catch (err) {
    return explain(err, project.key);
  }
});

resolver.define('createSampleRelease', async ({ context }) => {
  const project = projectOf(context);
  if (project.error) return project;
  try {
    return await createSampleRelease({
      projectId: context.extension.project.id,
      projectKey: project.key,
      accountId: context.accountId,
    });
  } catch (err) {
    if (err.status === 403 || err.status === 401) {
      return { error: 'You need permission to manage this project (create versions and work items) to add the sample release.' };
    }
    return explain(err, project.key);
  }
});

export const handler = resolver.getDefinitions();
