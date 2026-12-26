# CallModal connectors for automation platforms

Four connectors that let people use CallModal from Zapier, Make, n8n and Pipedream. They call CallModal's public REST
API and receive its webhooks; nothing in the CallModal services changes for them.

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
that need no endpoint. The other four have no reliable polling form: see the gaps below.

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
python3 integrations/shared/validate_operations.py    # every path, method and field against openapi/openapi.json
python3 integrations/shared/build_fixtures.py --check  # sample events against the webhooks reference
```

Each connector has its own `npm test`. The tests read `../shared`, so keep the directories side by side.
`shared/contract.cjs` checks each mocked request against `operations.json` and is never shipped.

## Gaps in the CallModal API

What the connectors wanted and the API does not offer today:

1. **The signing secret is hard to get.** `POST /v1/webhooks/signing-secret/rotate` is the only call that shows it.
   Creating an endpoint returns no secret, and there is no secret per endpoint, so a user must rotate the
   organization's secret (and update other receivers within 24 hours) before a connector can verify signatures.
2. **20 endpoints per organization** is low when every automation uses one.
3. **Call events carry no phone numbers.** `call.started`, `call.voicemail` and `call.analysis_ready` have no `to`,
   `from`, so each event costs one more request. Endpoints also cannot filter by direction: a trigger for inbound calls
   receives every `call.started`.
4. **`sms.received` has no text.** The event has the message id only, there is no endpoint for one message, and
   messages are listed oldest first. Conversations are sorted by creation, so new texts cannot be polled.
5. **Calls cannot be listed by when they finished.** The list is ordered by `created_at` and has no filter on
   completion time. A scheduled check can miss a call that finishes after 100 newer calls did. List items also lack
   `analysis` and `variables`.
6. **A delivery cannot be looked up by event id** (`GET /v1/webhooks/deliveries` has no `event_id` filter), which
   would let Make read the event as it was sent.
7. **`consent_attestation` is not in the OpenAPI document** (`global` is a free-form object), and a single call has no
   such field.
8. **Adding a number to the do-not-call list is not an upsert.** A listed number answers `409`; making its entry
   permanent takes a delete and a create.
9. **`GET /v1/me` needs `org:read`**, so a key with only the scopes an automation uses fails the connection test.
