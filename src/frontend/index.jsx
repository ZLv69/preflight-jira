// Preflight project page: the release-readiness report for one Jira version.
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  SectionMessageAction,
  Select,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const AGENT = { type: 'forge', agentKey: 'preflight-agent', agentName: 'Preflight' };

const VERDICT = {
  GO: { appearance: 'success', title: 'GO: ready to ship' },
  'AT RISK': { appearance: 'warning', title: 'AT RISK: review before you ship' },
  'NO-GO': { appearance: 'error', title: 'NO-GO: not ready to ship' },
};

const SEVERITY = {
  blocker: { appearance: 'removed', label: 'Blocker' },
  risk: { appearance: 'moved', label: 'Risk' },
  note: { appearance: 'default', label: 'Note' },
};

const STATUS_APPEARANCE = { new: 'default', indeterminate: 'inprogress', done: 'success' };

function versionOption(v) {
  const when = v.released ? 'released' : v.releaseDate ? `due ${v.releaseDate}` : 'no release date';
  return { label: `${v.name} (${when})`, value: String(v.id) };
}

const REASON = {
  unassigned: () => 'No assignee',
  'no-description': () => 'Empty description',
  'unfinished-work': (item) => (item.category === 'indeterminate' ? 'Still in progress' : 'Not started'),
};

function whyListed(item, findingId) {
  if (item.blockedBy && item.blockedBy.length) return `Blocked by ${item.blockedBy.join(', ')}`;
  if (item.daysSinceUpdate !== undefined) return `No update for ${item.daysSinceUpdate} days`;
  if (item.priority) return `${item.priority} priority`;
  return REASON[findingId] ? REASON[findingId](item) : '';
}

async function askPreflight(projectKey, versionName) {
  const prompt = `Is release ${versionName} of project ${projectKey} ready to ship? What should we fix first?`;
  try {
    await rovo.open({ ...AGENT, prompt });
  } catch (err) {
    await rovo.open({ type: 'default', prompt }).catch(() => {});
  }
}

function IssueTable({ items, siteUrl, findingId }) {
  const head = {
    cells: [
      { key: 'key', content: 'Work item', width: 12 },
      { key: 'summary', content: 'Summary', width: 40 },
      { key: 'status', content: 'Status', width: 14 },
      { key: 'assignee', content: 'Assignee', width: 14 },
      { key: 'why', content: 'Why it is listed', width: 20 },
    ],
  };
  const rows = items.map((item) => ({
    key: item.key,
    cells: [
      { key: 'key', content: <Link href={`${siteUrl}/browse/${item.key}`} openNewTab>{item.key}</Link> },
      { key: 'summary', content: item.summary },
      {
        key: 'status',
        content: <Lozenge appearance={STATUS_APPEARANCE[item.category] || 'default'}>{item.status || 'Unknown'}</Lozenge>,
      },
      { key: 'assignee', content: item.assignee || 'Unassigned' },
      { key: 'why', content: whyListed(item, findingId) },
    ],
  }));
  return <DynamicTable head={head} rows={rows} />;
}

function Finding({ finding, siteUrl }) {
  const severity = SEVERITY[finding.severity] || SEVERITY.note;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={severity.appearance} isBold>
          {severity.label}
        </Lozenge>
        <Heading size="small" as="h3">
          {finding.title}
        </Heading>
        {finding.items.length ? <Badge>{finding.count}</Badge> : null}
      </Inline>
      {finding.detail ? <Text>{finding.detail}</Text> : null}
      {finding.items.length ? <IssueTable items={finding.items} siteUrl={siteUrl} findingId={finding.id} /> : null}
      {finding.more ? <Text size="small" color="color.text.subtle">{`${finding.more} more not shown.`}</Text> : null}
    </Stack>
  );
}

function Report({ report, siteUrl, canAskRovo, onRefresh }) {
  const verdict = VERDICT[report.verdict] || VERDICT['AT RISK'];
  const p = report.progress;
  const actions = [
    <SectionMessageAction key="again" onClick={onRefresh}>
      Check again
    </SectionMessageAction>,
  ];
  if (canAskRovo) {
    actions.unshift(
      <SectionMessageAction key="ask" onClick={() => askPreflight(report.projectKey, report.version.name)}>
        Ask Preflight what to fix first
      </SectionMessageAction>,
    );
  }
  return (
    <Stack space="space.300">
      <SectionMessage appearance={verdict.appearance} title={verdict.title} actions={actions}>
        <Text>{report.summary.headline}</Text>
        <Text>{report.summary.schedule}</Text>
      </SectionMessage>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Text weight="medium">Progress</Text>
          <Text>{`${p.done} of ${p.total} done (${p.percentDone}%)`}</Text>
        </Inline>
        <ProgressBar
          value={p.total ? p.done / p.total : 0}
          appearance={p.total && p.done === p.total ? 'success' : 'default'}
          ariaLabel="Share of work items done"
        />
        <Inline space="space.100">
          <Lozenge>{`To do ${p.toDo}`}</Lozenge>
          <Lozenge appearance="inprogress">{`In progress ${p.inProgress}`}</Lozenge>
          <Lozenge appearance="success">{`Done ${p.done}`}</Lozenge>
        </Inline>
      </Stack>
      {report.warning ? (
        <SectionMessage appearance="information">
          <Text>{report.warning}</Text>
        </SectionMessage>
      ) : null}
      {report.findings.map((f) => (
        <Finding key={f.id} finding={f} siteUrl={siteUrl} />
      ))}
      {report.verdict === 'GO' && !report.findings.length ? (
        <Text>Nothing to fix. Every work item in this release is done.</Text>
      ) : null}
    </Stack>
  );
}

