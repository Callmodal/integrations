import common from "../common/polling.mjs";
import { batchRecord } from "../../common/utils.mjs";
import sampleEmit from "./test-event.mjs";

export default {
  ...common,
  key: "callmodal-new-completed-batch",
  name: "New Completed Batch",
  description:
    "Emit new event when a batch is finished, by checking the 100 newest batches on a schedule. Prefer **New Batch Completed (Instant)** when you can. [See the documentation](https://docs.callmodal.com/webhooks-reference/)",
  version: "0.0.1",
  type: "source",
  dedupe: "unique",
  methods: {
    async listRecords() {
      const batches = await this.app.listBatches(100);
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
