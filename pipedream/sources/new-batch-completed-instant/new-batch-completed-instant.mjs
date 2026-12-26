import common from "../common/webhook.mjs";
import { batchRecord } from "../../common/utils.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-batch-completed-instant",
  name: "New Batch Completed (Instant)",
  description:
    "Emit new event when every call of a batch has been placed or skipped. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    ...common.methods,
    getEventType() {
      return "batch.completed";
    },
    /** @this {any} Bound by Pipedream to the source instance. */
    async loadRecord(event, verified) {
      const batch = batchRecord(await this.app.getBatch(event.batch_id));
      return verified || batch.status === "completed" ? batch : null;
    },
    /** @this {any} Bound by Pipedream to the source instance. */
    async listRecords(limit) {
      const batches = await this.app.listBatches(limit);
      return batches.filter(({ status }) => status === "completed").map(batchRecord);
    },
    getRecordId(batch) {
      return batch.batch_id;
    },
    getSummary(batch) {
      return `Batch ${batch.label ?? batch.batch_id} completed`;
    },
  },
  sampleEmit,
};
