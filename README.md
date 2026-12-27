# CallModal connectors for automation platforms

> **CallModal isn't open for sign-ups yet**, so API keys and calls aren't available. These are early releases.
> [Join the waitlist](https://callmodal.com/waitlist) and we'll email you when it opens.

Four connectors to place AI phone calls, send texts and react to call events from Zapier, Make, n8n and Pipedream.
They use CallModal's public REST API and webhooks; nothing in the CallModal services changes for them.

**None of them is published.** No connector has been run against its platform or a live CallModal account yet: they
are tested with simulated HTTP. What was checked, and how, is in each connector's README.

| Directory | What it is | Platform format |
|---|---|---|
| [`zapier/`](zapier/README.md) | A Zapier Platform CLI app (JavaScript) | Verified against the docs and schema package |
| [`make/`](make/README.md) | A Make custom app (JSON), in the Make Apps SDK's local project layout | Verified against the docs and Make's JSON schemas |
| [`n8n/`](n8n/README.md) | An n8n community node package (TypeScript) | Verified against the docs, n8n's linter and its build tool |
| [`pipedream/`](pipedream/README.md) | Pipedream components (JavaScript modules) | Verified against the docs |
| [`shared/`](shared) | The operation list, sample events, test support and the OpenAPI check | |

## Operations

Every connector has the same set. The exact paths, scopes and fields are in
[`shared/operations.json`](shared/operations.json), which is the one list all four are tested against.

### Triggers

| Trigger | CallModal event | What the record is |
|---|---|---|
| Call completed | `call.completed` | The Call Object, once post-call processing has finished |
| Call analyzed | `call.analysis_ready` | The call with its summary, disposition and analysis |
| Inbound call started | `call.started` with `direction` `inbound` | The call |
| Voicemail left | `call.voicemail` with a `leave_message` action | The call |
| SMS received | `sms.received` | The text, its sender and its conversation |
| Batch completed | `batch.completed` | The batch and its counters |

Instant triggers create an organization webhook endpoint (`POST /v1/webhooks/endpoints`) when they are turned on and
delete it when they are turned off. **An organization has at most 20 endpoints**, and each Zap, source, scenario
webhook or n8n trigger node uses one. "Call completed" and "Batch completed" therefore also exist as scheduled checks
that need no endpoint. The other four have no reliable polling form.

### Actions and searches

| Operation | Endpoint | Scope |
|---|---|---|
| Send a call | `POST /v1/calls` | `calls:write` |
| Send an SMS | `POST /v1/sms/send` | `sms:write` |
| Create a batch from rows | `POST /v2/batches/create` | `batches:write` |
| Stop a call | `POST /v1/calls/{call_id}/stop` | `calls:write` |
| Add a number to the do-not-call list | `POST /v1/dnc` | `compliance:write`, and `compliance:read` to return an existing entry |
| Create or update contact memory | `POST /v1/memory`, then `/facts`, `/open_items` and `/summary` | `memory:write` (Make also `memory:read`) |
| Get a call | `GET /v1/calls/{call_id}` | `calls:read` |
| Find calls by phone number | `GET /v1/calls` | `calls:read` |
| Get a transcript | `GET /v1/calls/{call_id}/transcript` | `calls:read` |

The connection test (`GET /v1/me`) needs `org:read`. Instant triggers need `webhooks:write` plus the read scope of
their record (`calls:read`, `sms:read` or `batches:read`); n8n also needs `webhooks:read`. The pathway and phone
number dropdowns need `pathways:read` and `numbers:read`.

## Behavior all four share

- **Event authenticity.** Zapier, n8n and Pipedream verify `X-CM-Signature` over the raw body when the connection has
  the organization's signing secret: any `v1` may match (secret rotation), and a timestamp more than 5 minutes off is
  refused. Without the secret they take only the ids from the event and read the record from the API. Make does not
  document access to the raw body of a JSON webhook, so the Make app always works the second way.
- **Transcripts.** A record read back from the API has no `transcripts`, `concatenated_transcript` or `pathway_logs`.
  In an organization with HIPAA mode on, webhooks carry no transcripts, and a connector must not undo that silently.
  "Get a transcript" returns them on request. Only a signed "Call completed" event is passed on as it came.
- **Consent.** Calling and texting operations show that the user is responsible for consent. A batch asks for
  `consent_attestation`, has no default for it (n8n: off) and sends what the user chose. The `tcpa:*` guard rails and
  `record` are visible fields.
- **Idempotency.** Every create sends an `Idempotency-Key`. Users can map their own; n8n derives a stable one from the
  execution, node, loop run and item. In the other three an empty field means a new key per run, so a replayed run
  calls again: the help text says so.
- **Errors.** The first error code, the field and the request id of either CallModal error body reach the user, mapped
  to the platform's error types. A refusal for compliance (`NUMBER_BLOCKED`, `OUTSIDE_CALLING_HOURS`,
  `DESTINATION_FREQUENCY_CAP`) is never mapped to an automatic retry.

## Check and test

```bash
python3 shared/validate_operations.py    # every path, method and field against openapi/openapi.json
```

The first command ends with `0 problems`. Each connector has its own `npm test`, which needs Node.js 22 or newer and,
except for Make, `npm install` first. The tests read the `shared` directory, so keep the directories side by side.
`shared/contract.cjs` checks each mocked request against `operations.json` and is never shipped.

## Next

Open the README of your platform for its setup and how to use it privately (not possible yet on Pipedream). The
[automation platforms guide](https://docs.callmodal.com/guides/automation-platforms/) lists the API key scopes.

## Help and contributing

- Documentation: <https://docs.callmodal.com>
- Questions: open an issue, or write to support@callmodal.com
- Security: please don't open a public issue; write to security@callmodal.com

This repository is generated from CallModal's platform repository, so a pull request here is applied there and
arrives with the next sync.
