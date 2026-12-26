import type { IDataObject } from "n8n-workflow";
import { NodeOperationError } from "n8n-workflow";
import type { CallModalContext } from "./api";
import { callModalRequest } from "./api";

const MESSAGE_PAGES = 10;

/**
 * A Call Object without its transcript fields. Records read back from the API leave transcripts out so that an
 * organization in HIPAA mode, whose webhooks carry none, does not get them here either; the Get Transcript operation
 * returns them when a workflow asks for them.
 */
export function withoutTranscript(call: IDataObject): IDataObject {
  const record = { ...call };
  delete record.transcripts;
  delete record.concatenated_transcript;
  delete record.pathway_logs;
  return record;
}

export async function getCall(context: CallModalContext, callId: string): Promise<IDataObject> {
  return withoutTranscript(
    await callModalRequest(context, { path: `/v1/calls/${encodeURIComponent(callId)}` }),
  );
}

export function smsRecord(conversation: IDataObject, message: IDataObject): IDataObject {
  return {
    message_id: message.id,
    conversation_id: conversation.id,
    from: conversation.user_number,
    to: conversation.agent_number,
    body: message.body,
    media_urls: message.media_urls ?? [],
    channel: conversation.channel,
    received_at: message.created_at,
    metadata: conversation.metadata,
  };
}

/** The text a `sms.received` event announces. The event has ids only, and messages are listed oldest first. */
export async function getInboundSms(
  context: CallModalContext,
  conversationId: string,
  messageId: string,
): Promise<IDataObject> {
  const path = `/v1/sms/conversations/${encodeURIComponent(conversationId)}`;
  const { data: conversation } = await callModalRequest<{ data: IDataObject }>(context, { path });
  let cursor: string | null = null;
  for (let page = 0; page < MESSAGE_PAGES; page += 1) {
    const answer: { data: IDataObject[]; pagination: { next_cursor: string | null } } =
      await callModalRequest(context, {
        path: `${path}/messages`,
        qs: { limit: 100, ...(cursor && { cursor }) },
      });
    const message = answer.data.find((item) => item.id === messageId);
    if (message) {
      return smsRecord(conversation, message);
    }
    cursor = answer.pagination.next_cursor;
    if (!cursor) {
      break;
    }
  }
  const last = conversation.last_message as IDataObject | null;
  if (last?.id === messageId) {
    return smsRecord(conversation, last);
  }
  throw new NodeOperationError(
    context.getNode(),
    `The text ${messageId} was not found in conversation ${conversationId}.`,
  );
}

/** A batch without its settings and call analysis. */
export function batchRecord(batch: IDataObject): IDataObject {
  const record = { ...batch };
  for (const key of ["global", "schedule", "status_webhook", "analysis"]) {
    delete record[key];
  }
  return record;
}

export async function getBatch(context: CallModalContext, batchId: string): Promise<IDataObject> {
  return batchRecord(
    await callModalRequest(context, { path: `/v2/batches/${encodeURIComponent(batchId)}` }),
  );
}
