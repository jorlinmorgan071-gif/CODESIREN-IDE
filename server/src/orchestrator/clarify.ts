// server/src/orchestration/clarify.ts
// Phase 3 (item 13): missing-info detection + structured clarifying questions.
//
// Each agent declares its required inputs (RequiredInput[]). Before dispatch,
// AgentManager.send runs detectGaps() against the task. If a required input is
// missing, the agent asks a structured clarifying question through chat BEFORE
// acting — rather than guessing. The task is suspended (not dispatched) until
// the user answers; a new task carrying the answer re-dispatches.
//
// Exit gate: "Ask the agent to 'build a site' with no spec and it asks
// clarifying questions before acting."

/** A required input an agent needs before it can act. */
export interface RequiredInput {
  /** The task context field this input maps to (e.g. 'buildSpec', 'targetFile').
   * Used to detect whether the input is already present in the task context. */
  field: string;
  /** A human label for the input (e.g. 'spec', 'target file'). */
  label: string;
  /** The clarifying question to ask when this input is missing. */
  question: string;
  /** Optional custom detector. Returns true if the input is SATISFIED. If
   * omitted, the default check is: the field is in the context (non-empty) OR
   * the label is mentioned in the description. */
  detect?: (description: string, context: Record<string, unknown>) => boolean;
}

/** A gap detected before dispatch — the input that's missing + the question to ask. */
export interface ClarificationGap {
  field: string;
  label: string;
  question: string;
}

/**
 * Detect which required inputs are missing from the task. An input is
 * "satisfied" when:
 *   - its custom detector returns true (if provided), OR
 *   - the field is present in the context with a non-empty value, OR
 *   - the label is mentioned in the description.
 * Otherwise it's a gap.
 */
export function detectGaps(
  description: string,
  context: Record<string, unknown>,
  requiredInputs?: readonly RequiredInput[],
): ClarificationGap[] {
  if (!requiredInputs || requiredInputs.length === 0) return [];
  const desc = (description ?? '').trim().toLowerCase();
  const gaps: ClarificationGap[] = [];
  for (const input of requiredInputs) {
    if (input.detect) {
      if (!input.detect(description ?? '', context)) {
        gaps.push({ field: input.field, label: input.label, question: input.question });
      }
      continue;
    }
    const inContext = input.field in context && context[input.field] != null && context[input.field] !== '';
    const inDescription = desc.length > 0 && desc.includes(input.label.toLowerCase());
    if (!inContext && !inDescription) {
      gaps.push({ field: input.field, label: input.label, question: input.question });
    }
  }
  return gaps;
}

/**
 * Compose the clarifying question text from the gaps. One gap -> the single
 * question; multiple gaps -> a numbered list. Empty string when there are no
 * gaps (the caller should not broadcast).
 */
export function buildClarifyingQuestion(gaps: readonly ClarificationGap[]): string {
  if (gaps.length === 0) return '';
  if (gaps.length === 1) return gaps[0].question;
  const lines = gaps.map((g, i) => `${i + 1}. ${g.question}`);
  return `Before I act, I need a couple of details:\n${lines.join('\n')}`;
}
