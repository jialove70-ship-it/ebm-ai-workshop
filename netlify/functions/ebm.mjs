// Both production and deploy previews use the same polling service.
export const config = {
  path: ["/api/create", "/api/control", "/api/state", "/api/vote", "/api/health"]
};

const service = "https://ebm-ai-live-jia.jia-love70.chatgpt.site";
const fields = {
  "/api/create": ["room", "secret"],
  "/api/control": ["room", "secret", "n", "action"],
  "/api/state": ["room", "voter"],
  "/api/vote": ["room", "voter", "n", "round", "choice"]
};
const headers = {
  "Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};
const fail = (status, error, message) => Response.json({ error, message }, { status, headers });

async function readObject(message, limit) {
  if (Number(message.headers.get("Content-Length")) > limit) throw new RangeError();
  const bytes = new Uint8Array(limit);
  const reader = message.body.getReader();
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > limit) {
      await reader.cancel();
      throw new RangeError();
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  const object = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
  if (!object || typeof object !== "object" || Array.isArray(object)) throw new TypeError();
  return object;
}

export default async function ebm(request) {
  const { pathname, origin } = new URL(request.url);
  if (!config.path.includes(pathname)) return fail(404, "route", "找不到這項服務。");
  const from = request.headers.get("Origin");
  const site = request.headers.get("Sec-Fetch-Site");
  if ((from !== null && from !== origin) || (site && !["same-origin", "none"].includes(site)))
    return fail(403, "origin", "請在此網站開啟投票。");
  const method = pathname === "/api/health" ? "GET" : "POST";
  if (request.method !== method) return fail(405, "method", "不支援這種請求方式。");

  // Never copy browser headers, cookies, query parameters or a redirect target.
  const options = { method, credentials: "omit", redirect: "error" };
  if (method === "POST") {
    const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (type !== "text/plain" && type !== "application/json")
      return fail(415, "type", "不支援這種資料格式。");
    try {
      const payload = await readObject(request, 2048);
      const data = {};
      for (const key of fields[pathname]) data[key] = payload[key];
      options.body = JSON.stringify(data);
      options.headers = { "Content-Type": "text/plain;charset=UTF-8" };
    } catch (error) {
      if (error instanceof RangeError) return fail(413, "size", "投票資料過大。");
      return fail(400, "body", "無法讀取投票資料，請重新送出。");
    }
  }

  let upstream;
  try {
    options.signal = AbortSignal.timeout(8000);
    upstream = await fetch(service + pathname, options);
    const data = await readObject(upstream, 8192);
    return Response.json(data, { status: upstream.status, headers });
  } catch {
    const status = upstream?.status >= 400 ? upstream.status : options.signal?.aborted ? 504 : 502;
    return fail(status, "unavailable", "投票服務暫時無法使用，請稍後重試。");
  }
}
