# @callmodal/n8n-nodes-callmodal

n8n nodes for [CallModal](https://docs.callmodal.com): place AI phone calls, send texts, run call batches and start
workflows from call events. Not published to npm, and not yet run inside an n8n instance.

## Nodes

| Node | What it does |
|---|---|
| CallModal | Calls: send, stop, get, get many by phone number, get transcript. SMS: send. Batches: create. Do Not Call list: add. Contact memory: create or update |
| CallModal Trigger | Starts a workflow on any of six events: call completed, call analyzed, inbound call started, voicemail left, SMS received, batch completed |
| CallModal Polling Trigger | Checks for completed calls or batches on a schedule, for an n8n that CallModal cannot reach |

## Credentials

Create an API key in the CallModal dashboard under **Settings → API keys**. It needs `org:read` for the connection
test, `webhooks:read` and `webhooks:write` for the trigger, and the scopes of the operations you use
([list](https://docs.callmodal.com/guides/automation-platforms/)). The webhook signing secret is optional: with it,
the trigger verifies each event; without it, the trigger reads every record from the API instead.

## Example workflows

- **Call new leads**: CRM trigger → CallModal (Call: Send, with the lead's id as Idempotency Key).
- **Log finished calls**: CallModal Trigger (Call Completed) → Google Sheets (append the summary and disposition).
- **Call a list**: read a spreadsheet → CallModal (Batch: Create). All input items become one batch, and each item is
  one call.

You are responsible for the consent of everyone you call or text.

## Things to know

- n8n evaluates `{{ }}` in a field that is in expression mode. To send CallModal variables such as `{{first_name}}`,
  keep the field in fixed mode.
- With "Retry On Fail", the node sends the same idempotency key again, so a call is not placed twice. A new execution
  is a new call unless you set your own key.
- The trigger answers 401 to a bad signature and an error when a lookup fails; CallModal then delivers again for
  about 24 hours. It remembers the last 200 event ids and drops repeats.
- The first poll of the polling trigger only remembers what is already there.

## Develop

Needs Node.js 22 or newer.

```bash
npm install
npm test             # simulated HTTP, no account needed
npm run typecheck
npm run lint         # n8n's own rules for community nodes
npm run build        # writes dist/
npm run dev          # starts a local n8n with these nodes
```

## Use it privately

On a self-hosted n8n, build the package and put `dist/` in a directory that `N8N_CUSTOM_EXTENSIONS` points to, as in
[Install private nodes](https://docs.n8n.io/connect/create-nodes/deploy-your-node/install-private-nodes). That page
says nothing about n8n Cloud, so do not count on it there.

## Publish: what the owner must supply

- The `@callmodal` scope on npm, or another package name (`n8n-nodes-callmodal`). The name is also in the three
  `*.node.json` files.
- A **public** GitHub repository that matches `repository` in `package.json`; the author must match on npm and GitHub.
- An MIT `LICENSE.md`, once the owner agrees to publish under MIT.
- A GitHub Actions workflow that publishes with npm provenance: n8n accepts verified nodes only that way since
  May 1, 2026. The `n8n-node` template has a `publish.yml`. None is included here.
- A run of `npx @n8n/scan-community-package @callmodal/n8n-nodes-callmodal` after publishing.
- Submission in the [n8n Creator Portal](https://creators.n8n.io/nodes) with a company email. Review takes up to four
  weeks.

## Documentation relied on

Read in December 2026, plus `@n8n/node-cli` 1.7.3 (template, linter, build) and `n8n-workflow` 3.7.2 (types):

- <https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines>
- <https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes>
- <https://docs.n8n.io/connect/create-nodes/deploy-your-node/install-private-nodes>
