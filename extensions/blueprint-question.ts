import type { ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Input, Key, matchesKey, Text, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";

const line = Type.String({ pattern: "\\S" });
const parameters = Type.Object({
  question: line,
  options: Type.Array(Type.Object({ label: line, description: line }), {
    minItems: 2,
    maxItems: 4,
    description: "Short distinct labels with trade-offs. Mark a recommendation in the first label if warranted.",
  }),
  otherLabel: Type.Optional(Type.String({ description: "Translate 'Other' into the user's language." })),
  multiSelect: Type.Optional(Type.Boolean({ description: "Allow several compatible choices." })),
});

type Question = Static<typeof parameters>;
type Answer = { selected: string[]; custom?: string };
type Details = { question: string; answer: Answer | null };

function ask(ctx: ExtensionContext, params: Question, signal?: AbortSignal) {
  const { question, options, multiSelect } = params;
  const other = params.otherLabel?.trim() || "Other";
  return ctx.ui.custom<Answer | null>((tui, theme, keys, done) => {
    const input = new Input();
    const checked = new Set<number>();
    let cursor = 0;
    let editing = false;

    function submit(custom?: string) {
      const selected = options.filter((_, i) => checked.has(i)).map(option => option.label);
      if (selected.length || custom) done(custom ? { selected, custom } : { selected });
    }

    input.onSubmit = value => {
      if (value.trim()) submit(value.trim());
    };
    input.onEscape = () => { editing = false; };

    function toggle() {
      if (checked.has(cursor)) checked.delete(cursor);
      else checked.add(cursor);
    }

    function handleInput(data: string) {
      if (editing) input.handleInput(data);
      else if (keys.matches(data, "tui.select.cancel")) done(null);
      else if (keys.matches(data, "tui.select.up")) cursor = Math.max(0, cursor - 1);
      else if (keys.matches(data, "tui.select.down")) cursor = Math.min(options.length, cursor + 1);
      else if (multiSelect && matchesKey(data, Key.space) && cursor < options.length) toggle();
      else if (keys.matches(data, "tui.select.confirm")) {
        if (cursor === options.length) editing = true;
        else {
          if (!multiSelect) checked.add(cursor);
          submit();
        }
      }
      tui.requestRender();
    }

    function render(width: number) {
      const lines: string[] = [];
      function row(text: string, indent = 0) {
        const padding = " ".repeat(Math.min(indent, Math.max(0, width - 2)));
        for (const part of wrapTextWithAnsi(text, Math.max(1, width - padding.length))) {
          lines.push(padding + part);
        }
      }

      row(theme.fg("accent", theme.bold(question)));
      for (const [i, option] of options.entries()) {
        const mark = multiSelect ? (checked.has(i) ? "[✓]" : "[ ]") : `${i + 1}.`;
        const prefix = i === cursor ? "❯ " : "  ";
        row(theme.fg(i === cursor ? "accent" : "text", `${prefix}${mark} ${option.label}`));
        row(theme.fg("muted", option.description), multiSelect ? 6 : 5);
      }
      const onOther = cursor === options.length;
      row(theme.fg(onOther ? "accent" : "text", `${onOther ? "❯" : " "} ✎ ${other}`));
      if (editing) lines.push(...input.render(width));
      const hints = ["↑↓"];
      if (multiSelect && !onOther) hints.push("Space [✓]");
      if (onOther) hints.push("Enter ✎");
      else if (!multiSelect || checked.size) hints.push("Enter ✓");
      hints.push("Esc ✕");
      row(theme.fg("dim", editing ? "Enter ↵   Esc ↩" : hints.join("   ")));
      return lines;
    }

    const cancel = () => done(null);
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
    return {
      get focused() { return input.focused; },
      set focused(value: boolean) { input.focused = value; },
      handleInput,
      render,
      invalidate: () => input.invalidate(),
      dispose: () => signal?.removeEventListener("abort", cancel),
    };
  }, { blocked: { kind: "question", message: question } });
}

export const questionTool: ToolDefinition<typeof parameters, Details> = {
  name: "blueprint_question",
  label: "Blueprint",
  description: "Ask one multiple-choice question during a blueprint interview or at an execution blocker. " +
    "Never use during auto-blueprint generation. The picker adds a custom answer automatically.",
  parameters,
  exposure: "model-only",
  executionMode: "sequential",
  async execute(_id, params, signal, _update, ctx) {
    const labels = params.options.map(option => option.label.trim());
    if (new Set(labels).size !== labels.length) throw new Error("Use distinct option labels.");

    let answer: Answer | null = null;
    let text: string;
    if (!ctx.hasUI || ctx.mode !== "tui") {
      text = "Picker unavailable. Ask the same question with the options in chat and wait for a reply.";
    } else {
      answer = await ask(ctx, params, signal);
      text = answer
        ? `User answer: ${JSON.stringify(answer)}`
        : "User cancelled. Stop and wait for direction. No choice or approval was given.";
    }
    return { content: [{ type: "text", text }], details: { question: params.question, answer } };
  },
  renderCall(args, theme, context) {
    const question = context.isPartial ? "" : args.question ?? "";
    return new Text(theme.fg("toolTitle", "Blueprint ") + question, 0, 0);
  },
  renderResult(result, _options, theme) {
    const answer = result.details?.answer;
    if (!answer) {
      const first = result.content[0];
      return new Text(theme.fg("warning", first?.type === "text" ? first.text : ""), 0, 0);
    }
    const answers = [...answer.selected, answer.custom].filter(Boolean).join(" · ");
    return new Text(theme.fg("success", "✓ ") + answers, 0, 0);
  },
};

export default function blueprintQuestion(pi: ExtensionAPI) {
  pi.registerTool(questionTool);
}
