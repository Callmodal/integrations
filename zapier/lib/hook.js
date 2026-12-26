"use strict";
const { callApi } = require("./client");
const { signatureProblem } = require("./signature");

/** A header of the incoming webhook: Zapier sends them as `Http-X-Cm-Signature`. */
function header(request, name) {
  const wanted = name.toLowerCase();
  const entry = Object.entries(request?.headers ?? {}).find(
    ([key]) => key.toLowerCase().replace(/^http-/, "") === wanted,
  );
  return entry?.[1];
}

/** The envelope of the incoming webhook, once its signature checks out (when the connection has the secret). */
function readEvent(z, bundle) {
  const rawBody = bundle.rawRequest?.content ?? "";
  const secret = bundle.authData.webhookSecret;
  if (secret) {
    const problem = signatureProblem(rawBody, header(bundle.rawRequest, "X-CM-Signature"), secret);
    if (problem) {
      throw new z.errors.Error(problem, "WEBHOOK_SIGNATURE_INVALID", 400);
    }
  }
  return { event: z.JSON.parse(rawBody), verified: Boolean(secret) };
}

/**
 * A REST Hook trigger for one CallModal event type: an org webhook endpoint per Zap.
 *
 * @param {{key: string, noun: string, label: string, description: string, eventType: string, sample: object,
 *   outputFields?: object[],
 *   load: (z: any, bundle: any, event: any, verified: boolean) => Promise<object | null>,
 *   list: (z: any, bundle: any) => Promise<object[]>}} definition
 *   `load` turns an event into the trigger's record, or `null` when the event is not one this trigger reports.
 */
function hookTrigger(definition) {
  const perform = async (z, bundle) => {
    const { event, verified } = readEvent(z, bundle);
    // The endpoint test (POST /v1/webhooks/endpoints/{id}/test) sends an event without a record.
    if (event.type !== definition.eventType || event.data?.test === true) {
      return [];
    }
    const record = await definition.load(z, bundle, event, verified);
    return record
      ? [
          {
            ...record,
            event_id: event.id,
            event_type: event.type,
            event_created_at: event.created_at,
          },
        ]
      : [];
  };

  const performSubscribe = async (z, bundle) => {
    const { data } = await callApi(z, bundle, {
      method: "POST",
      path: "/v1/webhooks/endpoints",
      body: {
        url: bundle.targetUrl,
        description: `Zapier: ${definition.label}`,
        event_types: [definition.eventType],
      },
    });
    return { id: data.id };
  };

  const performUnsubscribe = async (z, bundle) => {
    const id = encodeURIComponent(bundle.subscribeData.id);
    await callApi(z, bundle, {
      method: "DELETE",
      path: `/v1/webhooks/endpoints/${id}`,
      allow: [404],
    });
    return { id: bundle.subscribeData.id };
  };

  const performList = async (z, bundle) => {
    const records = await definition.list(z, bundle);
    return records.map((record) => ({
      ...record,
      event_id: definition.sample.event_id,
      event_type: definition.eventType,
      event_created_at: definition.sample.event_created_at,
    }));
  };

  return {
    key: definition.key,
    noun: definition.noun,
    display: { label: definition.label, description: definition.description },
    operation: {
      type: "hook",
      perform,
      performSubscribe,
      performUnsubscribe,
      performList,
      sample: definition.sample,
      ...(definition.outputFields && { outputFields: definition.outputFields }),
    },
  };
}

module.exports = { hookTrigger };
