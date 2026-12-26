# Overview

CallModal is a voice AI platform for phone agents. These components place AI phone calls, send texts, run call
batches and start workflows from call events. They are not in Pipedream's registry, and have not been run on
Pipedream yet.

| Sources | Actions |
|---|---|
| New Call Completed, New Call Analyzed, New Inbound Call Started, New Voicemail Left, New SMS Received, New Batch Completed (all instant); New Completed Call and New Completed Batch (scheduled) | Send Call, Send SMS, Create Batch, Stop Call, Add Do-Not-Call Number, Upsert Contact Memory, Get Call, Get Transcript, Find Calls by Phone Number |

# Getting Started

Create an API key in the CallModal dashboard under **Settings → API keys**. It needs `org:read` for the connection
test, `webhooks:write` for instant sources, and the scopes of the actions you use
([list](https://docs.callmodal.com/guides/automation-platforms/)). You are responsible for the consent of everyone you
call or text.

# Troubleshooting

- **An instant source logs a signature error**: the webhook signing secret of the account is wrong or was rotated.
  The source answers 401, and CallModal delivers the event again for about 24 hours.
- **`INVALID_INPUT` when a source is deployed**: an organization has at most 20 webhook endpoints. Use a scheduled
  source, or delete an endpoint you no longer need.
- **A replayed workflow called someone again**: set the action's Idempotency Key to a value of the triggering event.

# For maintainers

## Test

Needs Node.js 22 or newer.

```bash
npm install
npm test             # simulated HTTP, no account needed
npm run typecheck
```

`test-event.mjs` next to each source is its sample event; the tests check that the source emits exactly that.

## Use it privately

Not possible today. A component's `app` must be the slug of an app Pipedream has registered, and `callmodal` is not
one. Once it is, `pd dev sources/<name>/<name>.mjs` runs a source and `pd publish actions/<name>/<name>.mjs` publishes
an action to your own account. Until then, call the REST API from an HTTP or code step.

## Publish: what the owner must supply

1. Ask Pipedream to integrate the app (an issue in the
   [registry repository](https://github.com/PipedreamHQ/pipedream)): name, logo, description, API documentation, key
   authentication with two fields and `GET https://api.callmodal.com/v1/me` as the test request.
2. The fields must be named `api_key` (required) and `webhook_signing_secret` (optional). Pipedream defines them, so
   if it picks other names, change `request` and `webhookSecret` in `callmodal.app.mjs`.
3. A test account for Pipedream.
4. A pull request that puts this directory in `components/callmodal/`, without `test/`, `tsconfig.json`, and the
   `private`, `scripts` and `devDependencies` entries of `package.json`, formatted with that repository's ESLint rules
   (not run here).

## Documentation relied on

Read in December 2026, plus `@pipedream/platform` 3.4.0 and the published `@pipedream/calendly_v2` and
`@pipedream/stripe` components:

- <https://pipedream.com/docs/components/contributing/api>
- <https://pipedream.com/docs/components/contributing/guidelines>
- <https://pipedream.com/docs/components/contributing>
- <https://pipedream.com/docs/components/contributing/sources-quickstart>
