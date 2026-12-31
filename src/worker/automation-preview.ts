/** Pure, bounded workflow preview. This module never dispatches an action,
 * changes access, performs network I/O, or reads Telegram messages itself.
 * Only an authorized caller may supply a tenant-scoped event to it. */
export type PreviewEvent = {
  tenantId: string;
  kind: "message" | "member_joined" | "schedule";
  text?: string;
};
export type WorkflowRow = {
  tenant_id: string;
  enabled: 0 | 1;
  definition_json: string;
};
type Condition = { kind: "text_contains" | "text_equals"; value: string };
type Action = { kind: "suggest_reply" | "suggest_tag" | "suggest_admin_note"; value: string };
type Definition = { trigger: PreviewEvent["kind"]; conditions: Condition[]; actions: Action[] };
export type PreviewResult =
  | { status: "invalid" | "denied" | "disabled" | "not_matched"; proposedActions: [] }
  | { status: "dry_run"; proposedActions: Action[] };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

/** Parse strictly: reject unsupported triggers/actions/options, oversized input,
 * patterns/expressions, and malformed definitions instead of executing them. */
export function parseWorkflowDefinition(raw: string): Definition | null {
  if (typeof raw !== "string" || raw.length > 16_384) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!record(value) || !exactKeys(value, ["trigger", "conditions", "actions"])) return null;
  const { trigger, conditions, actions } = value;
  if (trigger !== "message" && trigger !== "member_joined" && trigger !== "schedule") return null;
  if (!Array.isArray(conditions) || conditions.length > 8
    || !Array.isArray(actions) || actions.length === 0 || actions.length > 5) return null;
  if (trigger !== "message" && conditions.length !== 0) return null;
  const parsedConditions: Condition[] = [];
  for (const condition of conditions as unknown[]) {
    if (!record(condition) || !exactKeys(condition, ["kind", "value"])) return null;
    if (condition.kind !== "text_contains" && condition.kind !== "text_equals") return null;
    if (!boundedText(condition.value, 256)) return null;
    parsedConditions.push({ kind: condition.kind, value: condition.value });
  }
  const parsedActions: Action[] = [];
  for (const action of actions as unknown[]) {
    if (!record(action) || !exactKeys(action, ["kind", "value"])) return null;
    if (action.kind !== "suggest_reply" && action.kind !== "suggest_tag" && action.kind !== "suggest_admin_note") return null;
    if (!boundedText(action.value, 512)) return null;
    parsedActions.push({ kind: action.kind, value: action.value });
  }
  return { trigger, conditions: parsedConditions, actions: parsedActions };
}

export function previewWorkflow(workflow: WorkflowRow, event: PreviewEvent): PreviewResult {
  if (!boundedText(workflow.tenant_id, 128) || workflow.tenant_id !== event.tenantId) {
    return { status: "denied", proposedActions: [] };
  }
  if (workflow.enabled !== 1) return { status: "disabled", proposedActions: [] };
  const definition = parseWorkflowDefinition(workflow.definition_json);
  if (!definition || (event.text !== undefined
    && (typeof event.text !== "string" || event.text.length > 16_384))) {
    return { status: "invalid", proposedActions: [] };
  }
  if (definition.trigger !== event.kind) return { status: "not_matched", proposedActions: [] };
  const message = (event.text ?? "").toLowerCase();
  const matches = definition.conditions.every((condition) => {
    const needle = condition.value.toLowerCase();
    return condition.kind === "text_contains" ? message.includes(needle) : message === needle;
  });
  if (!matches) return { status: "not_matched", proposedActions: [] };
  return { status: "dry_run", proposedActions: definition.actions };
}
