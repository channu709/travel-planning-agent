// agent/agent.js
//
// Core agentic loop — framework-agnostic, works in Node.js / Next.js / Express.
//
// How it works:
//   1. User sends a message.
//   2. We call Claude with the message + available tools.
//   3. If Claude responds with tool_use blocks, we execute each tool via toolExecutor().
//   4. We feed the results back to Claude and repeat from step 2.
//   5. When Claude responds with stop_reason "end_turn", we return the final text.
//
// This pattern is called a "ReAct loop" (Reason + Act).

import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Run one full agent turn.
 *
 * @param {object} options
 * @param {string}   options.systemPrompt  - Tells Claude who it is and what it can do.
 * @param {object[]} options.tools         - Anthropic tool definitions (name, description, input_schema).
 * @param {Function} options.toolExecutor  - async (toolName, toolInput) => result (plain object).
 * @param {object[]} options.messages      - Conversation history: [{ role, content }].
 * @param {string}  [options.model]        - Claude model to use.
 * @param {number}  [options.maxRounds]    - Max tool-call iterations before giving up.
 *
 * @returns {Promise<{ reply: string, toolsUsed: string[], tripModified: boolean }>}
 */
export async function runAgent({
  systemPrompt,
  tools,
  toolExecutor,
  messages,
  model = "claude-opus-4-6",
  maxRounds = 10,
}) {
  const toolsUsed = [];
  let tripModified = false;

  // Work on a copy so we don't mutate the caller's array
  const history = messages.map((m) => ({ role: m.role, content: m.content }));

  for (let round = 0; round < maxRounds; round++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: 1024,
      system: systemPrompt,
      tools,
      messages: history,
    });

    // ── Claude is done ───────────────────────────────────────────────────────
    if (response.stop_reason === "end_turn") {
      const reply = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();

      return { reply, toolsUsed, tripModified };
    }

    // ── Claude wants to call tools ───────────────────────────────────────────
    if (response.stop_reason === "tool_use") {
      // Append Claude's response (including tool_use blocks) to history
      history.push({ role: "assistant", content: response.content });

      // Execute every tool Claude requested, in sequence
      const toolResults = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;

        toolsUsed.push(block.name);

        let result;
        try {
          result = await toolExecutor(block.name, block.input);
        } catch (err) {
          result = { error: err?.message ?? "Tool execution failed" };
        }

        if (result?.tripModified) tripModified = true;

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(result),
        });
      }

      // Feed the results back and loop
      history.push({ role: "user", content: toolResults });
      continue;
    }

    // Any other stop_reason (max_tokens, stop_sequence…) — break out
    break;
  }

  return {
    reply: "I've finished working on your trip.",
    toolsUsed,
    tripModified,
  };
}
