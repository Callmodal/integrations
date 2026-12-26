import app from "../../callmodal.app.mjs";
import { withoutTranscript } from "../../common/utils.mjs";

export default {
  key: "callmodal-find-calls-by-phone-number",
  name: "Find Calls by Phone Number",
  description:
    "Find the most recent calls to or from a phone number. [See the documentation](https://docs.callmodal.com/api-reference/calls/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: true },
  props: {
    app,
    phoneNumber: { propDefinition: [app, "phoneNumber"] },
    side: {
      type: "string",
      label: "Match",
      description: "Calls to the number, or calls from it",
      options: [
        { label: "Calls to the number", value: "to_number" },
        { label: "Calls from the number", value: "from_number" },
      ],
      default: "to_number",
    },
    maxResults: {
      type: "integer",
      label: "Max Results",
      description: "How many calls to return at most, newest first",
      optional: true,
      default: 100,
      min: 1,
    },
  },
  async run({ $ }) {
    const calls = [];
    let cursor;
    do {
      const limit = Math.min(this.maxResults - calls.length, 100);
      const page = await this.app.listCalls(
        { [this.side]: this.phoneNumber, limit, ...(cursor && { cursor }) },
        $,
      );
      calls.push(...page.calls);
      cursor = page.next_cursor;
    } while (cursor && calls.length < this.maxResults);
    $.export("$summary", `Found ${calls.length} call${calls.length === 1 ? "" : "s"}`);
    return calls.map(withoutTranscript);
  },
};
