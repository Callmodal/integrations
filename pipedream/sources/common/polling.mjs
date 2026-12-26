import { DEFAULT_POLLING_SOURCE_TIMER_INTERVAL } from "@pipedream/platform";
import app from "../../callmodal.app.mjs";

/** Ids remembered between runs. Larger than a page, so a record cannot be forgotten while it is still listed. */
const REMEMBERED_IDS = 1000;
/** How many past records the first run emits. */
const HISTORY = 10;

/**
 * A source that checks a list on a timer, for accounts whose key lacks `webhooks:write` or that have no webhook
 * endpoint left. A source adds `listRecords()` (newest first), `getRecordId(record)` and `getSummary(record)`.
 */
export default {
  props: {
    app,
    db: "$.service.db",
    timer: {
      type: "$.interface.timer",
      default: { intervalSeconds: DEFAULT_POLLING_SOURCE_TIMER_INTERVAL },
    },
  },
  async run() {
    const seen = this.db.get("seenIds") ?? [];
    const known = new Set(seen);
    const fresh = (await this.listRecords()).filter(
      (record) => !known.has(this.getRecordId(record)),
    );
    // The first run emits a few past records and only remembers the rest.
    const emitted = seen.length === 0 ? fresh.slice(0, HISTORY) : fresh;
    for (const record of emitted.toReversed()) {
      this.$emit(record, {
        id: this.getRecordId(record),
        summary: this.getSummary(record),
        ts: Date.parse(record.completed_at ?? record.end_at ?? record.created_at),
      });
    }
    const ids = [...seen, ...fresh.toReversed().map((record) => this.getRecordId(record))];
    this.db.set("seenIds", ids.slice(-REMEMBERED_IDS));
  },
};
