import common from "../common/calls.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-call-analyzed-instant",
  name: "New Call Analyzed (Instant)",
  description:
    "Emit new event when a call's summary, disposition or analysis results are ready. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "call.analysis_ready";
    },
    loadRecord(event) {
      return this.loadCall(event);
    },
    async listRecords(limit) {
      const calls = await this.listCallRecords({ completed: true, limit });
      return calls.filter((call) => call.summary || call.disposition_tag);
    },
    getSummary(call) {
      return `Call with ${this.otherParty(call)} analyzed`;
    },
  },
  sampleEmit,
};
