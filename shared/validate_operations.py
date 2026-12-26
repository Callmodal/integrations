#!/usr/bin/env python3
"""Check every CallModal API call of the connectors against openapi/openapi.json.

    python3 integrations/shared/validate_operations.py

1. `operations.json`: each method, path, scope, query parameter, body field and nested field exists in the
   document, no required body field is missing, and each trigger names a real event type.
2. The connectors' sources: every `/v1/...` or `/v2/...` string is a path of `operations.json`.
3. The Make app's JSON: the method, path, query and body keys of every request are those of `operations.json`.
4. The sample events are up to date with the webhooks reference, and Zapier ships them unchanged.

The connectors' own tests check the requests they really send against the same `operations.json`. Needs only
the standard library; Python 3.10 or newer. Exit code 1 when anything is wrong.
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import build_fixtures

HERE = Path(__file__).resolve().parent
INTEGRATIONS = HERE.parent
OPENAPI = INTEGRATIONS.parent / "openapi" / "openapi.json"
SOURCE_SUFFIXES = {".js", ".mjs", ".ts"}
SKIPPED_DIRS = {"node_modules", "dist", "build", "test"}
PATH_LITERAL = re.compile(r"""["'`](/v[12]/[^"'`]*)["'`]""")
PICKED = re.compile(r"\{\{pick\(parameters, ([^)]*)\)\}\}")
SPREAD = "{{...}}"

Json = dict[str, Any]


class Checker:
    def __init__(self) -> None:
        self.document: Json = json.loads(OPENAPI.read_text(encoding="utf-8"))
        self.manifest: Json = json.loads((HERE / "operations.json").read_text(encoding="utf-8"))
        self.problems: list[str] = []
        self.checked = 0

    def expect(self, condition: bool, problem: str) -> None:
        self.checked += 1
        if not condition:
            self.problems.append(problem)

    # --- operations.json against the OpenAPI document

    def properties(self, schema: Json) -> Json:
        """The properties of an object schema, looking through references, unions and array items."""
        if "$ref" in schema:
            name = schema["$ref"].rsplit("/", 1)[-1]
            return self.properties(self.document["components"]["schemas"][name])
        found: Json = dict(schema.get("properties", {}))
        for key in ("anyOf", "oneOf", "allOf"):
            for option in schema.get(key, []):
                found.update(self.properties(option))
        if "items" in schema:
            found.update(self.properties(schema["items"]))
        return found

    def body_schema(self, operation: Json) -> Json:
        content = operation.get("requestBody", {}).get("content", {})
        schema: Json = content.get("application/json", {}).get("schema", {})
        if "$ref" in schema:
            schema = self.document["components"]["schemas"][schema["$ref"].rsplit("/", 1)[-1]]
        return schema

    def check_operation(self, name: str, entry: Json) -> None:
        method, path = entry["method"].lower(), entry["path"]
        operation = self.document["paths"].get(path, {}).get(method)
        self.expect(operation is not None, f"{name}: {entry['method']} {path} is not in openapi.json")
        if operation is None:
            return
        scope = operation.get("x-scope")
        self.expect(scope == entry["scope"], f"{name}: scope is {scope}, not {entry['scope']}")
        declared = {item["name"] for item in operation.get("parameters", []) if item["in"] == "query"}
        for key in entry.get("query", []):
            self.expect(key in declared, f"{name}: no query parameter '{key}'")

        schema = self.body_schema(operation)
        fields = self.properties(schema)
        body = entry.get("body", [])
        for key in body:
            self.expect(key in fields, f"{name}: no body field '{key}'")
        for key in schema.get("required", []):
            self.expect(key in body, f"{name}: required body field '{key}' is not used")
        for key, nested in entry.get("nested", {}).items():
            inner = self.properties(fields.get(key, {}))
            for item in nested:
                self.expect(item in inner, f"{name}: no field '{key}.{item}'")
        call_fields = self.properties({"$ref": "#/components/schemas/SendCallRequest"})
        for key, nested in entry.get("send_call_fields", {}).items():
            self.expect(key in fields, f"{name}: no body field '{key}'")
            for item in nested:
                self.expect(item in call_fields, f"{name}: '{key}.{item}' is not a Send Call field")

    def check_manifest(self) -> None:
        operations = self.manifest["operations"]
        for name, entry in operations.items():
            self.check_operation(name, entry)
        event_types = self.document["components"]["schemas"]["EventType"]["enum"]
        for name, trigger in self.manifest["triggers"].items():
            event = trigger["event_type"]
            self.expect(event in event_types, f"{name}: no event type '{event}'")
            for key in ("lookup", "polling"):
                used = trigger.get(key)
                self.expect(used is None or used in operations, f"{name}: unknown operation '{used}'")
        for group in ("actions", "searches"):
            for name, used_operations in self.manifest[group].items():
                for used in used_operations:
                    self.expect(used in operations, f"{name}: unknown operation '{used}'")

    # --- the connectors' files against operations.json

    def find(self, method: str | None, path: str) -> Json | None:
        """The manifest entry of a path whose variable parts are written `{}`."""
        for entry in self.manifest["operations"].values():
            if re.sub(r"\{[^}]+\}", "{}", entry["path"]) == path and method in (None, entry["method"]):
                found: Json = entry
                return found
        return None

    def check_sources(self) -> None:
        for file in source_files():
            for literal in PATH_LITERAL.findall(file.read_text(encoding="utf-8")):
                path = fill_template(literal)
                where = file.relative_to(INTEGRATIONS)
                self.expect(self.find(None, path) is not None, f"{where}: {path} is not in operations.json")

    def check_make_request(self, where: str, spec: Json) -> None:
        url = spec["url"].replace("https://api.callmodal.com", "")
        if url.startswith("/{{parameters.url}}"):
            return  # "Make an API Call": the user chooses the endpoint.
        path = re.sub(r"\{\{[^}]*\}\}", "{}", url.replace("{{temp.memory_id}}", "{{}}"))
        method = spec.get("method", "GET")
        entry = self.find(method, path)
        self.expect(entry is not None, f"{where}: {method} {path} is not in operations.json")
        if entry is None:
            return
        for key in rendered_keys(spec.get("qs")):
            self.expect(key in entry.get("query", []), f"{where}: query '{key}' is not in operations.json")
        body = spec.get("body")
        for key in rendered_keys(body):
            self.expect(key in entry.get("body", []), f"{where}: body '{key}' is not in operations.json")
        shared = body.get("global") if isinstance(body, dict) else None
        allowed = [*entry.get("send_call_fields", {}).get("global", []), "consent_attestation"]
        for key in rendered_keys(shared):
            self.expect(key in allowed, f"{where}: body 'global.{key}' is not in operations.json")

    def check_make(self) -> None:
        for file in sorted((INTEGRATIONS / "make").glob("*/*/*.iml.json")):
            kind = file.name.split(".")[1]
            if kind not in {"communication", "attach", "detach", "epoch"}:
                continue
            content = json.loads(file.read_text(encoding="utf-8"))
            for spec in content if isinstance(content, list) else [content]:
                if "url" in spec:  # A webhook's communication describes an incoming request and has none.
                    self.check_make_request(str(file.relative_to(INTEGRATIONS)), spec)

    def check_fixtures(self) -> None:
        events = json.loads(build_fixtures.TARGET.read_text(encoding="utf-8"))
        self.expect(events == build_fixtures.build(), "fixtures/events.json is out of date")
        shipped = INTEGRATIONS / "zapier" / "lib" / "sample-events.json"
        self.expect(
            json.loads(shipped.read_text(encoding="utf-8")) == events,
            "zapier/lib/sample-events.json differs from shared/fixtures/events.json",
        )


def source_files() -> Iterator[Path]:
    for connector in ("zapier", "n8n", "pipedream"):
        for file in sorted((INTEGRATIONS / connector).rglob("*")):
            parts = file.relative_to(INTEGRATIONS).parts
            if file.suffix in SOURCE_SUFFIXES and not SKIPPED_DIRS.intersection(parts):
                yield file


def fill_template(literal: str) -> str:
    """`/v1/calls/${encodeURIComponent(id)}` as `/v1/calls/{}`."""
    output, position = "", 0
    while (start := literal.find("${", position)) != -1:
        output += literal[position:start] + "{}"
        depth, position = 1, start + 2
        while depth and position < len(literal):
            depth += {"{": 1, "}": -1}.get(literal[position], 0)
            position += 1
    return output + literal[position:]


def rendered_keys(value: Any) -> Iterator[str]:
    """The keys an IML object or `pick(parameters, ...)` expression can produce."""
    if isinstance(value, str):
        match = PICKED.fullmatch(value)
        if match:
            yield from (name.strip().strip("'") for name in match.group(1).split(","))
    elif isinstance(value, dict):
        for key, inner in value.items():
            if key == SPREAD:
                yield from rendered_keys(inner)
            else:
                yield key


def main() -> int:
    checker = Checker()
    checker.check_manifest()
    checker.check_sources()
    checker.check_make()
    checker.check_fixtures()
    for problem in checker.problems:
        sys.stderr.write(f"{problem}\n")
    operations = len(checker.manifest["operations"])
    sys.stdout.write(f"{operations} operations, {checker.checked} checks, {len(checker.problems)} problems\n")
    return 1 if checker.problems else 0


if __name__ == "__main__":
    sys.exit(main())