function App() {
  const context = useProductContext();
  const siteUrl = context?.siteUrl || '';
  const [releases, setReleases] = useState(null);
  const [selected, setSelected] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [canAskRovo, setCanAskRovo] = useState(false);

  const [creating, setCreating] = useState(false);

  const options = releases ? [...releases.unreleased, ...releases.recentlyReleased].map(versionOption) : [];

  // Loads the project's releases and selects `preferId`, or else the suggested one.
  const loadReleases = useCallback((preferId) => {
    return invoke('getReleases')
      .then((r) => {
        if (r.error) {
          setError(r.error);
          return;
        }
        setReleases(r);
        const all = [...r.unreleased, ...r.recentlyReleased].map(versionOption);
        const wanted = preferId ? String(preferId) : r.suggestedVersion ? String(r.suggestedVersion.id) : null;
        setSelected(all.find((o) => o.value === wanted) || all[0] || null);
      })
      .catch(() => setError('Preflight could not load the releases of this project.'));
  }, []);

  const createSample = useCallback(() => {
    setCreating(true);
    setError(null);
    invoke('createSampleRelease')
      .then((r) => (r.error ? setError(r.error) : loadReleases(r.version.id)))
      .catch(() => setError('Preflight could not create the sample release. Try again.'))
      .finally(() => setCreating(false));
  }, [loadReleases]);

  const sampleButton = (
    <Button appearance="primary" onClick={createSample} isDisabled={creating}>
      {creating ? 'Creating the sample release…' : 'Create a sample release'}
    </Button>
  );

  useEffect(() => {
    loadReleases();
    rovo
      .isEnabled()
      .then((on) => setCanAskRovo(Boolean(on)))
      .catch(() => setCanAskRovo(false));
  }, [loadReleases]);

  const check = useCallback((option) => {
    if (!option) return;
    setLoading(true);
    setError(null);
    invoke('getReadiness', { versionId: option.value })
      .then((r) => {
        if (r.error) {
          setError(r.error);
          setReport(null);
        } else {
          setReport(r);
        }
      })
      .catch(() => setError('Preflight could not check this release. Try again.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    check(selected);
  }, [selected, check]);

  if (!releases) {
    return error ? (
      <SectionMessage appearance="error" title="Preflight could not load this project">
        <Text>{error}</Text>
      </SectionMessage>
    ) : (
      <Spinner label="Loading releases" />
    );
  }

  if (!options.length) {
    return (
      <Stack space="space.200">
        {error ? (
          <SectionMessage appearance="error" title="Something went wrong">
            <Text>{error}</Text>
          </SectionMessage>
        ) : null}
        <EmptyState
          header="No releases in this project yet"
          description="Preflight checks Jira versions (fix versions). Create a version on the project's Releases page and add work items to it, or try Preflight now with a sample release: a version due in 3 days with 9 work items in this project, which you can delete afterwards."
          primaryAction={sampleButton}
        />
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <Stack space="space.050">
        <Heading size="medium" as="h2">
          Release readiness
        </Heading>
        <Text color="color.text.subtle">
          Preflight checks every work item in a release and tells you whether it can ship.
        </Text>
      </Stack>
      <Stack space="space.050">
        <Label labelFor="preflight-release">Release</Label>
        <Select id="preflight-release" options={options} value={selected} onChange={setSelected} />
      </Stack>
      {error ? (
        <SectionMessage appearance="error" title="The check failed">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {loading ? <Spinner label="Checking the release" /> : null}
      {report && !loading ? (
        <Report report={report} siteUrl={siteUrl} canAskRovo={canAskRovo} onRefresh={() => check(selected)} />
      ) : null}
      <Inline>
        <Button appearance="subtle" onClick={createSample} isDisabled={creating}>
          {creating ? 'Creating a sample release…' : 'Create another sample release'}
        </Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
