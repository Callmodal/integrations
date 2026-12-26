import app from "../../callmodal.app.mjs";
import { signatureProblem } from "../../common/signature.mjs";

/** How many past records a new source emits when it is deployed. */
const HISTORY = 10;

/**
 * An instant source for one CallModal event type: an org webhook endpoint per source. A source adds these methods:
 * `getEventType()`, `loadRecord(event, verified)` (the record, or `null` to skip the event), `listRecords(limit)`,
 * `getRecordId(record)` and `getSummary(record)`.
 */
export default {
  props: {
    app,
    db: "$.service.db",
    // The answer is sent after the event was handled, so that CallModal delivers it again when that failed.
    http: { type: "$.interface.http", customResponse: true },
  },
  methods: {
    emitRecord(record, event) {
      const ts = Date.parse(event?.created_at ?? record.created_at ?? record.received_at);
      const id = this.getRecordId(record);
      const output = event
        ? {
            ...record,
            event_id: event.id,
            event_type: event.type,
            event_created_at: event.created_at,
          }
        : { ...record, event_type: this.getEventType() };
      this.$emit(output, {
        id,
        summary: this.getSummary(record),
        ts: Number.isNaN(ts) ? Date.now() : ts,
      });
    },
    respond(status, body) {
      return this.http.respond({
        status,
        headers: { "Content-Type": "application/json" },
        body,
      });
    },
  },
  hooks: {
    async deploy() {
      const records = await this.listRecords(HISTORY);
      for (const record of records.slice(0, HISTORY).reverse()) {
        this.emitRecord(record);
      }
    },
    async activate() {
      const id = await this.app.createEndpoint(
        this.http.endpoint,
        "Pipedream source",
        this.getEventType(),
      );
      this.db.set("endpointId", id);
    },
    async deactivate() {
      const id = this.db.get("endpointId");
      if (id) {
        await this.app.deleteEndpoint(id);
        this.db.set("endpointId", null);
      }
    },
  },
  async run(request) {
    const secret = this.app.webhookSecret();
    if (secret) {
      const header = request.headers["x-cm-signature"];
      const problem = signatureProblem(request.bodyRaw, header, secret);
      if (problem) {
        await this.respond(401, { error: problem });
        throw new Error(problem);
      }
    }
    try {
      const event = JSON.parse(request.bodyRaw);
      // The endpoint test (POST /v1/webhooks/endpoints/{id}/test) sends an event without a record.
      const wanted = event.type === this.getEventType() && event.data?.test !== true;
      const record = wanted ? await this.loadRecord(event, Boolean(secret)) : null;
      if (record) {
        this.emitRecord(record, event);
      }
    } catch (error) {
      await this.respond(500, { error: "The event could not be handled." });
      throw error;
    }
    await this.respond(200, { received: true });
  },
};
