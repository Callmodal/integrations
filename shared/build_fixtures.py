#!/usr/bin/env python3
"""Write fixtures/events.json: one sample webhook envelope per trigger, taken from the webhooks reference.

    python3 integrations/shared/build_fixtures.py           # write
    python3 integrations/shared/build_fixtures.py --check   # exit 1 when the file is out of date

The ids, timestamps and Call Object are the examples of apps/docs/docs/webhooks-reference.md. The reference
has one envelope example (`call.latency`), so the other events reuse its frame with the `data` keys their
events carry (the live event body for call events, the batch status body for `batch.completed`).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REFERENCE = HERE.parents[1] / "apps" / "docs" / "docs" / "webhooks-reference.md"
TARGET = HERE / "fixtures" / "events.json"

EVENT_IDS = {
    "call.completed": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f13",
    "call.analysis_ready": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f14",
    "call.started": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f15",
    "call.voicemail": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f16",
    "sms.received": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f17",
    "batch.completed": "evt_0193c5d27a417c3e9b1f2d8e4a6c0f18",
}
CONVERSATION_ID = "0193b0a4-6f1e-7c3a-9a51-2f0d7c1e5b10"
MESSAGE_ID = "0193b0a4-6f20-7b11-8c40-6d2e1f3a9b77"


def reference_examples() -> dict[str, dict[str, Any]]:
    """The four JSON examples of the reference, by section title."""
    text = REFERENCE.read_text(encoding="utf-8")
    found: dict[str, dict[str, Any]] = {}
    for section in re.split(r"^## ", text, flags=re.MULTILINE)[1:]:
        match = re.search(r"\*\*Example\*\*\s+```json\n(.*?)\n```", section, flags=re.DOTALL)
        if match:
            found[section.splitlines()[0].strip()] = json.loads(match.group(1))
    return found


def build() -> dict[str, Any]:
    examples = reference_examples()
    call = examples["Post-call Call Object"]
    live = examples["Live call event"]
    batch = examples["Batch phase"]
    frame = examples["Event envelope"]
    created_at = frame["created_at"]

    def envelope(event_type: str, data: dict[str, Any], **ids: str) -> dict[str, Any]:
        body = {
            "id": EVENT_IDS[event_type],
            "type": event_type,
            "created_at": created_at,
            "org_id": frame["org_id"],
            "call_id": None,
            "batch_id": None,
            "conversation_id": None,
        }
        body.update(ids)
        body["data"] = data
        return body

    def call_event(event_type: str, category: str, message: str, data: dict[str, Any]) -> dict[str, Any]:
        body = {
            "call_id": call["call_id"],
            "category": category,
            "level": "info",
            "message": message,
            "data": data,
            "seq": live["seq"],
            "created_at": created_at,
            "metadata": call["metadata"],
        }
        return envelope(event_type, body, call_id=call["call_id"])

    finished_batch = dict(batch)
    finished_batch.update(
        status="completed",
        phase="batch.completed",
        calls_dispatched=batch["calls_total"],
        calls_completed=batch["calls_total"],
        calls_successful=batch["calls_total"] - batch["calls_failed"],
        completed_at=batch["updated_at"],
    )
    return {
        "call.completed": envelope("call.completed", call, call_id=call["call_id"]),
        "call.analysis_ready": call_event(
            "call.analysis_ready",
            "call",
            "Post-call analysis is ready.",
            {key: call[key] for key in ("summary", "disposition_tag", "analysis", "analysis_schema")},
        ),
        "call.started": call_event("call.started", "call", "Call started", {"direction": "inbound"}),
        "call.voicemail": call_event(
            "call.voicemail", "voicemail", "Voicemail detected", {"action": "leave_message", "trigger": "amd"}
        ),
        "sms.received": envelope(
            "sms.received",
            {
                "message_id": MESSAGE_ID,
                "direction": "inbound",
                "status": "received",
                "segments": 1,
                "error": None,
            },
            conversation_id=CONVERSATION_ID,
        ),
        "batch.completed": envelope("batch.completed", finished_batch, batch_id=batch["batch_id"]),
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--check", action="store_true", help="compare instead of writing")
    args = parser.parse_args()
    text = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if args.check:
        if not TARGET.is_file() or TARGET.read_text(encoding="utf-8") != text:
            sys.stderr.write(f"{TARGET.name} is out of date: run {Path(__file__).name}\n")
            return 1
        return 0
    TARGET.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
