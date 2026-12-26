import type {
  IDataObject,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
  IPollFunctions,
} from "n8n-workflow";
import { NodeConnectionTypes } from "n8n-workflow";
import { callModalRequest } from "../../shared/api";
import { batchRecord, withoutTranscript } from "../../shared/records";

const PAGE_SIZE = 100;
/** Ids remembered between polls. Larger than a page, so a record cannot leave the memory while it is still listed. */
const REMEMBERED_IDS = 1000;

export class CallModalPollingTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: "CallModal Polling Trigger",
    name: "callModalPollingTrigger",
    icon: { light: "file:../../icons/callmodal.svg", dark: "file:../../icons/callmodal.dark.svg" },
    group: ["trigger"],
    version: [1],
    subtitle: '={{$parameter["event"]}}',
    description:
      "Checks CallModal on a schedule, for n8n instances that CallModal cannot reach with a webhook",
    defaults: { name: "CallModal Polling Trigger" },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "callModalApi", required: true }],
    polling: true,
    properties: [
      {
        displayName: "Event",
        name: "event",
        type: "options",
        default: "callCompleted",
        options: [
          {
            name: "Batch Completed",
            value: "batchCompleted",
            description: "Looks at the 100 newest batches",
          },
          {
            name: "Call Completed",
            value: "callCompleted",
            description: "Looks at the 100 newest completed calls",
          },
        ],
      },
    ],
  };

  async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
    const event = this.getNodeParameter("event") as string;
    let records: IDataObject[];
    let idKey: string;
    if (event === "batchCompleted") {
      idKey = "batch_id";
      const { batches } = await callModalRequest<{ batches: IDataObject[] }>(this, {
        path: "/v2/batches/list",
        qs: { take: PAGE_SIZE },
      });
      records = batches.filter((batch) => batch.status === "completed").map(batchRecord);
    } else {
      idKey = "call_id";
      const { calls } = await callModalRequest<{ calls: IDataObject[] }>(this, {
        path: "/v1/calls",
        qs: { completed: true, limit: PAGE_SIZE },
      });
      records = calls.map(withoutTranscript);
    }

    if (this.getMode() === "manual") {
      return records.length > 0 ? [this.helpers.returnJsonArray(records.slice(0, 1))] : null;
    }
    const staticData = this.getWorkflowStaticData("node");
    const firstPoll = staticData.event !== event;
    const seen = firstPoll ? [] : ((staticData.seenIds ?? []) as string[]);
    const fresh = records.filter((record) => !seen.includes(String(record[idKey])));
    staticData.event = event;
    staticData.seenIds = [...seen, ...fresh.map((record) => String(record[idKey]))].slice(
      -REMEMBERED_IDS,
    );
    // The first poll after activation only remembers what is already there.
    if (firstPoll || fresh.length === 0) {
      return null;
    }
    return [this.helpers.returnJsonArray(fresh.reverse())];
  }
}
