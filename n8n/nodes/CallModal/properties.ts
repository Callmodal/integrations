import type { INodeProperties } from "n8n-workflow";
import {
  callSettings,
  CONSENT_CALLS,
  CONSENT_SMS,
  idempotencyKey,
  keyValues,
  runnerFields,
} from "./fields";

const show = (resource: string, ...operation: string[]) => ({
  show: { resource: [resource], operation },
});

const byDisplayName = (a: INodeProperties, b: INodeProperties) =>
  a.displayName.localeCompare(b.displayName);

const operations: INodeProperties[] = [
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["batch"] } },
    options: [
      {
        name: "Create",
        value: "create",
        description: "Call every input item with the same agent, with pacing and calling hours",
        action: "Create a batch",
      },
    ],
    default: "create",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["call"] } },
    options: [
      { name: "Get", value: "get", description: "Get one call by its ID", action: "Get a call" },
      {
        name: "Get Many",
        value: "getAll",
        description: "Find calls to or from a phone number",
        action: "Get many calls",
      },
      {
        name: "Get Transcript",
        value: "getTranscript",
        description: "Get the transcript of a call",
        action: "Get the transcript of a call",
      },
      {
        name: "Send",
        value: "send",
        description: "Place a call by an AI agent, now or later",
        action: "Send a call",
      },
      {
        name: "Stop",
        value: "stop",
        description: "Cancel a call that is not answered yet, or hang up a call in progress",
        action: "Stop a call",
      },
    ],
    default: "send",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["memory"] } },
    options: [
      {
        name: "Create or Update",
        value: "upsert",
        description: "Create a new record, or update the current one if it already exists (upsert)",
        action: "Create or update a contact memory",
      },
    ],
    default: "upsert",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["doNotCall"] } },
    options: [
      {
        name: "Add",
        value: "add",
        description: "Stop your organization from calling or texting a number",
        action: "Add a number to the do not call list",
      },
    ],
    default: "add",
  },
  {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: ["sms"] } },
    options: [
      {
        name: "Send",
        value: "send",
        description: "Send a text from one of your numbers",
        action: "Send an SMS",
      },
    ],
    default: "send",
  },
];

