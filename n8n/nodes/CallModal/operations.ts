import { randomUUID } from "crypto";
import type { IDataObject, IExecuteFunctions } from "n8n-workflow";
import { NodeOperationError } from "n8n-workflow";
import { callModalRequest } from "../../shared/api";
import { getCall, withoutTranscript } from "../../shared/records";

type Operation = (context: IExecuteFunctions, itemIndex: number) => Promise<IDataObject[]>;

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "object" && Object.keys(value as object).length === 0)
  );
}

/** The object without its empty values, so that the API applies its own defaults. */
function compact(object: IDataObject): IDataObject {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => !isEmpty(value)));
}

/** A fixed collection of name/value rows as an object. */
function toObject(collection: unknown): IDataObject {
  const rows = ((collection as IDataObject | undefined)?.values ?? []) as IDataObject[];
  return Object.fromEntries(
    rows.filter(({ name }) => name).map(({ name, value }) => [name, value]),
  );
}

/**
 * The user's key, or one that stays the same when n8n retries this node for this item and differs for every other
 * run: the instance, execution, node, run (inside a loop) and item.
 */
function idempotencyKey(context: IExecuteFunctions, itemIndex: number, chosen: unknown): string {
  if (chosen) {
    return String(chosen);
  }
  const execution = context.getExecutionId();
  if (!execution) {
    return `n8n-${randomUUID()}`;
  }
  const run = context.getWorkflowDataProxy(itemIndex).$runIndex;
  const instance = context.getInstanceId().slice(0, 16);
  return ["n8n", instance, execution, context.getNode().id, run, itemIndex].join("-");
}

/** The task, pathway, persona or agent chosen in "Agent Runs". */
function runner(context: IExecuteFunctions, itemIndex: number, version: unknown): IDataObject {
  const kind = context.getNodeParameter("runner", itemIndex) as string;
  switch (kind) {
    case "pathway_id": {
      const label = String(version ?? "");
      return compact({
        pathway_id: context.getNodeParameter("pathwayId", itemIndex) as string,
        pathway_version: /^\d+$/.test(label) ? Number(label) : label,
      });
    }
    case "persona_id":
      return { persona_id: context.getNodeParameter("personaId", itemIndex) as string };
    case "agent_id":
      return { agent_id: context.getNodeParameter("agentId", itemIndex) as string };
    default:
      return { task: context.getNodeParameter("task", itemIndex) as string };
  }
}

/** The Send Call fields of the settings a single call and a batch share. */
function callSettings(fields: IDataObject): IDataObject {
  return compact({
    from: fields.from,
    voice: fields.voice,
    first_sentence: fields.firstSentence,
    max_duration: fields.maxDuration,
    record: fields.record,
    guard_rails: ((fields.guardRails ?? []) as string[]).map((type) => ({ type })),
    voicemail: compact({ action: fields.voicemailAction, message: fields.voicemailMessage }),
    analysis_schema: toObject(fields.analysisSchema),
  });
}

const sendCall: Operation = async (context, itemIndex) => {
  const fields = context.getNodeParameter("additionalFields", itemIndex, {}) as IDataObject;
  const body = {
    phone_number: context.getNodeParameter("phoneNumber", itemIndex) as string,
    ...runner(context, itemIndex, fields.pathwayVersion),
    ...callSettings(fields),
    ...compact({
      language: fields.language,
      wait_for_greeting: fields.waitForGreeting,
      transfer_phone_number: fields.transferPhoneNumber,
      start_time: fields.startTime,
      timezone: fields.timezone,
      external_id: fields.externalId,
      request_data: toObject(context.getNodeParameter("requestData", itemIndex, {})),
      metadata: toObject(fields.metadata),
      summary_prompt: fields.summaryPrompt,
      dispositions: fields.dispositions,
      memory_enabled: fields.memoryEnabled,
      test_mode: fields.testMode,
    }),
  };
  return [
    await callModalRequest(context, {
      method: "POST",
      path: "/v1/calls",
      body,
      itemIndex,
      idempotencyKey: idempotencyKey(context, itemIndex, fields.idempotencyKey),
    }),
  ];
};

const callPath = (context: IExecuteFunctions, itemIndex: number) =>
  `/v1/calls/${encodeURIComponent(context.getNodeParameter("callId", itemIndex) as string)}`;

const stopCall: Operation = async (context, itemIndex) => {
  const path = `${callPath(context, itemIndex)}/stop`;
  const answer = await callModalRequest(context, { method: "POST", path, itemIndex });
  return [{ call_id: context.getNodeParameter("callId", itemIndex) as string, ...answer }];
};

const getOneCall: Operation = async (context, itemIndex) => [
  await getCall(context, context.getNodeParameter("callId", itemIndex) as string),
];

const getTranscript: Operation = async (context, itemIndex) => {
  const path = `${callPath(context, itemIndex)}/transcript`;
  return [await callModalRequest(context, { path, itemIndex })];
};

const findCalls: Operation = async (context, itemIndex) => {
  const side = context.getNodeParameter("side", itemIndex) as string;
  const phoneNumber = context.getNodeParameter("searchPhoneNumber", itemIndex) as string;
  const returnAll = context.getNodeParameter("returnAll", itemIndex) as boolean;
  const limit = returnAll
    ? Number.POSITIVE_INFINITY
    : (context.getNodeParameter("limit", itemIndex) as number);
  const calls: IDataObject[] = [];
  let cursor: string | null = null;
  do {
    const page: { calls: IDataObject[]; next_cursor: string | null } = await callModalRequest(
      context,
      {
        path: "/v1/calls",
        itemIndex,
        qs: {
          [side]: phoneNumber,
          limit: Math.min(limit - calls.length, 100),
          ...(cursor && { cursor }),
        },
      },
    );
    calls.push(...page.calls);
    cursor = page.next_cursor;
  } while (cursor && calls.length < limit);
  return calls.map(withoutTranscript);
};

