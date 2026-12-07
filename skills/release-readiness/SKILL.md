---
name: release-readiness
description: Decide whether a Jira release (fix version) is ready to ship, with the work items that prove it, and draft its release notes. Use when someone asks if a release or version can ship, what is blocking it, or for release notes.
allowed-tools: list-releases check-release-readiness draft-release-notes
---

# Release readiness check

Use this skill when a user asks whether a Jira release can ship, what is blocking it, or for release notes.

## Steps

1. Find the project. Use the project the user is looking at. If there is none, ask for the project key, for example ABC.
2. Find the release. If the user did not name one, call `list-releases`. Use the only unreleased version if there is exactly one; otherwise ask which one they mean.
3. Call `check-release-readiness` with the project key and the version name. Never judge a release without calling it.
4. Answer in this order:
   - the verdict in bold: **GO**, **AT RISK** or **NO-GO**;
   - the two or three findings that decided it, naming each work item by key and summary, for example "ABC-12 Payment page times out";
   - what to do next, most important first.
5. Report only what the tool returned. If it returned an error, say what went wrong and what the user can do.

## How the verdict is decided

- **NO-GO**: an open work item has Highest, Blocker or Critical priority, or the release date has passed with work still open.
- **AT RISK**: work is still open; or items are blocked by unfinished work; or in-progress items have not been updated for 7 days; or open items have no assignee; or more than 20% of the work is open within 3 days of the release date. A release with no work items is also AT RISK.
- **GO**: every work item is done and none of the above applies.

## Release notes

Call `draft-release-notes`. Write for a non-technical reader, grouped as New, Improved and Fixed. Mention only completed work items.
