# CallModal for Zapier

Place AI phone calls, send texts, run call batches and start Zaps from CallModal call events. This is a
[Zapier Platform CLI](https://docs.zapier.com/integrations/build-cli/overview) app with 6 instant triggers, 2 scheduled
triggers, 6 actions and 3 searches. Not published, and not yet pushed to Zapier or run against a live account.

| Triggers | Actions | Searches |
|---|---|---|
| Call Completed, Call Analyzed, Inbound Call Started, Voicemail Left, SMS Received, Batch Completed | Send Call, Send SMS, Create Batch, Stop Call, Add Number to Do-Not-Call List, Create or Update Contact Memory | Find Call by ID, Find Calls by Phone Number, Get Transcript |

"Call Completed" and "Batch Completed" also come as "(Scheduled Check)" triggers, which need no webhook endpoint.

## Install and test

Needs Node.js 22 or newer.

```bash
npm install
npm test             # simulated HTTP, no account needed
npm run typecheck
npm run validate     # structure only: `zapier-platform validate --without-style`
```

All of these should finish without errors. `validate` without `--without-style` also asks Zapier's server for style
checks. Requests go to `https://api.callmodal.com`; set `CALLMODAL_BASE_URL` in the app's environment to use another
address.

## Things to know

- **Connection fields**: the API key, and optionally the webhook signing secret.
- **Errors**: a 401 asks the user to reconnect. `NUMBER_BLOCKED`, `OUTSIDE_CALLING_HOURS`, `DESTINATION_FREQUENCY_CAP`,
  `DAILY_CAP_REACHED` and `NEW_ACCOUNT_LIMIT` halt the run and leave the Zap on. Other 429 answers are replayed by
  Zapier after `Retry-After`.
- **Repeats**: CallModal delivers events at least once, and Zapier does not deduplicate hook triggers for us. Records
  carry `event_id`, so a Zap that must not run twice can filter on it.
- **Variables**: request bodies are serialized by this app, because `z.request()` blanks `{{name}}` in the strings of
  an object body and those are CallModal's prompt variables.

## Check in a real Zap before release

1. Whether the Zap editor keeps `{{name}}` that a user types into Task or First Sentence. Zapier uses the same
   brackets for its own fields. A pathway avoids the question.
2. Whether a hook that Zapier holds back (rate limit) runs more than 5 minutes late. Signature checks would then
   refuse it; the fix would be to read the record from the API in that case.

## Use it privately

The owner of a Zapier account can run `zapier-platform login`, `zapier-platform register "CallModal"` and
`zapier-platform push`, then invite people by email or link from the Sharing tab. An accepted link cannot be revoked.
Zapier's pages disagree on the email invite limit (100 and 200).

## Before it is listed

The app is not in Zapier's directory. It first needs CallModal to be open to the public, the company's listing
details, a test account and live Zaps with real calls and texts, and Zapier's review.

## Documentation relied on

Read in December 2026, plus the source and JSON schema of `zapier-platform-core`, `-schema` and `-cli` 19.4.0:

- <https://docs.zapier.com/integrations/build/cli-hook-trigger>
- <https://docs.zapier.com/integrations/build/bundle>
- <https://docs.zapier.com/integrations/build-cli/core>
- <https://docs.zapier.com/integrations/quickstart/cli-tutorial>
- <https://docs.zapier.com/integrations/manage/sharing>
- <https://docs.zapier.com/integrations/quickstart/private-vs-public-integrations>
- <https://docs.zapier.com/integrations/publish/integration-publishing-requirements>
- <https://docs.zapier.com/integrations/publish/branding-guidelines>