const callFields: INodeProperties[] = [
  {
    displayName: CONSENT_CALLS,
    name: "callConsentNotice",
    type: "notice",
    default: "",
    displayOptions: show("call", "send"),
  },
  {
    displayName: "Phone Number",
    name: "phoneNumber",
    type: "string",
    required: true,
    default: "",
    placeholder: "+14155550123",
    description: "The number to call. Call only people who agreed to be called.",
    displayOptions: show("call", "send"),
  },
  ...runnerFields("call", "send", ["task", "pathway_id", "persona_id", "agent_id"]),
  keyValuesFor(
    "Variables",
    "requestData",
    "Values the agent can use as {{name}} in the task, first sentence or pathway",
    "call",
    "send",
  ),
  {
    displayName: "Additional Fields",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Field",
    default: {},
    displayOptions: show("call", "send"),
    options: [
      ...callSettings,
      {
        displayName: "Dispositions",
        name: "dispositions",
        type: "string",
        typeOptions: { multipleValues: true },
        default: [],
        description: "Tags to choose from after the call, in capitals, such as INTERESTED",
      } as INodeProperties,
      {
        displayName: "External ID",
        name: "externalId",
        type: "string",
        default: "",
        description: "Your own ID for this call, up to 256 characters",
      } as INodeProperties,
      {
        displayName: "Language",
        name: "language",
        type: "string",
        default: "",
        placeholder: "e.g. es",
      } as INodeProperties,
      keyValues("Metadata", "metadata", "Returned with the call. The agent never sees it."),
      {
        displayName: "Start Time",
        name: "startTime",
        type: "dateTime",
        default: "",
        description: "When to call, at most 90 days ahead. Empty calls now.",
      } as INodeProperties,
      {
        displayName: "Summary Instructions",
        name: "summaryPrompt",
        type: "string",
        default: "",
      } as INodeProperties,
      {
        displayName: "Time Zone",
        name: "timezone",
        type: "string",
        default: "",
        placeholder: "e.g. America/New_York",
        description: "Used for calling windows and for a start time without an offset",
      } as INodeProperties,
      {
        displayName: "Transfer Number",
        name: "transferPhoneNumber",
        type: "string",
        default: "",
        description: "Where a task agent may transfer the call",
      } as INodeProperties,
      {
        displayName: "Use Contact Memory",
        name: "memoryEnabled",
        type: "boolean",
        default: false,
        description:
          "Whether to load what CallModal remembers about this person and update it after the call",
      } as INodeProperties,
      {
        displayName: "Wait for a Greeting",
        name: "waitForGreeting",
        type: "boolean",
        default: false,
        description: "Whether to stay silent until the person speaks",
      } as INodeProperties,
    ].sort(byDisplayName),
  },
  {
    displayName: "Call ID",
    name: "callId",
    type: "string",
    required: true,
    default: "",
    displayOptions: show("call", "get", "getTranscript", "stop"),
  },
  {
    displayName: "Phone Number",
    name: "searchPhoneNumber",
    type: "string",
    required: true,
    default: "",
    placeholder: "+14155550123",
    displayOptions: show("call", "getAll"),
  },
  {
    displayName: "Match",
    name: "side",
    type: "options",
    default: "to_number",
    options: [
      { name: "Calls From the Number", value: "from_number" },
      { name: "Calls to the Number", value: "to_number" },
    ],
    displayOptions: show("call", "getAll"),
  },
  {
    displayName: "Return All",
    name: "returnAll",
    type: "boolean",
    default: false,
    description: "Whether to return all results or only up to a given limit",
    displayOptions: show("call", "getAll"),
  },
  {
    displayName: "Limit",
    name: "limit",
    type: "number",
    typeOptions: { minValue: 1 },
    default: 50,
    description: "Max number of results to return",
    displayOptions: { show: { resource: ["call"], operation: ["getAll"], returnAll: [false] } },
  },
];

/** `keyValues` shown for one operation. */
function keyValuesFor(
  displayName: string,
  name: string,
  description: string,
  resource: string,
  operation: string,
): INodeProperties {
  return {
    ...keyValues(displayName, name, description),
    displayOptions: show(resource, operation),
  };
}

