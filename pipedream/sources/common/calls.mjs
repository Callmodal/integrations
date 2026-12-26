import { withoutTranscript } from "../../common/utils.mjs";
import webhook from "./webhook.mjs";

/** What the four call sources share: records are calls. */
export default {
  ...webhook,
  methods: {
    ...webhook.methods,
    getRecordId: (call) => call.call_id,
    otherParty: (call) => (call.inbound ? call.from : call.to) || "a web visitor",
    /** @this {any} Bound by Pipedream to the source instance. */
    async loadCall(event) {
      return withoutTranscript(await this.app.getCall(event.call_id));
    },
    /** @this {any} Bound by Pipedream to the source instance. */
    async listCallRecords(params) {
      const { calls } = await this.app.listCalls(params);
      return calls.map(withoutTranscript);
    },
  },
};
