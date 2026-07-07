import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_HEADERS = {
  "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
};

export async function fetchText(url, { timeoutMs = 15000, headers = {}, method = "GET", body: requestBody } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method,
      headers: { ...DEFAULT_HEADERS, ...headers },
      body: requestBody,
      redirect: "follow",
      signal: controller.signal,
    });
    const responseBody = await response.text();
    return { response, body: responseBody };
  } finally {
    clearTimeout(timer);
  }
}

export function isBookingChallenge(response, body = "") {
  return response.status === 202
    || response.headers.get("x-amzn-waf-action") === "challenge"
    || /awswaf|challenge/i.test(body.slice(0, 1000));
}

export async function curlText(url, { timeoutMs = 15000 } = {}) {
  const { stdout } = await execFileAsync("curl", [
    "-sS",
    "-L",
    "--compressed",
    "-A",
    DEFAULT_HEADERS["user-agent"],
    "-H",
    `accept: ${DEFAULT_HEADERS.accept}`,
    "-H",
    `accept-language: ${DEFAULT_HEADERS["accept-language"]}`,
    url,
  ], {
    maxBuffer: 5 * 1024 * 1024,
    timeout: timeoutMs,
  });

  return stdout;
}

export async function curlFetchText(url, { timeoutMs = 15000, method = "GET", headers = {}, body } = {}) {
  const args = [
    "-sS",
    "-L",
    "--compressed",
    "-i",
    "-w",
    "\n__BOOKING_CLI_CURL_META__%{http_code} %{url_effective}\n",
    "-X",
    method,
    "-A",
    DEFAULT_HEADERS["user-agent"],
    "-H",
    `accept: ${headers.accept ?? DEFAULT_HEADERS.accept}`,
    "-H",
    `accept-language: ${headers["accept-language"] ?? DEFAULT_HEADERS["accept-language"]}`,
  ];

  for (const [key, value] of Object.entries(headers)) {
    if (!["accept", "accept-language"].includes(key.toLowerCase())) {
      args.push("-H", `${key}: ${value}`);
    }
  }

  if (body != null) {
    args.push("--data", body);
  }

  args.push(url);

  const { stdout } = await execFileAsync("curl", args, {
    maxBuffer: 5 * 1024 * 1024,
    timeout: timeoutMs,
  });

  return parseCurlOutput(stdout);
}

function parseCurlOutput(output) {
  const metaMarker = "\n__BOOKING_CLI_CURL_META__";
  const metaIndex = output.lastIndexOf(metaMarker);
  const withoutMeta = metaIndex === -1 ? output : output.slice(0, metaIndex);
  const meta = metaIndex === -1 ? "" : output.slice(metaIndex + metaMarker.length).trim();
  const [statusText, ...urlParts] = meta.split(/\s+/);
  const httpStatus = Number.parseInt(statusText, 10);

  const headerBlocks = withoutMeta.split(/\r?\n\r?\n(?=HTTP\/)/);
  const lastBlock = headerBlocks[headerBlocks.length - 1] ?? withoutMeta;
  const separator = lastBlock.search(/\r?\n\r?\n/);
  const rawHeaders = separator === -1 ? "" : lastBlock.slice(0, separator);
  const responseBody = separator === -1 ? lastBlock : lastBlock.slice(separator).replace(/^\r?\n\r?\n/, "");
  const headers = new Map();

  for (const line of rawHeaders.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }

  return {
    response: {
      status: Number.isInteger(httpStatus) ? httpStatus : 0,
      ok: httpStatus >= 200 && httpStatus < 300,
      url: urlParts.join(" "),
      headers: {
        get(name) {
          return headers.get(String(name).toLowerCase()) ?? null;
        },
      },
    },
    body: responseBody,
  };
}
