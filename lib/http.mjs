import { requireIdentity } from "../cursor/identity.js";

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "private, no-store" };

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export function dataOwner(identity) {
  if (!identity || identity.verified === false) return "";
  let id = "";
  if (identity.kind === "key") {
    if (typeof identity.ownerUserId !== "number") return "";
    id = "user:" + identity.ownerUserId;
  } else if (identity.kind === "person" && identity.sub) {
    id = identity.sub;
  }
  if (!id) return "";
  return identity.stage === "preview" ? "preview:" + id : id;
}

export async function viewer(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  const owner = dataOwner(identity);
  if (!owner) return json({ error: "forbidden" }, 403);
  return { identity, owner };
}

export function sameSite(request) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = request.headers.get("origin");
  return !!origin && origin !== "null";
}

export async function readJson(request) {
  if (!sameSite(request)) return { error: json({ error: "forbidden" }, 403) };
  const claimed = Number(request.headers.get("content-length") || 0);
  if (claimed > 1000000) return { error: json({ error: "too large" }, 413) };
  const text = await request.text();
  if (text.length > 1000000) return { error: json({ error: "too large" }, 413) };
  try { return { value: JSON.parse(text || "{}") }; } catch (e) { return { error: json({ error: "bad json" }, 400) }; }
}

export function roundIdOk(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
}

export function holeOk(hole) {
  return /^[0-9]+$/.test(String(hole)) && Number(hole) >= 0 && Number(hole) <= 35;
}

export function stamp(value) {
  const time = Date.parse(value || "");
  if (!time) return new Date().toISOString();
  return new Date(time).toISOString();
}
