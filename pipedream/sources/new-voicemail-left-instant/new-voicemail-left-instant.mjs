import common from "../common/calls.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-voicemail-left-instant",
  name: "New Voicemail Left (Instant)",
  description:
    "Emit new event when a call reaches voicemail and the agent leaves its message. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "call.voicemail";
    },
    async loadRecord(event) {
      if (!["leave_message", "leave_message_and_sms"].includes(event.data?.data?.action)) {
        return null;
      }
      const call = await this.loadCall(event);
      return call.voicemail?.detected ? call : null;
    },
    async listRecords(limit) {
      const calls = await this.listCallRecords({ answered_by: "voicemail", limit });
      return calls.filter((call) => call.voicemail?.message_left);
    },
    getSummary(call) {
      return `Voicemail left for ${this.otherParty(call)}`;
    },
  },
  sampleEmit,
};
