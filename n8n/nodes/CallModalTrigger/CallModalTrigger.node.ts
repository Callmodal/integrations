import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from "n8n-workflow";
import { NodeConnectionTypes } from "n8n-workflow";
import { callModalRequest } from "../../shared/api";
import { getBatch, getCall, getInboundSms } from "../../shared/records";
import { signatureProblem } from "../../shared/signature";

/** Event ids remembered to drop repeats: CallModal delivers each event at least once. */
const REMEMBERED_EVENTS = 200;
const LEFT_MESSAGE = ["leave_message", "leave_message_and_sms"];

interface CallModalEvent {
  id: string;
  type: string;
  created_at: string;
  call_id: string | null;
  batch_id: string | null;
  conversation_id: string | null;
  data: IDataObject;
}

/** The record an event is about, or `null` when it is not one this node reports. */
async function loadRecord(
  context: IWebhookFunctions,
  event: CallModalEvent,
  verified: boolean,
): Promise<IDataObject | null> {
  const details = (event.data.data ?? {}) as IDataObject;
  switch (event.type) {
    case "call.completed": {
      if (verified) {
        return event.data;
      }
      const call = await getCall(context, String(event.call_id));
      return call.completed ? call : null;
    }
    case "call.analysis_ready":
      return await getCall(context, String(event.call_id));
    case "call.started": {
      if (details.direction !== "inbound") {
        return null;
      }
      const call = await getCall(context, String(event.call_id));
      return call.inbound ? call : null;
    }
    case "call.voicemail": {
      if (!LEFT_MESSAGE.includes(String(details.action))) {
        return null;
      }
      const call = await getCall(context, String(event.call_id));
      return (call.voicemail as IDataObject | null)?.detected ? call : null;
    }
    case "sms.received":
      return await getInboundSms(
        context,
        String(event.conversation_id),
        String(event.data.message_id),
      );
    case "batch.completed": {
      const batch = await getBatch(context, String(event.batch_id));
      return verified || batch.status === "completed" ? batch : null;
    }
    default:
      return null;
  }
}

export class CallModalTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: "CallModal Trigger",
    name: "callModalTrigger",
    icon: { light: "file:../../icons/callmodal.svg", dark: "file:../../icons/callmodal.dark.svg" },
    group: ["trigger"],
    version: [1],
    subtitle: '={{$parameter["events"].join(", ")}}',
    description: "Starts the workflow when a CallModal event happens",
    defaults: { name: "CallModal Trigger" },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "callModalApi", required: true }],
    webhooks: [
      { name: "default", httpMethod: "POST", responseMode: "onReceived", path: "webhook" },
    ],
    properties: [
      {
        displayName: "Events",
        name: "events",
        type: "multiOptions",
        required: true,
        default: [],
        options: [
          {
            name: "Batch Completed",
            value: "batch.completed",
            description: "Every call of a batch has been placed or skipped",
          },
          {
            name: "Call Analyzed",
            value: "call.analysis_ready",
            description: "The summary, disposition or analysis of a call is ready",
          },
          {
            name: "Call Completed",
            value: "call.completed",
            description: "A call has ended and its post-call processing is finished",
          },
          {
            name: "Inbound Call Started",
            value: "call.started",
            description: "Someone called one of your numbers and the agent picked up",
          },
          {
            name: "SMS Received",
            value: "sms.received",
            description: "Someone texted one of your numbers",
          },
          {
            name: "Voicemail Left",
            value: "call.voicemail",
            description: "A call reached voicemail and the agent left its message",
          },
        ],
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const { endpointId } = this.getWorkflowStaticData("node");
        if (!endpointId) {
          return false;
        }
        const { data } = await callModalRequest<{ data: IDataObject[] }>(this, {
          path: "/v1/webhooks/endpoints",
        });
        const url = this.getNodeWebhookUrl("default");
        const events = [...(this.getNodeParameter("events") as string[])].sort();
        return data.some(
          (endpoint) =>
            endpoint.id === endpointId &&
            endpoint.url === url &&
            endpoint.enabled === true &&
            [...(endpoint.event_types as string[])].sort().join() === events.join(),
        );
      },

      async create(this: IHookFunctions): Promise<boolean> {
        const { data } = await callModalRequest<{ data: IDataObject }>(this, {
          method: "POST",
          path: "/v1/webhooks/endpoints",
          body: {
            url: this.getNodeWebhookUrl("default"),
            description: `n8n: ${this.getWorkflow().name ?? "workflow"}`.slice(0, 500),
            event_types: this.getNodeParameter("events") as string[],
          },
        });
        this.getWorkflowStaticData("node").endpointId = data.id;
        return true;
      },

      async delete(this: IHookFunctions): Promise<boolean> {
        const staticData = this.getWorkflowStaticData("node");
        if (staticData.endpointId) {
          await callModalRequest(this, {
            method: "DELETE",
            path: `/v1/webhooks/endpoints/${encodeURIComponent(String(staticData.endpointId))}`,
            allow: [404],
          });
          delete staticData.endpointId;
        }
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const { webhookSecret } = await this.getCredentials("callModalApi");
    const rawBody = this.getRequestObject().rawBody;
    if (webhookSecret) {
      const header = this.getHeaderData()["x-cm-signature"];
      const problem = signatureProblem(rawBody, header?.toString(), String(webhookSecret));
      if (problem) {
        this.logger.warn(`CallModal event refused: ${problem}`);
        this.getResponseObject().status(401).json({ error: problem });
        return { noWebhookResponse: true };
      }
    }

    const event = JSON.parse(rawBody.toString("utf8")) as CallModalEvent;
    const wanted = this.getNodeParameter("events", []) as string[];
    const staticData = this.getWorkflowStaticData("node");
    const seen = (staticData.eventIds ?? []) as string[];
    // The endpoint test (POST /v1/webhooks/endpoints/{id}/test) sends an event without a record.
    if (!wanted.includes(event.type) || event.data?.test === true || seen.includes(event.id)) {
      return { webhookResponse: { status: "ignored" } };
    }
    // A failed lookup answers with an error, so CallModal delivers the event again later.
    const record = await loadRecord(this, event, Boolean(webhookSecret));
    if (!record) {
      return { webhookResponse: { status: "ignored" } };
    }
    staticData.eventIds = [...seen, event.id].slice(-REMEMBERED_EVENTS);
    const output = {
      ...record,
      event_id: event.id,
      event_type: event.type,
      event_created_at: event.created_at,
    };
    return { workflowData: [this.helpers.returnJsonArray(output)] };
  }
}