const batchFields: INodeProperties[] = [
  {
    displayName: `All input items become one batch: each item is one call. ${CONSENT_CALLS}`,
    name: "batchConsentNotice",
    type: "notice",
    default: "",
    displayOptions: show("batch", "create"),
  },
  {
    displayName: "Everyone in This Batch Agreed to Be Called",
    name: "consentAttestation",
    type: "boolean",
    required: true,
    default: false,
    description:
      "Whether you state that every person in the batch gave the consent the law requires. CallModal refuses the batch otherwise, unless your organization turned this check off.",
    displayOptions: show("batch", "create"),
  },
  {
    displayName: "Phone Number",
    name: "rowPhoneNumber",
    type: "string",
    required: true,
    default: "",
    placeholder: "={{ $json.phone }}",
    description: "The number to call for each input item, usually an expression",
    displayOptions: show("batch", "create"),
  },
  keyValuesFor(
    "Variables of Each Call",
    "rowRequestData",
    "Values for each input item, usually expressions, used as {{name}} by the agent",
    "batch",
    "create",
  ),
  ...runnerFields("batch", "create", ["task", "pathway_id"]),
  {
    displayName: "Call Settings",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Setting",
    default: {},
    displayOptions: show("batch", "create"),
    options: [
      ...callSettings,
      {
        displayName: "Label",
        name: "label",
        type: "string",
        default: "",
        description: "A name for the batch",
      } as INodeProperties,
      {
        displayName: "Skip Repeated Numbers",
        name: "dedupe",
        type: "boolean",
        default: true,
        description: "Whether to call a number that appears twice only once",
      } as INodeProperties,
    ].sort(byDisplayName),
  },
  {
    displayName: "Schedule",
    name: "schedule",
    type: "collection",
    placeholder: "Add Rule",
    default: {},
    description:
      "Without calling windows, calls go out every day from 08:00 to 21:00 in each person's local time",
    displayOptions: show("batch", "create"),
    options: [
      {
        displayName: "Calling Windows",
        name: "windows",
        type: "fixedCollection",
        typeOptions: { multipleValues: true },
        placeholder: "Add Window",
        default: {},
        description: "When calls may be placed. Stricter state rules apply on top.",
        options: [
          {
            displayName: "Values",
            name: "values",
            values: [
              {
                displayName: "Days",
                name: "days",
                type: "multiOptions",
                default: ["mon", "tue", "wed", "thu", "fri"],
                options: [
                  { name: "Friday", value: "fri" },
                  { name: "Monday", value: "mon" },
                  { name: "Saturday", value: "sat" },
                  { name: "Sunday", value: "sun" },
                  { name: "Thursday", value: "thu" },
                  { name: "Tuesday", value: "tue" },
                  { name: "Wednesday", value: "wed" },
                ],
              },
              { displayName: "End", name: "end", type: "string", default: "19:00" },
              { displayName: "Start", name: "start", type: "string", default: "09:00" },
            ],
          },
        ],
      },
      {
        displayName: "Calls at Once",
        name: "max_concurrency",
        type: "number",
        typeOptions: { minValue: 1 },
        default: 10,
      },
      {
        displayName: "Calls per Minute",
        name: "calls_per_minute",
        type: "number",
        typeOptions: { minValue: 1, maxValue: 6000 },
        default: 60,
      },
      {
        displayName: "Clock of the Windows",
        name: "timezone_mode",
        type: "options",
        default: "callee",
        options: [
          { name: "Each Person's Local Time", value: "callee" },
          { name: "The Time Zone Below", value: "fixed" },
        ],
      },
      {
        displayName: "Skip US Federal Holidays",
        name: "respect_holidays",
        type: "boolean",
        default: true,
      },
      { displayName: "Start At", name: "start_at", type: "dateTime", default: "" },
      {
        displayName: "Stop At",
        name: "end_at",
        type: "dateTime",
        default: "",
        description: "No new calls are placed after this time",
      },
      {
        displayName: "Time Zone",
        name: "timezone",
        type: "string",
        default: "",
        placeholder: "e.g. America/New_York",
        description:
          "Required for a fixed clock; otherwise used for numbers whose time zone is unknown",
      },
    ],
  },
];

