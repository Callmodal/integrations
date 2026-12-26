# CallModal for Make

A [Make custom app](https://developers.make.com/custom-apps-documentation) as a local project of the Make Apps SDK
(the Visual Studio Code extension). Not published, not yet deployed to Make, and not run against a live account.

| Triggers | Actions | Searches | Other |
|---|---|---|---|
| Watch Completed Calls, Analyzed Calls, Inbound Calls, Voicemails, Incoming Texts, Completed Batches (all instant); Completed Calls and Completed Batches on a schedule | Send a Call, Send an SMS, Create a Batch, Stop a Call, Add a Do-Not-Call Number, Create or Update a Contact Memory, Get a Call, Get a Transcript | Search Calls by Phone Number | Make an API Call |

## How it differs from the other connectors

- **No signature check.** Make parses a JSON webhook before an app sees it and documents no way to read the raw body,
  which `X-CM-Signature` is computed over. The app therefore uses only the ids of an event and reads the record from
  CallModal with the connection's key: a forged event cannot put false data into a scenario. It can start one for a
  real record, if the sender knows both the secret webhook URL and the record's id.
- **Incoming texts.** An instant trigger may make one request, and it reads the conversation. When a newer text has
  arrived meanwhile, `Text` is empty and `Text Available` is false.
- **Do-not-call duplicates** end in a `DuplicateDataError` instead of returning the entry that exists.
- **Scheduled triggers** remember the time of the last record. A call whose post-call processing takes much longer than
  that of a later call can be missed; prefer the instant trigger.

## Test

Needs Node.js 22 or newer and no packages.

```bash
npm test
```

The tests run each request with simulated answers through a small interpreter of the IML used here (`test/iml.mjs`).
It is not Make's engine. In particular, that Make leaves unset optional fields out of a request body is an assumption
to check in the first real scenario: if it sends `null`, CallModal rejects some fields.

## Use it privately

1. In Make, create an empty custom app under **Custom Apps**, and an API key for the Apps SDK.
2. Open this directory in Visual Studio Code with the Make Apps Editor extension.
3. Add an origin for the app to `makecomapp.json` (`baseUrl` of your zone, `appId`, `appVersion` 1, `apikeyFile` under
   `.secrets/`) and choose **Deploy to Make**. Do not commit the key file or your origin.
4. Install the app in your organization. A private app can be used only there.

Publishing the app creates an invite link that anyone can use. It cannot be undone: a published app cannot be deleted
or made private again.

## Publish: what the owner must supply

- A logo: square PNG, 512 to 2048 pixels, at most 500 kB, and a theme color.
- Author and company name, a support contact, the homepage, the API documentation and categories.
- Test scenarios that cover every module, with recent runs, one of which shows an API error. **Calls and texts in them
  are real**: use your own numbers, and no personal data.
- The rights and compliance declarations in the review form, which only the owner can make.
- Then **Prepare for review** in the app's Review tab.

## Documentation relied on

Read in December 2026, plus the JSON schemas and file layout of the
[Apps SDK extension](https://github.com/integromat/vscode-apps-sdk). All 123 JSON files that `makecomapp.json` covers
passed those schemas.

- <https://developers.make.com/custom-apps-documentation/app-components/base>
- <https://developers.make.com/custom-apps-documentation/app-components/connections/basic-connection>
- <https://developers.make.com/custom-apps-documentation/app-components/webhooks>
- <https://developers.make.com/custom-apps-documentation/app-components/webhooks/dedicated/attached>
- <https://developers.make.com/custom-apps-documentation/app-components/modules/instant-trigger>
- <https://developers.make.com/custom-apps-documentation/app-components/modules/trigger>
- <https://developers.make.com/custom-apps-documentation/app-components/modules/universal-module/rest>
- <https://developers.make.com/custom-apps-documentation/app-components/rpcs/dynamic-options-rpc>
- <https://developers.make.com/custom-apps-documentation/component-blocks/api/multiple-requests>
- <https://developers.make.com/custom-apps-documentation/component-blocks/api/making-requests>
- <https://developers.make.com/custom-apps-documentation/component-blocks/api/pagination>
- <https://developers.make.com/custom-apps-documentation/component-blocks/api/handling-responses/error>
- <https://developers.make.com/custom-apps-documentation/block-elements/iml>
- <https://developers.make.com/custom-apps-documentation/app-review/prerequisites>
- <https://developers.make.com/custom-apps-documentation/app-review/request-app-review>
- <https://developers.make.com/custom-apps-documentation/create-your-first-app/app-visibility>
- <https://developers.make.com/custom-apps-documentation/create-your-first-app/app-logo>
