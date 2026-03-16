# Travel Planning AI Agent

A conversational AI agent built with [Claude](https://anthropic.com) that manages travel itineraries through natural language.

Part of the **TicketsNywhere** trip planning platform.

---

## What it does

Users talk to the agent in plain English:

> *"Find me a great sushi restaurant and add it to my trip"*
> *"I have Hamilton tickets on June 10th at 8pm — fit it into my itinerary"*
> *"What's planned for Day 2?"*

The agent **reasons** about what to do, **calls tools** against the backend API, and **loops** until it has a complete answer — without the user having to know which API endpoints exist.

---

## Architecture

```
User message
     │
     ▼
┌─────────────────────────────────────────────────────────┐
│                     Agentic Loop                        │
│                                                         │
│  ┌─────────────┐     tool_use      ┌──────────────────┐ │
│  │             │ ─────────────────▶│  Tool Executor   │ │
│  │   Claude    │                   │                  │ │
│  │ (Opus 4.6)  │ ◀─────────────────│  • get_trip      │ │
│  │             │   tool_result     │  • search_pois   │ │
│  └─────────────┘                   │  • add_stop      │ │
│         │                          │  • fit_event     │ │
│         │ end_turn                 └──────────────────┘ │
└─────────┼───────────────────────────────────────────────┘
          │
          ▼
     Final reply
```

**Key design:**
- `agent.js` — the pure ReAct loop. Framework-agnostic. Zero domain knowledge.
- `tools.js` — tool definitions + executors. Swap the API calls for anything you like.
- `route.js` — thin Next.js wrapper that feeds HTTP requests into the loop.

---

## Tools available to Claude

| Tool | What it does |
|------|-------------|
| `get_trip_details` | Fetches all days, slots, and scheduled places |
| `search_pois` | Searches for restaurants, attractions, etc. near the trip location |
| `add_stop` | Adds a place to the best available day/slot automatically |
| `fit_booked_event` | Analyzes and applies the best way to fit a pre-booked event around existing plans |

---

## Running the demo

The demo uses **mocked tool responses** so it works without a real backend.

```bash
# 1. Clone / copy this agent/ folder
# 2. Install dependencies
npm install @anthropic-ai/sdk

# 3. Set your API key
export ANTHROPIC_API_KEY=sk-ant-...

# 4. Run
node agent/demo.js
```

Expected output:
```
============================================================
 Travel Planning Agent — Demo
============================================================

Scenario 1: "Add a sushi restaurant"

  [tool call]  get_trip_details
  [tool call]  search_pois { "query": "best sushi restaurant NYC" }
  [tool call]  add_stop { "poiId": "sushi-001", "poiName": "Sushi Nakazawa" }

  [agent reply] I found Sushi Nakazawa in the West Village — great choice!
                It has a 4.7 rating and I've added it to your evening on June 11th.

  tools used   : get_trip_details → search_pois → add_stop
  trip modified: true
```

---

## Integrating into your own app

```js
import { runAgent } from "./agent/agent.js";
import { TOOL_DEFINITIONS, buildToolExecutor } from "./agent/tools.js";

const { reply, toolsUsed, tripModified } = await runAgent({
  systemPrompt: "You are a travel assistant...",
  tools: TOOL_DEFINITIONS,
  toolExecutor: buildToolExecutor({ tripId, apiBase, cookieHeader }),
  messages: conversationHistory,
});
```

---

## Files

```
agent/
├── agent.js      Core agentic loop (ReAct pattern, framework-agnostic)
├── tools.js      Tool definitions + API executors
├── demo.js       Runnable demo with mocked data
└── .env.example  Environment variable template
```

---

## Why this pattern matters

Traditional AI integrations are **one-shot**: you call an LLM once and use its output.

An **agentic loop** lets Claude:
1. Decide *what* information it needs
2. Fetch it via tools
3. Reason over the results
4. Call more tools if needed
5. Return a grounded, accurate answer

This is how production AI assistants (Cursor, Copilot, etc.) work under the hood.
