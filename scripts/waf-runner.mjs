import { readFile } from "node:fs/promises";
import vm from "node:vm";

const challengeHtmlPath = new URL("../reports/raw/chrome136-challenge.html", import.meta.url);
const challengeJsPath = new URL("../reports/raw/awswaf-challenge.js", import.meta.url);

const html = await readFile(challengeHtmlPath, "utf8");
const challengeJs = await readFile(challengeJsPath, "utf8");
const gokuProps = extractGokuProps(html);
const cookieJar = new Map();
const localStore = new Map();
const logs = [];

function log(event, data = {}) {
  logs.push({ event, data });
}

function storage() {
  return {
    getItem(key) {
      return localStore.has(key) ? localStore.get(key) : null;
    },
    setItem(key, value) {
      localStore.set(String(key), String(value));
    },
    removeItem(key) {
      localStore.delete(String(key));
    },
  };
}

class Element {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.style = {};
    this.attributes = new Map();
    this.contentWindow = undefined;
    this.contentDocument = undefined;
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    this.children = this.children.filter((item) => item !== child);
    return child;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
  }

  getAttribute(name) {
    return this.attributes.get(String(name)) ?? null;
  }

  getContext(type) {
    log("canvas.getContext", { type });
    if (type === "2d") {
      return {
        fillRect() {},
        clearRect() {},
        getImageData() {
          return { data: new Uint8ClampedArray(4) };
        },
        putImageData() {},
        createImageData() {
          return { data: new Uint8ClampedArray(4) };
        },
        setTransform() {},
        drawImage() {},
        save() {},
        restore() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        stroke() {},
        fill() {},
        measureText() {
          return { width: 1 };
        },
        fillText() {},
        strokeText() {},
      };
    }
    return null;
  }

  toDataURL() {
    return "data:image/png;base64,";
  }

  getBoundingClientRect() {
    return { x: 0, y: 0, width: 1, height: 1, top: 0, right: 1, bottom: 1, left: 0 };
  }

  addEventListener(type) {
    log("element.addEventListener", { tagName: this.tagName, type });
  }

  removeEventListener() {}
}

class FileReaderStub {
  constructor() {
    this.result = null;
    this.onload = null;
    this.onerror = null;
    this.readyState = 0;
  }

  readAsDataURL(blob) {
    this.readyState = 1;
    Promise.resolve()
      .then(async () => {
        const bytes = blob?.arrayBuffer ? Buffer.from(await blob.arrayBuffer()) : Buffer.from([]);
        const type = blob?.type || "application/octet-stream";
        this.readyState = 2;
        this.result = `data:${type};base64,${bytes.toString("base64")}`;
        this.onload?.({ target: this });
      })
      .catch((error) => {
        this.readyState = 2;
        this.error = error;
        this.onerror?.({ target: this });
      });
  }

  readAsArrayBuffer(blob) {
    this.readyState = 1;
    Promise.resolve()
      .then(async () => {
        this.readyState = 2;
        this.result = blob?.arrayBuffer ? await blob.arrayBuffer() : new ArrayBuffer(0);
        this.onload?.({ target: this });
      })
      .catch((error) => {
        this.readyState = 2;
        this.error = error;
        this.onerror?.({ target: this });
      });
  }

  readAsText(blob) {
    this.readyState = 1;
    Promise.resolve()
      .then(async () => {
        this.readyState = 2;
        this.result = blob?.text ? await blob.text() : "";
        this.onload?.({ target: this });
      })
      .catch((error) => {
        this.readyState = 2;
        this.error = error;
        this.onerror?.({ target: this });
      });
  }
}

