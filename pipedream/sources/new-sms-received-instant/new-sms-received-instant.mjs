import common from "../common/webhook.mjs";
import { smsRecord } from "../../common/utils.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-sms-received-instant",
  name: "New SMS Received (Instant)",
  description:
    "Emit new event when someone texts one of your numbers. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "sms.received";
    },
    /** @this {any} Bound by Pipedream to the source instance. */
    loadRecord(event) {
      return this.app.getInboundSms(event.conversation_id, event.data.message_id);
    },
    /** @this {any} Bound by Pipedream to the source instance. */
    async listRecords(limit) {
      const conversations = await this.app.listSmsConversations(limit);
      return conversations
        .filter(({ last_message: last }) => last?.direction === "inbound")
        .map((conversation) => smsRecord(conversation, conversation.last_message));
    },
    getRecordId(text) {
      return text.message_id;
    },
    getSummary(text) {
      return `Text from ${text.from}`;
    },
  },
  sampleEmit,
};
