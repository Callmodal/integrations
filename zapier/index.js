"use strict";
const platform = require("zapier-platform-core");
const authentication = require("./authentication");
const createBatch = require("./creates/create-batch");
const { addToDnc, sendSms, stopCall, upsertMemory } = require("./creates/other");
const sendCall = require("./creates/send-call");
const { version } = require("./package.json");
const searches = require("./searches/calls");
const callTriggers = require("./triggers/calls");
const dropdowns = require("./triggers/dropdowns");
const otherTriggers = require("./triggers/messages-and-batches");

const byKey = (items) => Object.fromEntries(items.map((item) => [item.key, item]));

module.exports = {
  version,
  platformVersion: platform.version,
  authentication,
  // The steps drop empty optional fields themselves; metadata and variables reach the API as entered.
  flags: { cleanInputData: false },
  triggers: byKey([
    ...Object.values(callTriggers),
    ...Object.values(otherTriggers),
    ...Object.values(dropdowns),
  ]),
  creates: byKey([sendCall, sendSms, createBatch, stopCall, addToDnc, upsertMemory]),
  searches: byKey(Object.values(searches)),
};
