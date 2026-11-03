import type { DecisionRule, RuleAction, RuleField, RuleOperator } from "@foxytail/contracts";
import {
  blankCondition,
  blankRule,
  ruleFields,
  ruleOperatorLabels,
  ruleOperators,
  withConditionField,
} from "@foxytail/features";
import { Icon } from "../Icon";

function actionKind(action: RuleAction) {
  return action.type;
}

function ConditionRow({
  condition,
  change,
  remove,
}: {
  condition: DecisionRule["conditions"][number];
  change: (value: DecisionRule["conditions"][number]) => void;
  remove: (() => void) | null;
}) {
  const field = ruleFields.find((entry) => entry.id === condition.field);
  return (
    <div className="decision-condition">
      <select
        aria-label="Field"
        value={condition.field}
        onChange={(event) => change(withConditionField(condition, event.target.value as RuleField))}
      >
        {ruleFields.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Comparison"
        value={condition.operator}
        onChange={(event) => change({ ...condition, operator: event.target.value as RuleOperator })}
      >
        {ruleOperators(condition.field).map((operator) => (
          <option key={operator} value={operator}>
            {ruleOperatorLabels[operator]}
          </option>
        ))}
      </select>
      {field?.values ? (
        <select
          aria-label="Value"
          value={condition.value}
          onChange={(event) => change({ ...condition, value: event.target.value })}
        >
          {Object.entries(field.values).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label="Value"
          value={condition.value}
          maxLength={200}
          spellCheck={false}
          inputMode={
            ["size_gb", "age_hours", "resolution"].includes(condition.field) ? "decimal" : undefined
          }
          onChange={(event) => change({ ...condition, value: event.target.value })}
        />
      )}
      {remove && (
        <button
          type="button"
          className="icon-button"
          aria-label="Remove condition"
          onClick={remove}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}

export function DecisionRules({
  rules,
  change,
}: {
  rules: DecisionRule[];
  change: (rules: DecisionRule[]) => void;
}) {
  const update = (index: number, rule: DecisionRule) =>
    change(rules.map((entry, position) => (position === index ? rule : entry)));
  return (
    <div className="decision-rules">
      {rules.map((rule, index) => (
        <fieldset key={index} className="decision-rule" data-disabled={!rule.enabled || undefined}>
          <legend className="visually-hidden">{rule.name || `Rule ${index + 1}`}</legend>
          <div className="decision-rule-heading">
            <label className="decision-toggle">
              <input
                type="checkbox"
                checked={rule.enabled}
                aria-label="Rule enabled"
                onChange={(event) => update(index, { ...rule, enabled: event.target.checked })}
              />
            </label>
            <input
              aria-label="Rule name"
              placeholder="Rule name"
              value={rule.name}
              maxLength={80}
              onChange={(event) => update(index, { ...rule, name: event.target.value })}
            />
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${rule.name || "rule"}`}
              onClick={() => change(rules.filter((_, position) => position !== index))}
            >
              <Icon name="close" />
            </button>
          </div>
          {rule.conditions.map((condition, position) => (
            <ConditionRow
              key={position}
              condition={condition}
              change={(value) =>
                update(index, {
                  ...rule,
                  conditions: rule.conditions.map((entry, at) => (at === position ? value : entry)),
                })
              }
              remove={
                rule.conditions.length > 1
                  ? () =>
                      update(index, {
                        ...rule,
                        conditions: rule.conditions.filter((_, at) => at !== position),
                      })
                  : null
              }
            />
          ))}
          <div className="decision-rule-footer">
            <button
              type="button"
              disabled={rule.conditions.length >= 10}
              onClick={() =>
                update(index, { ...rule, conditions: [...rule.conditions, blankCondition()] })
              }
            >
              And also
            </button>
            <label>
              Then
              <select
                value={actionKind(rule.action)}
                onChange={(event) => {
                  const type = event.target.value as RuleAction["type"];
                  update(index, {
                    ...rule,
                    action: type === "score" ? { type, points: 100 } : { type },
                  });
                }}
              >
                <option value="score">Change score</option>
                <option value="reject">Reject</option>
                <option value="review">Ask me first</option>
              </select>
            </label>
            {rule.action.type === "score" && (
              <label>
                Points
                <input
                  type="number"
                  min={-1000}
                  max={1000}
                  step={10}
                  value={rule.action.points}
                  onChange={(event) =>
                    update(index, {
                      ...rule,
                      action: { type: "score", points: Number(event.target.value) },
                    })
                  }
                />
              </label>
            )}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={rules.length >= 50}
        onClick={() => change([...rules, blankRule()])}
      >
        Add rule
      </button>
    </div>
  );
}
