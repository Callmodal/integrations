import type { INodeProperties, INodePropertyOptions } from "n8n-workflow";

/** Parameters that several operations share. */

export const CONSENT_CALLS =
  "You are responsible for consent. Calls with an AI voice to consumers need the person's prior express consent (written consent for marketing), and other telemarketing and recording laws may apply. CallModal refuses numbers on your do-not-call list; it checks single calls against calling hours only when your organization turned that on.";

export const CONSENT_SMS =
  "You are responsible for consent. Text only people who agreed to receive messages from you. Numbers on your do-not-call list, including people who replied STOP, are refused. US numbers need an active 10DLC campaign or toll-free verification.";

export const idempotencyKey: INodeProperties = {
  displayName: "Idempotency Key",
  name: "idempotencyKey",
  type: "string",
  default: "",
  description:
    "A value unique to this event, such as a record ID. Within 24 hours, the same key and input return the first result instead of doing it twice. Empty uses the execution, node and item, which protects this node's own retries.",
};

export function keyValues(displayName: string, name: string, description: string): INodeProperties {
  return {
    displayName,
    name,
    type: "fixedCollection",
    typeOptions: { multipleValues: true },
    placeholder: "Add Value",
    default: {},
    description,
    options: [
      {
        displayName: "Values",
        name: "values",
        values: [
          { displayName: "Name", name: "name", type: "string", default: "" },
          { displayName: "Value", name: "value", type: "string", default: "" },
        ],
      },
    ],
  };
}

export const guardRails: INodeProperties = {
  displayName: "Compliance Guard Rails",
  name: "guardRails",
  type: "multiOptions",
  default: [],
  description:
    "Added on top of your organization's default guard rails. Which disclosures the law requires for your calls is for you to decide.",
  options: [
    {
      name: "AI Disclosure",
      value: "tcpa:ai_disclosure",
      description: "Say early in the call that this is an AI assistant",
    },
    {
      name: "Opt Out",
      value: "tcpa:opt_out",
      description: "Act when the person asks not to be contacted",
    },
    {
      name: "Recording Disclosure",
      value: "tcpa:recording_disclosure",
      description: "Say that the call may be recorded",
    },
    {
      name: "Self Introduction",
      value: "tcpa:self_introduction",
      description: "Name the business the agent calls for",
    },
  ],
};

export const analysisSchema: INodeProperties = {
  displayName: "Data to Extract",
  name: "analysisSchema",
  type: "fixedCollection",
  typeOptions: { multipleValues: true },
  placeholder: "Add Field",
  default: {},
  description: "Values read from the transcript after the call",
  options: [
    {
      displayName: "Values",
      name: "values",
      values: [
        {
          displayName: "Name",
          name: "name",
          type: "string",
          default: "",
          placeholder: "e.g. demo_booked",
        },
        {
          displayName: "Type",
          name: "value",
          type: "options",
          default: "string",
          options: [
            { name: "Number", value: "number" },
            { name: "Text", value: "string" },
            { name: "Yes or No", value: "boolean" },
          ],
        },
      ],
    },
  ],
};

export const fromNumber: INodeProperties = {
  displayName: "From Number Name or ID",
  name: "from",
  type: "options",
  typeOptions: { loadOptionsMethod: "getNumbers" },
  default: "",
  description:
    'One of your voice numbers; empty uses your organization\'s default. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

/** Optional settings of a call, also used as the shared settings of a batch. In alphabetical order. */
export const callSettings: INodeProperties[] = [
  guardRails,
  analysisSchema,
  {
    displayName: "First Sentence",
    name: "firstSentence",
    type: "string",
    default: "",
    description: "Spoken word for word when the person answers. Empty lets the agent write it.",
  },
  fromNumber,
  idempotencyKey,
  {
    displayName: "Maximum Length (Minutes)",
    name: "maxDuration",
    type: "number",
    typeOptions: { minValue: 0.5, maxValue: 240, numberPrecision: 1 },
    default: 30,
  },
  {
    displayName: "Pathway Version",
    name: "pathwayVersion",
    type: "string",
    default: "production",
    description: "A version number, or the label production or staging",
  },
  {
    displayName: "Record the Call",
    name: "record",
    type: "boolean",
    default: false,
    description:
      "Whether to record. Many places require everyone on the call to agree; you are responsible for that consent.",
  },
  {
    displayName: "Test Mode",
    name: "testMode",
    type: "boolean",
    default: false,
    description:
      "Whether to try this without calling anyone. A single call then needs a test API key.",
  },
  {
    displayName: "Voice",
    name: "voice",
    type: "string",
    default: "",
    description: "A voice name or ID. Empty uses your organization's default voice.",
  },
  {
    displayName: "Voicemail Action",
    name: "voicemailAction",
    type: "options",
    default: "hangup",
    options: [
      { name: "Hang Up", value: "hangup" },
      { name: "Keep Talking", value: "ignore" },
      { name: "Leave a Message", value: "leave_message" },
    ],
  },
  {
    displayName: "Voicemail Message",
    name: "voicemailMessage",
    type: "string",
    default: "",
    description: "What to say when the voicemail action is to leave a message",
  },
];

const RUNNERS: INodePropertyOptions[] = [
  { name: "Agent", value: "agent_id", description: "Run one of your agents" },
  { name: "Pathway", value: "pathway_id", description: "Run a Conversational Pathway" },
  { name: "Persona", value: "persona_id", description: "Run one of your personas" },
  { name: "Task", value: "task", description: "Follow instructions in plain language" },
];

/** What drives the conversation: exactly one task, pathway, persona or agent. */
export function runnerFields(
  resource: string,
  operation: string,
  allowed: string[],
): INodeProperties[] {
  const show = { resource: [resource], operation: [operation] };
  const fields: INodeProperties[] = [
    {
      displayName: "Agent Runs",
      name: "runner",
      type: "options",
      options: RUNNERS.filter(({ value }) => allowed.includes(String(value))),
      default: "task",
      displayOptions: { show },
    },
    {
      displayName: "Task",
      name: "task",
      type: "string",
      typeOptions: { rows: 4 },
      required: true,
      default: "",
      description: "What the agent should do. Variables such as {{name}} work.",
      displayOptions: { show: { ...show, runner: ["task"] } },
    },
    {
      displayName: "Pathway Name or ID",
      name: "pathwayId",
      type: "options",
      typeOptions: { loadOptionsMethod: "getPathways" },
      required: true,
      default: "",
      description:
        'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
      displayOptions: { show: { ...show, runner: ["pathway_id"] } },
    },
  ];
  if (allowed.includes("persona_id")) {
    fields.push({
      displayName: "Persona ID",
      name: "personaId",
      type: "string",
      required: true,
      default: "",
      displayOptions: { show: { ...show, runner: ["persona_id"] } },
    });
  }
  if (allowed.includes("agent_id")) {
    fields.push({
      displayName: "Agent ID",
      name: "agentId",
      type: "string",
      required: true,
      default: "",
      displayOptions: { show: { ...show, runner: ["agent_id"] } },
    });
  }
  return fields;
}
