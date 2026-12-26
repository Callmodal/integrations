import app from "../../callmodal.app.mjs";
import { compact, CONSENT_SMS } from "../../common/utils.mjs";

export default {
  key: "callmodal-send-sms",
  name: "Send SMS",
  description:
    "Send a text message from one of your numbers. You are responsible for the consent of the person you text. [See the documentation](https://docs.callmodal.com/guides/sms/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    consentNotice: { type: "alert", alertType: "warning", content: CONSENT_SMS },
    userNumber: { propDefinition: [app, "phoneNumber"], label: "To Number" },
    agentNumber: {
      propDefinition: [app, "fromNumber"],
      description: "One of your numbers that can text",
    },
    message: {
      type: "string",
      label: "Message",
      description: "Up to 1,600 characters",
    },
    objective: {
      type: "string",
      label: "Reply Instructions",
      description:
        "How the agent should answer replies. Use this or a pathway, not both. With neither, the number's own SMS settings decide.",
      optional: true,
    },
    pathwayId: {
      propDefinition: [app, "pathwayId"],
      label: "Reply Pathway",
      description: "A pathway that answers replies",
    },
    mediaUrls: {
      type: "string[]",
      label: "Media URLs",
      description: "Up to 10 public links. Adding any sends an MMS.",
      optional: true,
    },
    newConversation: {
      type: "boolean",
      label: "Start a New Conversation",
      description: "Close the open conversation with this person first",
      optional: true,
    },
    requestData: { propDefinition: [app, "requestData"] },
    metadata: { propDefinition: [app, "metadata"] },
    idempotencyKey: { propDefinition: [app, "idempotencyKey"] },
  },
  async run({ $ }) {
    const { data } = await this.app.request({
      $,
      method: "POST",
      path: "/v1/sms/send",
      idempotencyKey: this.app.keyOrNew(this.idempotencyKey),
      data: compact({
        user_number: this.userNumber,
        agent_number: this.agentNumber,
        agent_message: this.message,
        objective: this.objective,
        pathway_id: this.pathwayId,
        media_urls: this.mediaUrls,
        channel: this.mediaUrls?.length ? "mms" : undefined,
        new_conversation: this.newConversation,
        request_data: this.requestData,
        metadata: this.metadata,
      }),
    });
    $.export("$summary", `Text to ${this.userNumber} queued`);
    return data;
  },
};