const smsFields: INodeProperties[] = [
  {
    displayName: CONSENT_SMS,
    name: "smsConsentNotice",
    type: "notice",
    default: "",
    displayOptions: show("sms", "send"),
  },
  {
    displayName: "To Number",
    name: "userNumber",
    type: "string",
    required: true,
    default: "",
    placeholder: "+14155550123",
    displayOptions: show("sms", "send"),
  },
  {
    displayName: "From Number Name or ID",
    name: "agentNumber",
    type: "options",
    typeOptions: { loadOptionsMethod: "getNumbers" },
    required: true,
    default: "",
    description:
      'One of your numbers that can text. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
    displayOptions: show("sms", "send"),
  },
  {
    displayName: "Message",
    name: "message",
    type: "string",
    typeOptions: { rows: 3 },
    required: true,
    default: "",
    description: "Up to 1,600 characters",
    displayOptions: show("sms", "send"),
  },
  {
    displayName: "Additional Fields",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Field",
    default: {},
    displayOptions: show("sms", "send"),
    options: [
      idempotencyKey,
      {
        displayName: "Media URLs",
        name: "mediaUrls",
        type: "string",
        typeOptions: { multipleValues: true },
        default: [],
        description: "Up to 10 public links. Adding any sends an MMS.",
      },
      keyValues("Metadata", "metadata", "Stored on the conversation"),
      {
        displayName: "Reply Instructions",
        name: "objective",
        type: "string",
        default: "",
        description:
          "How the agent should answer replies. Use this or a pathway. With neither, the number's own SMS settings decide.",
      },
      {
        displayName: "Reply Pathway Name or ID",
        name: "pathwayId",
        type: "options",
        typeOptions: { loadOptionsMethod: "getPathways" },
        default: "",
        description:
          'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      },
      {
        displayName: "Start a New Conversation",
        name: "newConversation",
        type: "boolean",
        default: false,
        description: "Whether to close the open conversation with this person first",
      },
      keyValues("Variables", "requestData", "Values the agent can use as {{name}}"),
    ],
  },
];

const doNotCallFields: INodeProperties[] = [
  {
    displayName: "Phone Number",
    name: "dncPhoneNumber",
    type: "string",
    required: true,
    default: "",
    placeholder: "+14155550123",
    description: "In E.164 form, or 10 digits for a US number",
    displayOptions: show("doNotCall", "add"),
  },
  {
    displayName: "Additional Fields",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Field",
    default: {},
    displayOptions: show("doNotCall", "add"),
    options: [
      {
        displayName: "Expires At",
        name: "expiresAt",
        type: "dateTime",
        default: "",
        description:
          "Empty blocks the number for good. A number that is already listed keeps its existing entry and expiry.",
      },
      idempotencyKey,
      {
        displayName: "Reason",
        name: "reason",
        type: "string",
        default: "",
        description: "Up to 500 characters",
      },
    ],
  },
];

const memoryFields: INodeProperties[] = [
  {
    displayName: "Find Contact By",
    name: "identifier",
    type: "options",
    default: "phone_number",
    options: [
      { name: "Email", value: "email" },
      { name: "External ID", value: "external_id" },
      { name: "Phone Number", value: "phone_number" },
    ],
    description: "The contact is created when it does not exist",
    displayOptions: show("memory", "upsert"),
  },
  {
    displayName: "Value",
    name: "identifierValue",
    type: "string",
    required: true,
    default: "",
    displayOptions: show("memory", "upsert"),
  },
  keyValuesFor(
    "Facts",
    "facts",
    "An existing fact with the same name is replaced. Agents use memory only on calls where it is turned on.",
    "memory",
    "upsert",
  ),
  {
    displayName: "Additional Fields",
    name: "additionalFields",
    type: "collection",
    placeholder: "Add Field",
    default: {},
    displayOptions: show("memory", "upsert"),
    options: [
      idempotencyKey,
      {
        displayName: "Name",
        name: "name",
        type: "string",
        default: "",
        description: "Stored only when the contact has no name yet",
      },
      {
        displayName: "Open Items",
        name: "openItems",
        type: "string",
        typeOptions: { multipleValues: true },
        default: [],
        description: "Promised follow-ups to add",
      },
      {
        displayName: "Persona ID",
        name: "personaId",
        type: "string",
        default: "",
        description: "Empty uses the memory shared by all agents",
      },
      {
        displayName: "Summary",
        name: "summary",
        type: "string",
        default: "",
        description: "Replaces the whole summary, cut to 120 words",
      },
    ],
  },
];

export const properties: INodeProperties[] = [
  {
    displayName: "Resource",
    name: "resource",
    type: "options",
    noDataExpression: true,
    options: [
      { name: "Batch", value: "batch" },
      { name: "Call", value: "call" },
      { name: "Contact Memory", value: "memory" },
      { name: "Do Not Call List", value: "doNotCall" },
      { name: "SMS", value: "sms" },
    ],
    default: "call",
  },
  ...operations,
  ...callFields,
  ...batchFields,
  ...smsFields,
  ...doNotCallFields,
  ...memoryFields,
];