const sendSms: Operation = async (context, itemIndex) => {
  const fields = context.getNodeParameter("additionalFields", itemIndex, {}) as IDataObject;
  const media = (fields.mediaUrls ?? []) as string[];
  const { data } = await callModalRequest<{ data: IDataObject }>(context, {
    method: "POST",
    path: "/v1/sms/send",
    itemIndex,
    idempotencyKey: idempotencyKey(context, itemIndex, fields.idempotencyKey),
    body: {
      user_number: context.getNodeParameter("userNumber", itemIndex) as string,
      agent_number: context.getNodeParameter("agentNumber", itemIndex) as string,
      agent_message: context.getNodeParameter("message", itemIndex) as string,
      ...compact({
        objective: fields.objective,
        pathway_id: fields.pathwayId,
        media_urls: media,
        channel: media.length > 0 ? "mms" : undefined,
        new_conversation: fields.newConversation,
        request_data: toObject(fields.requestData),
        metadata: toObject(fields.metadata),
      }),
    },
  });
  return [data];
};

const addToDnc: Operation = async (context, itemIndex) => {
  const fields = context.getNodeParameter("additionalFields", itemIndex, {}) as IDataObject;
  const phoneNumber = context.getNodeParameter("dncPhoneNumber", itemIndex) as string;
  const created = await callModalRequest<{ data: IDataObject } | null>(context, {
    method: "POST",
    path: "/v1/dnc",
    itemIndex,
    idempotencyKey: idempotencyKey(context, itemIndex, fields.idempotencyKey),
    body: {
      phone_number: phoneNumber,
      ...compact({ reason: fields.reason, expires_at: fields.expiresAt }),
    },
    allow: [409],
  });
  if (created) {
    return [{ ...created.data, already_listed: false }];
  }
  // 409: the number is listed already. Return the entry that is there, with its own expiry.
  const { data } = await callModalRequest<{ data: IDataObject[] }>(context, {
    path: "/v1/dnc",
    qs: { phone: phoneNumber, limit: 1 },
    itemIndex,
  });
  if (data.length === 0) {
    throw new NodeOperationError(context.getNode(), "The number could not be added. Try again.", {
      itemIndex,
    });
  }
  return [{ ...data[0], already_listed: true }];
};

const upsertMemory: Operation = async (context, itemIndex) => {
  const fields = context.getNodeParameter("additionalFields", itemIndex, {}) as IDataObject;
  const key = idempotencyKey(context, itemIndex, fields.idempotencyKey).slice(0, 240);
  const post = async (path: string, body: IDataObject, part: string) =>
    (
      await callModalRequest<{ data: IDataObject }>(context, {
        method: "POST",
        path,
        body,
        itemIndex,
        idempotencyKey: `${key}:${part}`,
      })
    ).data;
  const identifier = context.getNodeParameter("identifier", itemIndex) as string;
  let memory = await post(
    "/v1/memory",
    {
      [identifier]: context.getNodeParameter("identifierValue", itemIndex) as string,
      ...compact({ name: fields.name, persona_id: fields.personaId }),
    },
    "memory",
  );
  const path = `/v1/memory/${encodeURIComponent(String(memory.id))}`;
  const facts = toObject(context.getNodeParameter("facts", itemIndex, {}));
  if (!isEmpty(facts)) {
    memory = await post(`${path}/facts`, { set: facts }, "facts");
  }
  if (!isEmpty(fields.openItems)) {
    const add = (fields.openItems as string[]).map((text) => ({ text }));
    memory = await post(`${path}/open_items`, { add }, "open_items");
  }
  if (fields.summary) {
    memory = await post(`${path}/summary`, { summary: fields.summary }, "summary");
  }
  return [memory];
};

/** One batch from all input items: rows are read per item, everything else from the first one. */
export async function createBatch(
  context: IExecuteFunctions,
  itemCount: number,
): Promise<IDataObject> {
  const fields = context.getNodeParameter("additionalFields", 0, {}) as IDataObject;
  const { windows, ...schedule } = context.getNodeParameter("schedule", 0, {}) as IDataObject;
  const rules = compact({
    ...schedule,
    windows: ((windows as IDataObject | undefined)?.values ?? []) as IDataObject[],
  });
  const rows = Array.from({ length: itemCount }, (_, index) => ({
    phone_number: context.getNodeParameter("rowPhoneNumber", index) as string,
    ...compact({
      request_data: toObject(context.getNodeParameter("rowRequestData", index, {})),
    }),
  }));
  return await callModalRequest(context, {
    method: "POST",
    path: "/v2/batches/create",
    idempotencyKey: idempotencyKey(context, 0, fields.idempotencyKey),
    body: {
      ...compact({
        label: fields.label,
        schedule: rules,
        dedupe: fields.dedupe,
        test_mode: fields.testMode,
      }),
      global: {
        ...runner(context, 0, fields.pathwayVersion),
        ...callSettings(fields),
        consent_attestation: context.getNodeParameter("consentAttestation", 0) as boolean,
      },
      call_objects: rows,
    },
  });
}

/** The operations that run once per input item, by `resource:operation`. */
export const itemOperations: Readonly<Record<string, Operation>> = {
  "call:send": sendCall,
  "call:stop": stopCall,
  "call:get": getOneCall,
  "call:getAll": findCalls,
  "call:getTranscript": getTranscript,
  "sms:send": sendSms,
  "doNotCall:add": addToDnc,
  "memory:upsert": upsertMemory,
};
