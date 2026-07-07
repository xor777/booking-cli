const OPTION_ALIASES = new Map([
  ["-d", "destination"],
  ["--destination", "destination"],
  ["--where", "destination"],
  ["--checkin", "checkin"],
  ["--checkout", "checkout"],
  ["--adults", "adults"],
  ["--rooms", "rooms"],
  ["--children", "children"],
  ["--children-ages", "childrenAges"],
  ["--currency", "currency"],
  ["--backend", "backend"],
  ["--dest-id", "destId"],
  ["--dest-type", "destType"],
  ["--waf-token", "wafToken"],
  ["--surface", "surface"],
  ["--out", "out"],
  ["--limit", "limit"],
  ["--select", "select"],
  ["--json", "json"],
  ["--help", "help"],
  ["-h", "help"],
]);

const BOOLEAN_OPTIONS = new Set(["json", "help"]);
const COMMANDS = new Set(["search", "rooms", "book", "show", "reset", "probe", "ui", "help"]);

export function parseArgs(argv) {
  const args = [...argv];
  let command = "search";
  const positionals = [];

  if (args[0] && !args[0].startsWith("-")) {
    const first = args.shift();
    if (COMMANDS.has(first)) {
      command = first;
    } else {
      positionals.push(first);
    }
  }

  const options = {};

  for (let i = 0; i < args.length; i += 1) {
    const raw = args[i];
    if (!raw.startsWith("-")) {
      positionals.push(raw);
      continue;
    }

    const [flag, inlineValue] = raw.split("=", 2);
    const key = OPTION_ALIASES.get(flag);

    if (!key) {
      throw new Error(`Unknown option: ${flag}`);
    }

    if (BOOLEAN_OPTIONS.has(key)) {
      options[key] = true;
      continue;
    }

    const value = inlineValue ?? args[i + 1];
    if (value == null || value.startsWith("--")) {
      throw new Error(`Option ${flag} requires a value`);
    }
    if (inlineValue == null) {
      i += 1;
    }
    options[key] = value;
  }

  return { command, options, positionals };
}

export function normalizeOptions(options) {
  const normalized = {
    destination: stringOption(options.destination, "destination"),
    checkin: dateOption(options.checkin, "checkin"),
    checkout: dateOption(options.checkout, "checkout"),
    adults: intOption(options.adults, "adults", 2, { min: 1 }),
    rooms: intOption(options.rooms, "rooms", 1, { min: 1 }),
    children: intOption(options.children, "children", 0, { min: 0 }),
    childrenAges: parseChildrenAges(options.childrenAges),
    currency: options.currency ? String(options.currency).trim().toUpperCase() : undefined,
    backend: options.backend ? String(options.backend).trim().toLowerCase() : "booking-direct",
    destId: options.destId ? String(options.destId).trim() : undefined,
    destType: options.destType ? String(options.destType).trim().toLowerCase() : undefined,
    wafToken: options.wafToken ? String(options.wafToken).trim() : undefined,
    limit: intOption(options.limit, "limit", 10, { min: 1, max: 25 }),
    select: options.select ? intOption(options.select, "select", undefined, { min: 1 }) : undefined,
    json: Boolean(options.json),
  };

  if (Date.parse(normalized.checkout) <= Date.parse(normalized.checkin)) {
    throw new Error("--checkout must be after --checkin");
  }

  if (normalized.childrenAges.length > 0 && normalized.children === 0) {
    normalized.children = normalized.childrenAges.length;
  }

  if (normalized.children > 0 && normalized.childrenAges.length > 0 && normalized.children !== normalized.childrenAges.length) {
    throw new Error("--children must match the number of --children-ages entries");
  }

  if (normalized.currency && !/^[A-Z]{3}$/.test(normalized.currency)) {
    throw new Error("--currency must be an ISO 4217 code like USD or EUR");
  }

  const supportedBackends = new Set(["booking-direct", "rapidapi", "fixture"]);
  if (!supportedBackends.has(normalized.backend)) {
    throw new Error(`--backend must be one of: ${[...supportedBackends].join(", ")}`);
  }

  if (normalized.backend === "booking-direct") {
    if ((normalized.destId && !normalized.destType) || (!normalized.destId && normalized.destType)) {
      throw new Error("--dest-id and --dest-type must be passed together");
    }
  }

  return normalized;
}

export function normalizeProbeOptions(options) {
  const normalized = {
    destination: options.destination ? String(options.destination).trim() : "Paris, France",
    checkin: options.checkin ? dateOption(options.checkin, "checkin") : "2026-08-10",
    checkout: options.checkout ? dateOption(options.checkout, "checkout") : "2026-08-12",
    adults: intOption(options.adults, "adults", 2, { min: 1 }),
    rooms: intOption(options.rooms, "rooms", 1, { min: 1 }),
    children: intOption(options.children, "children", 0, { min: 0 }),
    childrenAges: parseChildrenAges(options.childrenAges),
    currency: options.currency ? String(options.currency).trim().toUpperCase() : "USD",
    surface: options.surface ? String(options.surface).trim().toLowerCase() : "all",
    out: options.out ? String(options.out).trim() : undefined,
    json: Boolean(options.json),
  };

  if (!normalized.destination) {
    throw new Error("--destination cannot be empty");
  }

  if (Date.parse(normalized.checkout) <= Date.parse(normalized.checkin)) {
    throw new Error("--checkout must be after --checkin");
  }

  if (normalized.childrenAges.length > 0 && normalized.children === 0) {
    normalized.children = normalized.childrenAges.length;
  }

  const supportedSurfaces = new Set(["all", "transport", "web", "autocomplete", "graphql", "demand-spec", "demand-api", "legacy"]);
  if (!supportedSurfaces.has(normalized.surface)) {
    throw new Error(`--surface must be one of: ${[...supportedSurfaces].join(", ")}`);
  }

  return normalized;
}

function stringOption(value, name) {
  const stringValue = value == null ? "" : String(value).trim();
  if (!stringValue) {
    throw new Error(`--${name} is required`);
  }
  return stringValue;
}

function dateOption(value, name) {
  const stringValue = stringOption(value, name);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stringValue) || Number.isNaN(Date.parse(stringValue))) {
    throw new Error(`--${name} must use YYYY-MM-DD`);
  }
  return stringValue;
}

function intOption(value, name, defaultValue, { min, max } = {}) {
  if (value == null || value === "") {
    return defaultValue;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || String(parsed) !== String(value).trim()) {
    throw new Error(`--${name} must be an integer`);
  }
  if (min != null && parsed < min) {
    throw new Error(`--${name} must be >= ${min}`);
  }
  if (max != null && parsed > max) {
    throw new Error(`--${name} must be <= ${max}`);
  }
  return parsed;
}

function parseChildrenAges(value) {
  if (value == null || String(value).trim() === "") {
    return [];
  }

  return String(value)
    .split(",")
    .map((item) => {
      const age = Number.parseInt(item.trim(), 10);
      if (!Number.isInteger(age) || age < 0 || age > 17) {
        throw new Error("--children-ages must contain comma-separated ages from 0 to 17");
      }
      return age;
    });
}
