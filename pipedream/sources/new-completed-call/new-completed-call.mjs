import common from "../common/polling.mjs";
import { withoutTranscript } from "../../common/utils.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-completed-call",
  name: "New Completed Call",
  description:
    "Emit new event when a call is finished, by checking the 100 newest completed calls on a schedule. Prefer **New Call Completed (Instant)** when you can. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    async listRecords() {
      const { calls } = await this.app.listCalls({ completed: true, limit: 100 });
      return calls.map(withoutTranscript);
    },
    getRecordId(call) {
      return call.call_id;
    },
    getSummary(call) {
      return `Call with ${(call.inbound ? call.from : call.to) || "a web visitor"}: ${call.status}`;
    },
  },
  sampleEmit,
};
