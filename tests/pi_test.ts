// Loaded by pi_test.sh as a test-only extension. No model or credentials required.
import assert from "node:assert/strict";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionToolContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { getKeybindings, type TUI, visibleWidth } from "@earendil-works/pi-tui";
import { questionTool as tool } from "../extensions/blueprint-question.ts";

const prompt = {
  question: "Format raportu?",
  options: [
    { label: "CSV", description: "Mały plik do arkusza" },
    { label: "JSON", description: "Dane zagnieżdżone" },
  ],
  otherLabel: "Inny",
};

async function testPicker() {
  const down = "\x1b[B", enter = "\r", esc = "\x1b";
  async function pick(inputs: string[], multiSelect = false) {
    const controller = new AbortController();
    const ctx = {
      hasUI: true, mode: "tui",
      ui: {
        async custom(factory) {
          let result: unknown;
          const theme = { fg: (_, text) => text, bold: text => text } as Theme;
          const tui = { requestRender() {} } as TUI;
          const keys = getKeybindings() as KeybindingsManager;
          const component = await factory(tui, theme, keys, value => {
            assert.equal(result, undefined);
            result = value;
          });
          const lines = component.render(20);
          assert.ok(lines.every(line => visibleWidth(line) <= 20));
          assert.ok(lines.join("\n").includes("Mały plik"));
          assert.ok(lines.join("\n").includes("Inny"));
          for (const data of inputs) {
            assert.equal(result, undefined);
            if (data === "abort") controller.abort();
            else component.handleInput!(data);
          }
          component.dispose?.();
          assert.notEqual(result, undefined);
          return result;
        },
      },
    } as ExtensionToolContext;
    const result = await tool.execute("test", { ...prompt, multiSelect }, controller.signal, undefined, ctx);
    return result.details.answer;
  }

  assert.deepEqual(await pick([down, enter]), { selected: ["JSON"] });
  assert.deepEqual(await pick([enter, " ", down, " ", enter], true), { selected: ["CSV", "JSON"] });
  assert.deepEqual(await pick([" ", down, down, enter, "T", "S", "V", enter], true),
    { selected: ["CSV"], custom: "TSV" });
  assert.deepEqual(await pick([down, down, enter, enter, "ą", esc, enter, enter]),
    { selected: [], custom: "ą" });
  assert.equal(await pick([esc]), null);
  assert.equal(await pick(["abort"]), null);
  const headless = await tool.execute("test", prompt, undefined, undefined,
    { hasUI: false, mode: "print" } as ExtensionToolContext);
  assert.equal(headless.details.answer, null);
  assert.equal(headless.content[0].type, "text");
  assert.match(headless.content[0].text, /unavailable/i);
}

export default function test(pi: ExtensionAPI) {
  const mock = fauxProvider({ provider: "blueprint-test", models: [{ id: "local" }] });
  pi.registerProvider(mock.provider);
  mock.setResponses([async context => {
    assert.ok(pi.getActiveTools().includes("blueprint_question"));
    const message = context.messages.at(-1);
    assert.equal(message?.role, "user");
    assert.ok(Array.isArray(message.content));
    const content = message.content[0];
    assert.equal(content.type, "text");
    const skill = content.text.match(/<skill name="([^"]+)"/)?.[1];
    assert.ok(content.text.includes(`/skills/${skill}/SKILL.md`));
    assert.ok(content.text.endsWith("test argument"));
    if (skill === "blueprint") await testPicker();
    return fauxAssistantMessage(`loaded ${skill}`);
  }]);
}
