import { createInterface } from "node:readline/promises";
import { stdin, stdout, stderr } from "node:process";
import { parseArgs, normalizeOptions } from "./args.js";
import { normalizeProbeOptions } from "./args.js";
import { getAccommodationRoomOptions, searchAccommodations } from "./sources/index.js";
import { runProbe } from "./research/probe.js";
import { formatHotelLine, formatRoomOptionLine, formatSourceWarning } from "./format.js";
import { clearSession, loadSession, saveSession, sessionPath } from "./session.js";

export async function runCli(argv, io = {}) {
  const streams = {
    input: io.input ?? stdin,
    output: io.output ?? stdout,
    error: io.error ?? stderr,
  };

  const { command, options, positionals } = parseArgs(argv);

  if (options.help || command === "help") {
    streams.output.write(helpText());
    return 0;
  }

  if (command === "probe") {
    const normalized = normalizeProbeOptions(options);
    const probeResult = await runProbe(normalized);

    if (normalized.json) {
      streams.output.write(`${JSON.stringify(probeResult, null, 2)}\n`);
      return 0;
    }

    streams.output.write(formatProbeSummary(probeResult));
    return 0;
  }

  if (command === "ui") {
    const normalized = await promptForSearchOptions(options, streams);
    return runSearch(normalized, streams, { showSource: false });
  }

  if (command === "rooms") {
    return runRooms(positionals[0] ?? options.select, options, streams);
  }

  if (command === "book") {
    return runBook(positionals[0] ?? options.select, options, streams);
  }

  if (command === "show") {
    return showSession(streams);
  }

  if (command === "reset") {
    await clearSession();
    streams.output.write("Cleared booking-cli session.\n");
    return 0;
  }

  if (command !== "search") {
    throw new Error(`Unknown command: ${command}`);
  }

  const normalized = normalizeOptions(withPositionalDestination(options, positionals));
  return runSearch(normalized, streams, { showSource: false });
}

async function runSearch(normalized, streams, { showSource = true } = {}) {
  const searchResult = await searchAccommodations(normalized);

  for (const warning of searchResult.warnings) {
    streams.error.write(`${showSource ? formatSourceWarning(warning) : warning.message}\n`);
  }

  if (searchResult.hotels.length === 0) {
    streams.error.write("No hotels found. Try a broader destination or different dates.\n");
    return 2;
  }

  const session = await saveSession({
    step: "search",
    source: searchResult.source,
    options: normalized,
    hotels: searchResult.hotels,
  });

  if (normalized.json) {
    streams.output.write(`${JSON.stringify({ source: searchResult.source, hotels: searchResult.hotels, sessionPath: sessionPath() }, null, 2)}\n`);
    return 0;
  }

  streams.output.write(formatSearchResults(session, { showSource }));
  return 0;
}

async function runRooms(rawHotelIndex, options, streams) {
  const session = await requireSession("No saved search. Run `booking-cli search <destination> --checkin YYYY-MM-DD --checkout YYYY-MM-DD` first.");
  if (!Array.isArray(session.hotels) || session.hotels.length === 0) {
    throw new Error("Saved session has no hotels. Run a fresh search first.");
  }

  const hotelIndex = parseChoice(rawHotelIndex, "hotel");
  const hotel = session.hotels[hotelIndex - 1];
  if (!hotel) {
    throw new Error(`Hotel number must be between 1 and ${session.hotels.length}`);
  }

  const searchOptions = applyRoomOverrides(session.options, options);
  const roomOptions = await getAccommodationRoomOptions(hotel, searchOptions);
  if (roomOptions.length === 0) {
    throw new Error("No room options found for the selected hotel.");
  }

  const nextSession = await saveSession({
    ...session,
    step: "rooms",
    options: searchOptions,
    selectedHotelIndex: hotelIndex,
    selectedHotel: hotel,
    roomOptions,
  });

  if (options.json) {
    streams.output.write(`${JSON.stringify({ hotel, roomOptions, sessionPath: sessionPath() }, null, 2)}\n`);
    return 0;
  }

  streams.output.write(formatRoomResults(nextSession));
  return 0;
}

async function runBook(rawRoomIndex, options, streams) {
  const session = await requireSession("No saved room options. Run `booking-cli rooms <hotel-number>` first.");
  if (!Array.isArray(session.roomOptions) || session.roomOptions.length === 0) {
    throw new Error("Saved session has no room options. Run `booking-cli rooms <hotel-number>` first.");
  }

  const roomIndex = parseChoice(rawRoomIndex, "room");
  const roomOption = session.roomOptions[roomIndex - 1];
  if (!roomOption) {
    throw new Error(`Room option number must be between 1 and ${session.roomOptions.length}`);
  }

  await saveSession({
    ...session,
    step: "book",
    selectedRoomIndex: roomIndex,
    selectedRoomOption: roomOption,
    bookingUrl: roomOption.bookingUrl,
  });

  if (options.json) {
    streams.output.write(`${JSON.stringify({ bookingUrl: roomOption.bookingUrl, roomOption }, null, 2)}\n`);
    return 0;
  }

  streams.output.write(`Booking form:\n${roomOption.bookingUrl}\n`);
  return 0;
}

