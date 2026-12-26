import common from "../common/calls.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-inbound-call-started-instant",
  name: "New Inbound Call Started (Instant)",
  description:
    "Emit new event when someone calls one of your numbers and the agent picks up. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "call.started";
    },
    async loadRecord(event) {
      if (event.data?.data?.direction !== "inbound") {
        return null;
      }
      const call = await this.loadCall(event);
      return call.inbound ? call : null;
    },
    listRecords(limit) {
      return this.listCallRecords({ inbound: true, limit });
    },
    getSummary(call) {
      return `Inbound call from ${this.otherParty(call)}`;
    },
  },
  sampleEmit,
};
