import { ConfigurationError } from "@pipedream/platform";
import app from "../../callmodal.app.mjs";
import { compact } from "../../common/utils.mjs";

export default {
  key: "callmodal-upsert-contact-memory",
  name: "Upsert Contact Memory",
  description:
    "Find or create a contact's memory and add what your agents should remember. Agents use memory only on calls where it is turned on. [See the documentation](https://docs.callmodal.com/guides/memory/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    phoneNumber: {
      propDefinition: [app, "phoneNumber"],
      description: "At least one of phone number, email or external ID is needed",
      optional: true,
    },
    email: {
      type: "string",
      label: "Email",
      description: "The contact's email address",
      optional: true,
    },
    externalId: {
      type: "string",
      label: "External ID",
      description: "Your own ID of the person",
      optional: true,
    },
    name: {
      type: "string",
      label: "Name",
      description: "Stored only when the contact has no name yet",
      optional: true,
    },
    facts: {
      type: "object",
      label: "Facts",
      description:
        "For example `preferred_time` and `mornings`. An existing fact with the same name is replaced.",
      optional: true,
    },
    openItems: {
      type: "string[]",
      label: "Open Items",
      description: "Promised follow-ups to add",
      optional: true,
    },
    summary: {
      type: "string",
      label: "Summary",
      description: "Replaces the whole summary, cut to 120 words. Empty leaves it as it is.",
      optional: true,
    },
    personaId: {
      type: "string",
      label: "Persona ID",
      description: "Empty uses the memory shared by all agents",
      optional: true,
    },
    idempotencyKey: { propDefinition: [app, "idempotencyKey"] },
  },
  async run({ $ }) {
    const identifiers = compact({
      phone_number: this.phoneNumber,
      email: this.email,
      external_id: this.externalId,
    });
    if (Object.keys(identifiers).length === 0) {
      throw new ConfigurationError("Fill in a phone number, email or external ID.");
    }
    const key = this.app.keyOrNew(this.idempotencyKey).slice(0, 240);
    const post = async (path, data, part) => {
      const idempotencyKey = `${key}:${part}`;
      return (await this.app.request({ $, method: "POST", path, data, idempotencyKey })).data;
    };
    let memory = await post(
      "/v1/memory",
      { ...identifiers, ...compact({ name: this.name, persona_id: this.personaId }) },
      "memory",
    );
    const path = `/v1/memory/${encodeURIComponent(memory.id)}`;
    if (Object.keys(this.facts ?? {}).length > 0) {
      memory = await post(`${path}/facts`, { set: this.facts }, "facts");
    }
    if (this.openItems?.length) {
      const add = this.openItems.map((text) => ({ text }));
      memory = await post(`${path}/open_items`, { add }, "open_items");
    }
    if (this.summary) {
      memory = await post(`${path}/summary`, { summary: this.summary }, "summary");
    }
    $.export("$summary", `Contact memory ${memory.id} saved`);
    return memory;
  },
};
