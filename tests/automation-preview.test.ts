import { describe, expect, it } from "vitest";
import { parseWorkflowDefinition, previewWorkflow } from "../src/worker/automation-preview";
import type { WorkflowRow } from "../src/worker/automation-preview";

const definition = {
  trigger: "message",
  conditions: [{ kind: "text_contains", value: "help" }],
  actions: [{ kind: "suggest_tag", value: "support" }],
};
function row(overrides: Partial<WorkflowRow> = {}): WorkflowRow {
  return { tenant_id: "tenant-a", enabled: 1, definition_json: JSON.stringify(definition), ...overrides };
}
describe("automation preview", () => {
  it("returns proposed actions for literal matches but never dispatches", () => {
    expect(previewWorkflow(row(), { tenantId: "tenant-a", kind: "message", text: "HELP please" }))
      .toEqual({ status: "dry_run", proposedActions: definition.actions });
  });
  it("denies another tenant regardless of whether the workflow matches", () => {
    expect(previewWorkflow(row(), { tenantId: "tenant-b", kind: "message", text: "help" }))
      .toEqual({ status: "denied", proposedActions: [] });
  });
  it("does not evaluate disabled workflows", () => {
    expect(previewWorkflow(row({ enabled: 0 }), { tenantId: "tenant-a", kind: "message", text: "help" }).status)
      .toBe("disabled");
  });
  it("rejects a different trigger and unmatched text", () => {
    expect(previewWorkflow(row(), { tenantId: "tenant-a", kind: "schedule" }).status).toBe("not_matched");
    expect(previewWorkflow(row(), { tenantId: "tenant-a", kind: "message", text: "goodbye" }).status)
      .toBe("not_matched");
  });
  it("rejects malformed JSON and unsupported action types", () => {
    expect(parseWorkflowDefinition("not json")).toBeNull();
    expect(parseWorkflowDefinition(JSON.stringify({ ...definition, actions: [{ kind: "send_message", value: "x" }] })))
      .toBeNull();
  });
  it("rejects excessive definitions and event lengths", () => {
    expect(parseWorkflowDefinition(" ".repeat(16_385))).toBeNull();
    expect(parseWorkflowDefinition(JSON.stringify({ ...definition, conditions: Array(9).fill(definition.conditions[0]) })))
      .toBeNull();
    expect(previewWorkflow(row(), { tenantId: "tenant-a", kind: "message", text: "x".repeat(16_385) }).status)
      .toBe("invalid");
  });
  it("rejects expression-like conditions, unexpected fields and schedule text matching", () => {
    expect(parseWorkflowDefinition(JSON.stringify({ ...definition, conditions: [{ kind: "regex", value: ".*" }] })))
      .toBeNull();
    expect(parseWorkflowDefinition(JSON.stringify({ ...definition, unknown: true }))).toBeNull();
    expect(parseWorkflowDefinition(JSON.stringify({ ...definition, trigger: "schedule" }))).toBeNull();
  });
});
