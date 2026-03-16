// agent/tools.js
//
// Tool definitions (what Claude sees) + tool executors (what actually runs).
//
// Each tool has:
//   - A definition  → passed to the Claude API so it knows the tool exists
//   - An executor   → a function that actually does the work when Claude calls it
//
// The executor calls the TicketsNywhere backend REST API.
// Swap these out with any API you like — the agent loop in agent.js stays identical.

// ─────────────────────────────────────────────────────────────────────────────
// Tool definitions (Anthropic format)
// ─────────────────────────────────────────────────────────────────────────────
export const TOOL_DEFINITIONS = [
  {
    name: "get_trip_details",
    description:
      "Fetches the full trip itinerary: all days, time slots (MORNING / AFTERNOON / EVENING), " +
      "and the places already scheduled in each slot. Call this first to understand the current state.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "search_pois",
    description:
      "Search for places of interest near the trip location — restaurants, cafes, bars, " +
      "museums, attractions, parks, etc. Returns a list with IDs. Always call this before add_stop.",
    input_schema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            'What to search for. Examples: "rooftop bar", "street food market", "modern art museum".',
        },
      },
      required: ["query"],
    },
  },
  {
    name: "add_stop",
    description:
      "Adds a place to the trip. The backend automatically picks the best available day " +
      "and time slot based on geography and the existing schedule.",
    input_schema: {
      type: "object",
      properties: {
        poiId: { type: "string", description: "Place ID from search_pois." },
        poiName: { type: "string", description: "Human-readable place name." },
      },
      required: ["poiId", "poiName"],
    },
  },
  {
    name: "remove_stop",
    description:
      "Removes a place from the trip itinerary by its POI ID. " +
      "Always call get_trip_details first to find the correct poiId and the day/slot it lives in.",
    input_schema: {
      type: "object",
      properties: {
        poiId: { type: "string", description: "The place ID to remove (from get_trip_details)." },
        poiName: { type: "string", description: "Human-readable name, used in confirmation messages." },
        dayIndex: { type: "number", description: "Zero-based index of the day the place is on." },
        slot: { type: "string", description: "Time slot: MORNING, AFTERNOON, or EVENING." },
      },
      required: ["poiId", "poiName", "dayIndex", "slot"],
    },
  },
  {
    name: "fit_booked_event",
    description:
      "Fits a pre-booked event (show, dinner reservation, tour) into the itinerary " +
      "without disrupting existing plans. May swap days or adjust a single day's schedule.",
    input_schema: {
      type: "object",
      properties: {
        eventName: { type: "string", description: 'e.g. "Hamilton – Broadway Show".' },
        date: { type: "string", description: "YYYY-MM-DD." },
        time: { type: "string", description: "HH:MM (24-hour)." },
        location: { type: "string", description: "Venue or address." },
        durationMins: { type: "number", description: "Duration in minutes (default 120)." },
      },
      required: ["eventName", "date", "time", "location"],
    },
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Tool executor factory
//
// Returns a function:  (toolName, toolInput) => Promise<object>
//
// @param {string}  tripId       - The trip to operate on.
// @param {string}  apiBase      - Root URL of the backend, e.g. "http://localhost:8080".
// @param {string}  [cookieHeader] - Forwarded auth cookie string for authenticated routes.
// ─────────────────────────────────────────────────────────────────────────────
export function buildToolExecutor({ tripId, apiBase, cookieHeader = "" }) {
  const headers = {
    "Content-Type": "application/json",
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
  };

  return async function execute(toolName, input) {
    switch (toolName) {
      // ── get_trip_details ────────────────────────────────────────────────
      case "get_trip_details": {
        const res = await fetch(`${apiBase}/api/trips/${tripId}`, {
          headers,
          cache: "no-store",
        });
        if (!res.ok) return { error: `Fetch failed (HTTP ${res.status})` };

        const { trip = {}, days = [], pois = [] } = await res.json();
        const poiMap = new Map(pois.map((p) => [p.poiId, p]));

        return {
          trip: {
            tripId: trip.tripId,
            city: trip.cityId,
            startDate: trip.startDate,
            endDate: trip.endDate,
            status: trip.status,
            budgetPerDayUsd: trip.budgetPerDayUsd,
          },
          days: days.map((d, i) => ({
            dayIndex: i,
            date: d.date,
            slots: (d.slots || []).map((s) => ({
              slot: s.slot,
              items: (s.items || []).map((it) => {
                const poi = poiMap.get(it.poiId) || {};
                return {
                  poiId: it.poiId,
                  name: poi.name ?? it.name ?? "",
                  address: poi.address ?? it.address ?? "",
                  durationMins: it.durationMins ?? 60,
                };
              }),
            })),
          })),
        };
      }

      // ── search_pois ─────────────────────────────────────────────────────
      case "search_pois": {
        const q = encodeURIComponent(input.query || "");
        const res = await fetch(
          `${apiBase}/api/trips/${tripId}/pois/search?q=${q}&limit=6`,
          { headers, cache: "no-store" }
        );
        if (!res.ok) return { error: `Search failed (HTTP ${res.status})` };

        const pois = await res.json();
        return {
          results: pois.map((p) => ({
            poiId: p.poiId,
            name: p.name,
            address: p.address,
            category: p.category,
            rating: p.rating ?? null,
          })),
        };
      }

      // ── add_stop ────────────────────────────────────────────────────────
      case "add_stop": {
        const { poiId, poiName } = input;
        const res = await fetch(`${apiBase}/api/pois/${tripId}/add-poi/${poiId}`, {
          method: "POST",
          headers,
        });
        if (!res.ok) {
          const txt = await res.text();
          return { error: `Could not add "${poiName}" (HTTP ${res.status}): ${txt}` };
        }
        const payload = await res.json().catch(() => ({}));
        return {
          success: true,
          poiName,
          placedOnDate: payload.date || "a day in your trip",
          placedInSlot: payload.slot || "a slot",
          tripModified: true,
        };
      }

      // ── remove_stop ─────────────────────────────────────────────────────
      case "remove_stop": {
        const { poiId, poiName, dayIndex, slot } = input;
        const res = await fetch(
          `${apiBase}/api/trips/${tripId}/days/${dayIndex}/slots/${slot}/items/${poiId}`,
          { method: "DELETE", headers }
        );
        if (!res.ok) {
          const txt = await res.text();
          return { error: `Could not remove "${poiName}" (HTTP ${res.status}): ${txt}` };
        }
        return {
          success: true,
          poiName,
          removedFromDay: dayIndex,
          removedFromSlot: slot,
          tripModified: true,
        };
      }

      // ── fit_booked_event ────────────────────────────────────────────────
      case "fit_booked_event": {
        const { eventName, date, time, location, durationMins = 120 } = input;
        const body = JSON.stringify({ eventName, date, time, location, durationMins, notes: "" });

        const analyzeRes = await fetch(
          `${apiBase}/api/trips/${tripId}/constraint/analyze`,
          { method: "POST", headers, body }
        );
        if (!analyzeRes.ok) {
          const txt = await analyzeRes.text();
          return { error: `Analysis failed (HTTP ${analyzeRes.status}): ${txt}` };
        }
        const suggestion = await analyzeRes.json();

        const applyRes = await fetch(
          `${apiBase}/api/trips/${tripId}/constraint/apply`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              eventName, date, time, location, durationMins, notes: "",
              action: suggestion.action,
              targetDayIndex: suggestion.targetDayIndex,
              swapWithDayIndex: suggestion.swapWithDayIndex,
            }),
          }
        );
        if (!applyRes.ok) {
          const txt = await applyRes.text();
          return { error: `Apply failed (HTTP ${applyRes.status}): ${txt}` };
        }

        return {
          success: true,
          action: suggestion.action,
          explanation: suggestion.explanation,
          targetDayLabel: suggestion.targetDayLabel,
          eventName,
          tripModified: true,
        };
      }

      default:
        return { error: `Unknown tool: ${toolName}` };
    }
  };
}