async function showSession(streams) {
  const session = await loadSession();
  if (!session) {
    streams.output.write("No saved booking-cli session.\n");
    return 0;
  }

  streams.output.write(formatSessionSummary(session));
  return 0;
}

function formatProbeSummary(probeResult) {
  const lines = [];
  lines.push(`Probe report: ${probeResult.reportPath}`);
  lines.push("");
  for (const result of probeResult.results) {
    const status = result.ok ? "ok" : "blocked";
    const httpStatus = result.httpStatus ? ` HTTP ${result.httpStatus}` : "";
    const challenge = result.challenge ? " challenge" : "";
    lines.push(`- ${result.surface}: ${status}${httpStatus}${challenge}`);
    if (result.findings?.length) {
      for (const finding of result.findings) {
        lines.push(`  ${finding}`);
      }
    }
    if (result.error) {
      lines.push(`  error: ${result.error}`);
    }
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function formatSearchResults(session, { showSource = false } = {}) {
  const lines = [];
  const options = session.options;
  const source = showSource ? ` via ${session.source ?? "unknown"}` : "";
  lines.push(`${options.destination}, ${options.checkin} -> ${options.checkout}, ${guestSummary(options)}`);
  lines.push("");
  lines.push(`Found ${session.hotels.length} hotels${source}:`);
  session.hotels.forEach((hotel, index) => {
    lines.push(`${String(index + 1).padStart(2, " ")}. ${formatHotelLine(hotel)}`);
  });
  lines.push("");
  lines.push("Next:");
  lines.push("  booking-cli rooms <hotel-number>");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function formatRoomResults(session) {
  const lines = [];
  lines.push(session.selectedHotel.name);
  lines.push("");
  lines.push(`Found ${session.roomOptions.length} room options:`);
  session.roomOptions.forEach((option, index) => {
    lines.push(`${String(index + 1).padStart(2, " ")}. ${formatRoomOptionLine(option)}`);
  });
  lines.push("");
  lines.push("Next:");
  lines.push("  booking-cli book <room-option-number>");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function formatSessionSummary(session) {
  const lines = [];
  lines.push(`Session: ${session.step ?? "unknown"}`);
  if (session.options) {
    lines.push(`${session.options.destination}, ${session.options.checkin} -> ${session.options.checkout}, ${guestSummary(session.options)}`);
  }
  if (Array.isArray(session.hotels)) {
    lines.push(`Hotels: ${session.hotels.length}`);
  }
  if (session.selectedHotel) {
    lines.push(`Selected hotel: ${session.selectedHotelIndex}. ${session.selectedHotel.name}`);
  }
  if (Array.isArray(session.roomOptions)) {
    lines.push(`Room options: ${session.roomOptions.length}`);
  }
  if (session.bookingUrl) {
    lines.push(`Booking form: ${session.bookingUrl}`);
  }
  lines.push(`State: ${sessionPath()}`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function withPositionalDestination(options, positionals) {
  if (options.destination || positionals.length === 0) {
    return options;
  }
  return {
    ...options,
    destination: positionals.join(" "),
  };
}

async function requireSession(message) {
  const session = await loadSession();
  if (!session) {
    throw new Error(message);
  }
  return session;
}

function parseChoice(value, name) {
  const text = String(value ?? "").trim();
  const parsed = Number.parseInt(text, 10);
  if (!Number.isInteger(parsed) || String(parsed) !== text || parsed < 1) {
    const example = name === "hotel" ? "booking-cli rooms 2" : "booking-cli book 1";
    throw new Error(`Pass a ${name} number, for example: ${example}`);
  }
  return parsed;
}

function applyRoomOverrides(savedOptions, options) {
  const next = { ...savedOptions };
  if (options.rooms != null) {
    next.rooms = parsePositiveInteger(options.rooms, "rooms");
  }
  if (options.wafToken) {
    next.wafToken = String(options.wafToken).trim();
  }
  return next;
}

function parsePositiveInteger(value, name) {
  const text = String(value).trim();
  const parsed = Number.parseInt(text, 10);
  if (!Number.isInteger(parsed) || String(parsed) !== text || parsed < 1) {
    throw new Error(`--${name} must be a positive integer`);
  }
  return parsed;
}

function guestSummary(options) {
  const parts = [
    `${options.adults} adult${options.adults === 1 ? "" : "s"}`,
    `${options.rooms} room${options.rooms === 1 ? "" : "s"}`,
  ];
  if (options.children) {
    parts.push(`${options.children} child${options.children === 1 ? "" : "ren"}`);
  }
  if (options.currency) {
    parts.push(options.currency);
  }
  return parts.join(", ");
}

async function promptForSearchOptions(options, streams) {
  const defaults = defaultStayDates();
  streams.output.write("Booking CLI\n\n");

  const prompt = streams.input.isTTY
    ? ttyPrompt(streams)
    : await pipedPrompt(streams);
  try {
    const destination = await prompt.ask("Destination", options.destination);
    const checkin = await prompt.ask("Check-in YYYY-MM-DD", options.checkin ?? defaults.checkin);
    const checkout = await prompt.ask("Check-out YYYY-MM-DD", options.checkout ?? defaults.checkout);
    const adults = await prompt.ask("Adults", options.adults ?? "2");
    const rooms = await prompt.ask("Rooms", options.rooms ?? "1");
    const currency = await prompt.ask("Currency, optional", options.currency ?? "");
    const children = await prompt.ask("Children", options.children ?? "0");
    const childrenAges = Number.parseInt(String(children || "0"), 10) > 0
      ? await prompt.ask("Children ages CSV", options.childrenAges ?? "")
      : options.childrenAges;

    return normalizeOptions({
      ...options,
      destination,
      checkin,
      checkout,
      adults,
      rooms,
      currency,
      children,
      childrenAges,
      backend: options.backend ?? "booking-direct",
    });
  } finally {
    prompt.close?.();
  }
}

function ttyPrompt(streams) {
  const rl = createInterface({ input: streams.input, output: streams.output });
  return {
    ask: (label, defaultValue) => askLine((question) => rl.question(question), label, defaultValue),
    close: () => rl.close(),
  };
}

async function pipedPrompt(streams) {
  let input = "";
  for await (const chunk of streams.input) {
    input += chunk;
  }

  const lines = input.split(/\r?\n/);
  return {
    ask(label, defaultValue) {
      const suffix = defaultValue ? ` [${defaultValue}]` : "";
      streams.output.write(`${label}${suffix}: `);
      const answer = lines.shift() ?? "";
      streams.output.write(`${answer}\n`);
      const value = answer.trim();
      return value || defaultValue;
    },
  };
}

async function askLine(questionFn, label, defaultValue) {
  const suffix = defaultValue ? ` [${defaultValue}]` : "";
  const answer = await questionFn(`${label}${suffix}: `);
  const value = answer.trim();
  return value || defaultValue;
}

function defaultStayDates() {
  return {
    checkin: isoDateFromNow(30),
    checkout: isoDateFromNow(32),
  };
}

function isoDateFromNow(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function helpText() {
  return `booking-cli

Search Booking.com hotel pages and print a URL that opens the selected property
with dates, rooms, adults, children, and currency prefilled.

Usage:
  booking-cli search Bali --checkin 2026-08-10 --checkout 2026-08-12 [options]
  booking-cli rooms <hotel-number> [--rooms N]
  booking-cli book <room-option-number>
  booking-cli show
  booking-cli reset
  booking-cli probe [--surface all|transport|web|autocomplete|graphql|demand-spec|demand-api|legacy]

Options:
  -d, --destination TEXT       Destination query, for example "Paris, France"
      --checkin YYYY-MM-DD     Check-in date
      --checkout YYYY-MM-DD    Check-out date
      --adults N               Adults, default 2
      --rooms N                Rooms, default 1
      --children N             Children count, default 0
      --children-ages CSV      Child ages, for example 5,8
      --currency CODE          Currency code, for example USD or EUR
      --backend NAME           Advanced: fixture, booking-direct, or rapidapi
      --dest-id ID             Optional Booking.com destination id override
      --dest-type TYPE         Optional Booking.com destination type override
      --waf-token TOKEN        Reuse an aws-waf-token for booking-direct research
      --surface NAME           Probe surface for the probe command
      --out PATH               Probe report path, default reports/booking-probe-*.md
      --limit N                Max results, default 10
      --select N               Alias for rooms/book numeric selection
      --json                   Print machine-readable JSON
  -h, --help                   Show this help

Environment:
  RAPIDAPI_KEY                 Required only when --backend rapidapi is used.

Notes:
  search saves the latest hotel list in .booking-cli/latest.json. rooms and book
  continue that saved flow, so you do not pass Booking.com internals around.
  probe is the current research path. It checks Booking.com-owned surfaces and
  writes a local report with status codes, challenge headers, and parseability.
  booking-direct is the current live research backend: Booking-owned GraphQL
  destination discovery, then direct Booking.com searchresults HTML parsing.
  rapidapi is kept only as an explicit comparator backend, not as the target
  implementation.
`;
}
