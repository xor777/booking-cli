import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBookingSearchUrl } from "../url.js";
import { curlFetchText, fetchText, isBookingChallenge } from "../http.js";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

export async function runProbe(options) {
  const surfaces = selectSurfaces(options.surface);
  const results = [];

  for (const surface of surfaces) {
    results.push(await runSurfaceProbe(surface, options));
  }

  const reportPath = await writeReport(options, results);
  return {
    generatedAt: new Date().toISOString(),
    reportPath,
    options,
    results,
  };
}

function selectSurfaces(surface) {
  const all = ["demand-spec", "demand-api", "transport", "web", "autocomplete", "graphql", "legacy"];
  return surface === "all" ? all : [surface];
}

async function runSurfaceProbe(surface, options) {
  try {
    switch (surface) {
      case "demand-spec":
        return await probeDemandSpec();
      case "demand-api":
        return await probeDemandApi(options);
      case "transport":
        return await probeTransport(options);
      case "web":
        return await probeBookingWeb(options);
      case "autocomplete":
        return await probeAutocomplete(options);
      case "graphql":
        return await probeGraphql();
      case "legacy":
        return await probeLegacy();
      default:
        throw new Error(`Unsupported surface: ${surface}`);
    }
  } catch (error) {
    return {
      surface,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      findings: [],
    };
  }
}

async function probeTransport(options) {
  const url = buildBookingSearchUrl(options);
  const fetchResult = await fetchText(url, { timeoutMs: 15000 });
  const curlResult = await curlFetchText(url, { timeoutMs: 15000 });
  const fetchChallenge = isBookingChallenge(fetchResult.response, fetchResult.body);
  const curlChallenge = isBookingChallenge(curlResult.response, curlResult.body);

  return {
    surface: "transport",
    ok: fetchResult.response.ok && curlResult.response.ok && !fetchChallenge && !curlChallenge,
    httpStatus: fetchResult.response.status,
    finalUrl: fetchResult.response.url,
    challenge: fetchChallenge || curlChallenge,
    headers: interestingHeaders(fetchResult.response),
    findings: [
      `node_fetch_status=${fetchResult.response.status} challenge=${fetchChallenge}`,
      `curl_status=${curlResult.response.status} challenge=${curlChallenge}`,
      `curl_headers=${JSON.stringify(interestingHeaders(curlResult.response))}`,
      `node_body_sample=${sample(fetchResult.body)}`,
      `curl_body_sample=${sample(curlResult.body)}`,
    ],
  };
}

async function probeDemandSpec() {
  const url = "https://developers.booking.com/_spec/demand/docs/open-api/3.2/demand-api.json";
  const { response, body } = await fetchText(url, { timeoutMs: 15000 });
  const result = baseResult("demand-spec", response, body);
  result.url = url;

  if (!response.ok) {
    result.findings.push("Official OpenAPI spec was not reachable.");
    return result;
  }

  const spec = JSON.parse(body);
  result.ok = true;
  result.findings.push(`title=${spec.info?.title ?? "unknown"} version=${spec.info?.version ?? "unknown"}`);
  result.findings.push(`servers=${(spec.servers ?? []).map((server) => server.url).join(", ")}`);
  result.findings.push(`security=${JSON.stringify(spec.security ?? [])}`);
  result.findings.push(`paths=${Object.keys(spec.paths ?? {}).filter((path) => path.includes("accommodations") || path.includes("orders")).join(", ")}`);
  return result;
}

async function probeDemandApi(options) {
  const url = "https://demandapi-sandbox.booking.com/3.2/accommodations/search";
  const body = JSON.stringify({
    booker: { country: "us", platform: "desktop" },
    checkin: options.checkin,
    checkout: options.checkout,
    guests: {
      number_of_adults: options.adults,
      number_of_rooms: options.rooms,
      children: options.childrenAges,
    },
    city: -1456928,
    rows: 1,
  });

  const { response, body: responseBody } = await fetchText(url, {
    timeoutMs: 15000,
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
    },
    method: "POST",
    body,
  });

  const result = baseResult("demand-api", response, responseBody);
  result.url = url;
  result.ok = response.status === 401 || response.status === 403;
  result.findings.push("Unauthenticated sandbox request should fail; this confirms partner auth is required.");
  result.findings.push(`body_sample=${sample(responseBody)}`);
  return result;
}

async function probeBookingWeb(options) {
  const url = buildBookingSearchUrl(options);
  const { response, body } = await fetchText(url, { timeoutMs: 15000 });
  const result = baseResult("web", response, body);
  result.url = url;
  result.ok = response.ok && !result.challenge;
  result.findings.push(`hotel_link_count=${countMatches(body, /booking\.com\/hotel\//gi)}`);
  result.findings.push(`body_sample=${sample(body)}`);
  return result;
}

