# CallModal for Zapier

A [Zapier Platform CLI](https://docs.zapier.com/integrations/build-cli/overview) app: 6 instant triggers, 2 scheduled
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

`validate` without `--without-style` also asks Zapier's server for style checks. Requests go to
`https://api.callmodal.com`; set `CALLMODAL_BASE_URL` in the app's environment to use another address.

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

## Publish: what the owner must supply

- A Zapier account that belongs to the company, with an admin whose email uses CallModal's domain.
- CallModal launched publicly, its API documented publicly, and production endpoints only.
- A logo: square transparent PNG, at least 512 × 512 pixels, without text.
- The listing: a name, a description that starts with "CallModal is a", a homepage that is the marketing site.
- A test account for `integration-testing@zapier.com` that does not expire and has every feature enabled.
- A live Zap with a successful run in its history for every trigger, action and search. **Calls and texts in those
  Zaps are real**: use your own numbers.
- `npx zapier-platform validate` without `--without-style`, then the review in the Zapier developer platform.

Zapier's requirements rule out spam functionality, so be ready to explain how users collect consent.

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
