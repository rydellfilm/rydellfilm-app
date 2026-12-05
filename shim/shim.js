// Fristående läge för Android-appen: ersätter claude.use(...) med lokal lagring,
// Android-filsparning och Claude API med användarens egen nyckel.
import Anthropic from "@anthropic-ai/sdk";

const KEY_STORE = "anthropic-api-key";
const MODEL = "claude-opus-5-5";

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("rydellfilm-kvitton", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(id, blob) {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction("kv", "readwrite");
    t.objectStore("kv").put(blob, id);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}
async function idbGet(id) {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction("kv").objectStore("kv").get(id);
    t.onsuccess = () => res(t.result || null);
    t.onerror = () => rej(t.error);
  });
}
const urlCache = new Map();
async function kvUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await idbGet(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const db = {
  doc(path) {
    const k = "shimdb:" + path;
    return {
      async get() {
        const raw = localStorage.getItem(k);
        const v = raw ? JSON.parse(raw) : undefined;
        return { id: path.split("/").pop(), exists: !!v, data: () => v, metadata: { fromCache: false, hasPendingWrites: false } };
      },
      async set(v) { localStorage.setItem(k, JSON.stringify(v)); },
    };
  },
};

const user = { async id() { return "lokal"; } };

const assets = {
  async upload(blob, opts) {
    const id = newId();
    const typed = opts && opts.type && blob.type !== opts.type ? new Blob([blob], { type: opts.type }) : blob;
    await idbPut(id, typed);
    return { id, url: await kvUrl(id), sizeBytes: typed.size, contentType: typed.type };
  },
};

const downloads = {
  async save({ filename, data }) {
    let buf;
    if (typeof data === "string") buf = new TextEncoder().encode(data).buffer;
    else if (data instanceof Blob) buf = await data.arrayBuffer();
    else if (ArrayBuffer.isView(data)) buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    else buf = data;
    if (!window.Android || !window.Android.saveFile) throw { code: "unavailable", message: "Ingen Android-brygga" };
    const ok = window.Android.saveFile(filename, toB64(buf));
    if (!ok) throw { code: "unavailable", message: "Kunde inte spara filen" };
    return { status: "saved" };
  },
};

function parseJson(text) {
  try { return JSON.parse(text); } catch (e) {}
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) { try { return JSON.parse(m[1]); } catch (e) {} }
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
  throw new Error("ingen JSON");
}

async function ask(prompt, opts = {}) {
  const apiKey = localStorage.getItem(KEY_STORE);
  if (!apiKey) throw { code: "no_key", message: "Ingen API-nyckel" };
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const content = [];
  for (const img of [].concat(opts.images || [])) {
    const type = img.type || "image/jpeg";
    content.push({ type: "image", source: { type: "base64", media_type: type, data: toB64(await img.arrayBuffer()) } });
  }
  content.push({ type: "text", text: prompt });
  let res;
  try {
    res = await client.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low" },
        messages: [{ role: "user", content }],
      },
      { signal: opts.signal },
    );
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) throw { code: "cancelled", message: "Avbrutet" };
    if (e instanceof Anthropic.AuthenticationError) throw { code: "bad_key", message: "Fel API-nyckel" };
    if (e instanceof Anthropic.RateLimitError) throw { code: "rate_limited", message: "För många anrop" };
    if (e instanceof Anthropic.APIConnectionError) throw { code: "offline", message: "Ingen anslutning" };
    throw { code: "upstream_error", message: String((e && e.message) || e) };
  }
  if (res.stop_reason === "refusal") throw { code: "refused", message: "Claude avböjde" };
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return text;
}

const sample = Object.assign((input, opts) => ask(String(input), opts).then((text) => ({ text, truncated: false })), {
  async json(input, opts) {
    const text = await ask(String(input), opts);
    try { return parseJson(text); } catch (e) { throw { code: "invalid_json", message: "Svaret var inte JSON", text }; }
  },
  async limits() {
    return { maxPromptBytes: 262144, images: { maxCount: 5, maxInputBytes: 20e6, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"] } };
  },
});

const caps = { db, user, assets, downloads, sample };
window.ANDROID_APP = true;
window.KVURL = kvUrl;
window.claude = { use: async (name) => caps[name] || null };