async function probeAutocomplete(options) {
  const url = new URL("https://www.booking.com/autocomplete");
  url.searchParams.set("lang", "en");
  url.searchParams.set("aid", "304142");
  url.searchParams.set("term", options.destination);

  const { response, body } = await fetchText(url.toString(), { timeoutMs: 15000 });
  const result = baseResult("autocomplete", response, body);
  result.url = url.toString();
  result.ok = response.ok && !result.challenge;
  result.findings.push(`json_like=${looksJson(body)}`);
  result.findings.push(`body_sample=${sample(body)}`);
  return result;
}

async function probeGraphql() {
  const url = "https://www.booking.com/dml/graphql?lang=en-gb";
  const payload = JSON.stringify({
    query: "query BookingCliProbe { __typename }",
  });
  const { response, body } = await fetchText(url, {
    timeoutMs: 15000,
    method: "POST",
    body: payload,
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
      "origin": "https://www.booking.com",
      "referer": "https://www.booking.com/searchresults.en-gb.html",
      "user-agent": USER_AGENT,
    },
  });

  const result = baseResult("graphql", response, body);
  result.url = url;
  result.ok = response.ok && !result.challenge && looksJson(body);
  result.findings.push(`json_like=${looksJson(body)}`);
  result.findings.push(`body_sample=${sample(body)}`);
  return result;
}

async function probeLegacy() {
  const url = "https://distribution-xml.booking.com/2.4/json/hotels";
  const { response, body } = await fetchText(url, { timeoutMs: 15000 });
  const result = baseResult("legacy", response, body);
  result.url = url;
  result.ok = response.status === 401 || response.status === 403;
  result.findings.push("Legacy/distribution endpoint is probed only to classify auth requirements.");
  result.findings.push(`body_sample=${sample(body)}`);
  return result;
}

function baseResult(surface, response, body) {
  const challenge = isBookingChallenge(response, body);
  return {
    surface,
    ok: false,
    httpStatus: response.status,
    finalUrl: response.url,
    challenge,
    headers: interestingHeaders(response),
    findings: [],
  };
}

function interestingHeaders(response) {
  const wanted = [
    "server",
    "content-type",
    "x-amzn-waf-action",
    "x-cache",
    "x-request-id",
    "location",
  ];
  const headers = {};
  for (const name of wanted) {
    const value = response.headers.get(name);
    if (value) {
      headers[name] = value;
    }
  }
  return headers;
}

async function writeReport(options, results) {
  const reportPath = resolveReportPath(options.out);
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, renderReport(options, results), "utf8");
  return relative(rootDir, reportPath);
}

function resolveReportPath(out) {
  if (out) {
    const resolved = resolve(rootDir, out);
    if (!resolved.startsWith(`${rootDir}/`) && resolved !== rootDir) {
      throw new Error("--out must stay inside cli-exp");
    }
    return resolved;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return resolve(rootDir, "reports", `booking-probe-${stamp}.md`);
}

function renderReport(options, results) {
  const lines = [];
  lines.push("# Booking.com Probe Report");
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Input");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(options, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## Results");
  lines.push("");

  for (const result of results) {
    lines.push(`### ${result.surface}`);
    lines.push("");
    lines.push(`- ok: ${result.ok}`);
    if (result.httpStatus) lines.push(`- http_status: ${result.httpStatus}`);
    if (result.url) lines.push(`- url: ${result.url}`);
    if (result.finalUrl) lines.push(`- final_url: ${result.finalUrl}`);
    lines.push(`- challenge: ${Boolean(result.challenge)}`);
    if (Object.keys(result.headers ?? {}).length > 0) {
      lines.push(`- headers: ${JSON.stringify(result.headers)}`);
    }
    if (result.error) lines.push(`- error: ${result.error}`);
    for (const finding of result.findings ?? []) {
      lines.push(`- ${finding}`);
    }
    lines.push("");
  }

  lines.push("## Interpretation");
  lines.push("");
  lines.push("- Demand API success without credentials is not expected; 401/403 means official partner auth is required.");
  lines.push("- `x-amzn-waf-action: challenge` on `www.booking.com` means plain HTTP client access is blocked before application data is returned.");
  lines.push("- If `dml/graphql` is also challenged, reverse engineering the GraphQL payload alone is not enough; transport/session acceptance is the blocker.");
  lines.push("- This report does not solve CAPTCHA or bypass WAF. It classifies the current observable boundary for go/no-go.");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function countMatches(value, pattern) {
  return [...String(value).matchAll(pattern)].length;
}

function looksJson(value) {
  const trimmed = String(value).trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function sample(value) {
  return JSON.stringify(String(value).replace(/\s+/g, " ").trim().slice(0, 300));
}
