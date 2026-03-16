// agent/demo.js
//
// Runnable Node.js demo — shows the full agentic loop without a real backend.
// Uses mocked tool responses so you can see exactly how Claude reasons through a task.
//
// Run:
//   ANTHROPIC_API_KEY=sk-... node agent/demo.js

import { runAgent } from "./agent.js";
import { TOOL_DEFINITIONS } from "./tools.js";

// ── Mocked trip data ─────────────────────────────────────────────────────────
const MOCK_TRIP = {
  tripId: "demo-trip-001",
  city: "NYC",
  startDate: "2026-06-10",
  endDate: "2026-06-13",
  status: "PLANNING",
  budgetPerDayUsd: 150,
};

const MOCK_DAYS = [
  {
    dayIndex: 0,
    date: "2026-06-10",
    slots: [
      { slot: "MORNING",   items: [{ poiId: "p1", name: "Central Park",    durationMins: 90 }] },
      { slot: "AFTERNOON", items: [{ poiId: "p2", name: "MoMA",            durationMins: 120 }] },
      { slot: "EVENING",   items: [] },
    ],
  },
  {
    dayIndex: 1,
    date: "2026-06-11",
    slots: [
      { slot: "MORNING",   items: [{ poiId: "p3", name: "Brooklyn Bridge", durationMins: 60 }] },
      { slot: "AFTERNOON", items: [] },
      { slot: "EVENING",   items: [] },
    ],
  },
  {
    dayIndex: 2,
    date: "2026-06-12",
    slots: [
      { slot: "MORNING",   items: [] },
      { slot: "AFTERNOON", items: [] },
      { slot: "EVENING",   items: [] },
    ],
  },
];

const MOCK_SEARCH_RESULTS = [
  { poiId: "sushi-001", name: "Sushi Nakazawa",    address: "23 Commerce St, West Village", category: "FOOD", rating: 4.7 },
  { poiId: "sushi-002", name: "Masa",              address: "10 Columbus Circle, Midtown",  category: "FOOD", rating: 4.8 },
  { poiId: "sushi-003", name: "Nobu Downtown",     address: "195 Broadway, Financial District", category: "FOOD", rating: 4.5 },
];

// ── Mocked tool executor ─────────────────────────────────────────────────────
// In production this would call your real backend API.
// Here we return hardcoded data so the demo works offline.
async function mockToolExecutor(toolName, input) {
  console.log(`\n  [tool call]  ${toolName}`, input ? JSON.stringify(input) : "");

  switch (toolName) {
    case "get_trip_details":
      return { trip: MOCK_TRIP, days: MOCK_DAYS };

    case "search_pois":
      return { results: MOCK_SEARCH_RESULTS };

    case "add_stop":
      return {
        success: true,
        poiName: input.poiName,
        placedOnDate: "2026-06-11",
        placedInSlot: "EVENING",
        tripModified: true,
      };

    case "fit_booked_event":
      return {
        success: true,
        action: "SWAP",
        explanation:
          "The show is in Midtown on Day 1. I've swapped Day 1 (Central Park + MoMA) " +
          "with Day 3 (free day) so the evening is clear for your show.",
        targetDayLabel: "Day 1 – June 10",
        eventName: input.eventName,
        tripModified: true,
      };

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

// ── System prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a smart travel planning assistant for the TicketsNywhere app.
You help users manage their trip itinerary by searching for places, adding stops, and fitting in pre-booked events.

Rules:
- Always call get_trip_details first when you need to reference the itinerary.
- When asked to add a place, search_pois first, pick the best result, then call add_stop.
- After making changes, confirm what you did and which day it was placed on.
- Be concise and friendly.`;

// ── Run two example conversations ────────────────────────────────────────────
async function main() {
  console.log("=".repeat(60));
  console.log(" Travel Planning Agent — Demo");
  console.log("=".repeat(60));

  // ── Scenario 1: Add a restaurant ─────────────────────────────────────────
  console.log('\nScenario 1: "Add a sushi restaurant"\n');

  const result1 = await runAgent({
    systemPrompt: SYSTEM_PROMPT,
    tools: TOOL_DEFINITIONS,
    toolExecutor: mockToolExecutor,
    messages: [{ role: "user", content: "Find me the best sushi restaurant in NYC and add it to my trip." }],
  });

  console.log("\n  [agent reply]", result1.reply);
  console.log("  tools used   :", result1.toolsUsed.join(" → "));
  console.log("  trip modified:", result1.tripModified);

  // ── Scenario 2: Fit a pre-booked show ─────────────────────────────────────
  console.log("\n" + "─".repeat(60));
  console.log('\nScenario 2: "I have tickets to Hamilton"\n');

  const result2 = await runAgent({
    systemPrompt: SYSTEM_PROMPT,
    tools: TOOL_DEFINITIONS,
    toolExecutor: mockToolExecutor,
    messages: [
      {
        role: "user",
        content:
          "I have tickets to Hamilton on June 10th at 8pm at the Richard Rodgers Theatre. " +
          "Can you fit it into my itinerary?",
      },
    ],
  });

  console.log("\n  [agent reply]", result2.reply);
  console.log("  tools used   :", result2.toolsUsed.join(" → "));
  console.log("  trip modified:", result2.tripModified);

  console.log("\n" + "=".repeat(60));
}

main().catch(console.error);
