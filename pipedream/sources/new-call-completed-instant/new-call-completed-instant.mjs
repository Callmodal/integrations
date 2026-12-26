import common from "../common/calls.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-call-completed-instant",
  name: "New Call Completed (Instant)",
  description:
    "Emit new event when a call has ended and its summary, analysis and other post-call processing are finished. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "call.completed";
    },
    async loadRecord(event, verified) {
      if (verified) {
        return event.data;
      }
      const call = await this.loadCall(event);
      return call.completed ? call : null;
    },
    listRecords(limit) {
      return this.listCallRecords({ completed: true, limit });
    },
    getSummary(call) {
      return `Call with ${this.otherParty(call)}: ${call.status}`;
    },
  },
  sampleEmit,
};
