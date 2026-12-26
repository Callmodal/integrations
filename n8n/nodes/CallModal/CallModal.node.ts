import type {
  IDataObject,
  IExecuteFunctions,
  ILoadOptionsFunctions,
  INodeExecutionData,
  INodePropertyOptions,
  INodeType,
  INodeTypeDescription,
} from "n8n-workflow";
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from "n8n-workflow";
import { callModalRequest } from "../../shared/api";
import { createBatch, itemOperations } from "./operations";
import { properties } from "./properties";

export class CallModal implements INodeType {
  description: INodeTypeDescription = {
    displayName: "CallModal",
    name: "callModal",
    icon: { light: "file:../../icons/callmodal.svg", dark: "file:../../icons/callmodal.dark.svg" },
    group: ["output"],
    version: [1],
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: "Place AI phone calls, send texts and run call batches with CallModal",
    defaults: { name: "CallModal" },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [{ name: "callModalApi", required: true }],
    properties,
  };

  methods = {
    loadOptions: {
      async getPathways(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const options: INodePropertyOptions[] = [];
        let cursor: string | null = null;
        do {
          const page: { pathways: IDataObject[]; next_cursor: string | null } =
            await callModalRequest(this, {
              path: "/v1/pathway",
              qs: { limit: 100, ...(cursor && { cursor }) },
            });
          for (const { name, pathway_id } of page.pathways) {
            options.push({ name: String(name), value: String(pathway_id) });
          }
          cursor = page.next_cursor;
        } while (cursor);
        return options;
      },

      async getNumbers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const { inbound_numbers } = await callModalRequest<{ inbound_numbers: IDataObject[] }>(
          this,
          { path: "/v1/inbound", qs: { limit: 1000 } },
        );
        return inbound_numbers.map(({ phone_number, label }) => ({
          name: label ? `${label} (${phone_number})` : String(phone_number),
          value: String(phone_number),
        }));
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const resource = this.getNodeParameter("resource", 0) as string;
    const operation = this.getNodeParameter("operation", 0) as string;
    const results: INodeExecutionData[] = [];

    if (resource === "batch") {
      const pairedItem = items.map((_, item) => ({ item }));
      try {
        results.push({ json: await createBatch(this, items.length), pairedItem });
      } catch (error) {
        if (!this.continueOnFail()) {
          throw asNodeError(this, error, 0);
        }
        results.push({ json: { error: error.message }, pairedItem });
      }
      return [results];
    }

    const run = itemOperations[`${resource}:${operation}`];
    if (!run) {
      throw new NodeOperationError(this.getNode(), `Unknown operation: ${resource} ${operation}`);
    }
    for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
      try {
        const records = await run(this, itemIndex);
        results.push(...records.map((json) => ({ json, pairedItem: { item: itemIndex } })));
      } catch (error) {
        if (!this.continueOnFail()) {
          throw asNodeError(this, error, itemIndex);
        }
        results.push({ json: { error: error.message }, pairedItem: { item: itemIndex } });
      }
    }
    return [results];
  }
}

function asNodeError(
  context: IExecuteFunctions,
  error: Error,
  itemIndex: number,
): NodeApiError | NodeOperationError {
  return error instanceof NodeApiError || error instanceof NodeOperationError
    ? error
    : new NodeOperationError(context.getNode(), error, { itemIndex });
}
