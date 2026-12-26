import type {
  IAuthenticateGeneric,
  Icon,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from "n8n-workflow";

export class CallModalApi implements ICredentialType {
  name = "callModalApi";

  displayName = "CallModal API";

  icon: Icon = { light: "file:../icons/callmodal.svg", dark: "file:../icons/callmodal.dark.svg" };

  documentationUrl = "https://docs.callmodal.com/quickstart/api-key/";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      required: true,
      default: "",
      description:
        "Created in the CallModal dashboard under Settings → API keys. It needs the org:read scope for the connection test, plus the scopes of the operations you use.",
    },
    {
      displayName: "Webhook Signing Secret",
      name: "webhookSecret",
      type: "string",
      typeOptions: { password: true },
      default: "",
      description:
        "Your organization's whsec_... secret, shown once when it is rotated. When set, the CallModal Trigger refuses events whose signature is wrong. When empty, it ignores the content of events and reads each record from the CallModal API instead.",
    },
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: "https://api.callmodal.com",
      description: "Change this only if CallModal gave you another API address",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: { headers: { Authorization: "=Bearer {{$credentials.apiKey}}" } },
  };

  test: ICredentialTestRequest = {
    request: { baseURL: "={{$credentials.baseUrl}}", url: "/v1/me", method: "GET" },
  };
}