const document = {
  readyState: "loading",
  body: new Element("body"),
  documentElement: new Element("html"),
  referrer: "https://www.booking.com/",
  visibilityState: "visible",
  createElement(tagName) {
    const element = new Element(tagName);
    if (tagName === "iframe") {
      element.contentWindow = windowObject;
      element.contentDocument = document;
    }
    return element;
  },
  createTextNode(value) {
    return { nodeType: 3, textContent: String(value) };
  },
  getElementById(id) {
    if (id === "challenge-container") return this.body;
    return null;
  },
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
  addEventListener(type, listener) {
    log("document.addEventListener", { type });
  },
  removeEventListener() {},
  get cookie() {
    return [...cookieJar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
  },
  set cookie(value) {
    log("document.cookie.set", { value });
    const [pair] = String(value).split(";");
    const eq = pair.indexOf("=");
    if (eq !== -1) {
      cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  },
};

const plugins = [];
plugins.item = () => null;
const mimeTypes = [];
mimeTypes.item = () => null;

const locationObject = new URL("https://www.booking.com/searchresults.html?ss=Paris%2C%20France&checkin=2026-08-10&checkout=2026-08-12&group_adults=2&no_rooms=1&group_children=0&selected_currency=USD");
locationObject.reload = (force) => log("location.reload", { force });

async function loggingFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  const bodyInfo = await describeBody(init.body);
  log("fetch", {
    url,
    method: init.method ?? "GET",
    headers: init.headers ?? {},
    body: bodyInfo,
  });
  const response = await fetch(input, init);
  let bodySample;
  try {
    bodySample = (await response.clone().text()).slice(0, 500);
  } catch (error) {
    bodySample = `<<unreadable: ${error?.message ?? error}>>`;
  }
  log("fetch.response", {
    url,
    status: response.status,
    contentType: response.headers.get("content-type"),
    wafAction: response.headers.get("x-amzn-waf-action"),
    bodySample,
  });
  return response;
}

async function describeBody(body) {
  if (body == null) {
    return undefined;
  }

  if (body instanceof FormData) {
    const fields = [];
    for (const [key, value] of body.entries()) {
      if (typeof value === "string") {
        fields.push({ key, valueSample: value.slice(0, 300), length: value.length });
      } else if (value instanceof Blob) {
        fields.push({
          key,
          blob: true,
          type: value.type,
          size: value.size,
          textSample: (await value.text()).slice(0, 300),
        });
      } else {
        fields.push({ key, type: typeof value, valueSample: String(value).slice(0, 300) });
      }
    }
    return { type: "FormData", fields };
  }

  return { type: typeof body, sample: String(body).slice(0, 300) };
}

const navigatorObject = {
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
  language: "en-US",
  languages: ["en-US", "en"],
  platform: "MacIntel",
  hardwareConcurrency: 8,
  maxTouchPoints: 0,
  webdriver: false,
  cookieEnabled: true,
  permissions: {
    async query(value) {
      log("navigator.permissions.query", value);
      return { state: "prompt" };
    },
  },
  plugins: [],
  mimeTypes,
};

const windowObject = {
  awsWafCookieDomainList: ["booking.com"],
  gokuProps,
  document,
  navigator: navigatorObject,
  location: locationObject,
  localStorage: storage(),
  sessionStorage: storage(),
  performance,
  screen: {
    width: 1280,
    height: 720,
    availWidth: 1280,
    availHeight: 680,
    colorDepth: 24,
    pixelDepth: 24,
  },
  devicePixelRatio: 2,
  scrollX: 0,
  scrollY: 0,
  crypto: globalThis.crypto,
  fetch: loggingFetch,
  Headers,
  Request,
  Response,
  URL,
  URLSearchParams,
  TextEncoder,
  TextDecoder,
  ArrayBuffer,
  Uint8Array,
  Uint16Array,
  Uint32Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Float32Array,
  Float64Array,
  DataView,
  Blob,
  FormData,
  FileReader: FileReaderStub,
  Promise,
  Math,
  Date,
  JSON,
  RegExp,
  Error,
  TypeError,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  atob: (value) => Buffer.from(value, "base64").toString("binary"),
  btoa: (value) => Buffer.from(value, "binary").toString("base64"),
  addEventListener(type) {
    log("window.addEventListener", { type });
  },
  removeEventListener() {},
  getComputedStyle() {
    return {};
  },
};
windowObject.navigator.plugins = plugins;

windowObject.window = windowObject;
windowObject.self = windowObject;
windowObject.globalThis = windowObject;
document.defaultView = windowObject;

const sandbox = {
  ...windowObject,
  console: {
    log: (...args) => log("console.log", { args }),
    warn: (...args) => log("console.warn", { args }),
    error: (...args) => log("console.error", { args }),
  },
};

const context = vm.createContext(sandbox);

try {
  vm.runInContext(challengeJs, context, { timeout: 10000, filename: "challenge.js" });
  const hasIntegration = Boolean(context.window.AwsWafIntegration);
  log("integration.loaded", { hasIntegration });
  if (hasIntegration) {
    const forceRefresh = await context.window.AwsWafIntegration.checkForceRefresh();
    log("integration.checkForceRefresh", { forceRefresh });
    const token = forceRefresh
      ? await context.window.AwsWafIntegration.forceRefreshToken()
      : await context.window.AwsWafIntegration.getToken({ timeoutMs: 15000 });
    log("integration.token", { token });
  }
} catch (error) {
  log("runner.error", {
    name: error?.name,
    message: error?.message,
    stack: String(error?.stack ?? "").split("\n").slice(0, 6).join("\n"),
  });
}

console.log(JSON.stringify({
  cookies: Object.fromEntries(cookieJar),
  localStorage: Object.fromEntries(localStore),
  logs,
}, null, 2));
process.exit(0);

function extractGokuProps(source) {
  const marker = "window.gokuProps =";
  const start = source.indexOf(marker);
  if (start === -1) throw new Error("gokuProps marker not found");
  const objectStart = source.indexOf("{", start);
  const objectEnd = source.indexOf("};", objectStart);
  if (objectStart === -1 || objectEnd === -1) throw new Error("gokuProps object not found");
  return JSON.parse(source.slice(objectStart, objectEnd + 1));
}
