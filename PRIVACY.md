# Preflight privacy policy

Last updated: 6 December 2026

Preflight is a Forge app for Jira. It checks whether a Jira release (fix version) is ready to ship.

## What data the app reads

When you open the Preflight page or ask the Preflight agent a question, the app reads from your Jira site, as you, with your permissions:

- the versions (releases) of the project, and
- the work items in the chosen version: key, summary, status, type, priority, assignee name, last update time, description and issue links.

## What the app stores

Nothing. The app has no database and uses no Forge storage. Data is read for the current request, shown to you, and then discarded. Personal data, such as account IDs or names, is not copied or cached.

The app writes one log line per request to Atlassian's Forge logs. The line holds the project key, the version name and the verdict, nothing else.

## What the app sends elsewhere

Nothing. The app runs entirely on Atlassian's Forge platform and makes no calls outside your Atlassian site. It does not use third-party services or its own AI models. Answers in Rovo Chat are written by Atlassian Rovo.

## What the app changes in Jira

Only one thing, and only when you ask for it: the "Create a sample release" button creates one version and nine work items in the current project. You can delete them like any other version or work item.

## Contact

To ask a question or report a problem, open an issue in this repository.
