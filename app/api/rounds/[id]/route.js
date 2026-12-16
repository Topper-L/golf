import { deleteRound, readRound, writeRound } from "../../../../lib/data.mjs";
import { json, readJson, roundIdOk, viewer } from "../../../../lib/http.mjs";

export const dynamic = "force-dynamic";

async function idFrom(params) {
  const value = await params;
  return value.id;
}

export async function GET(request, { params }) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const id = await idFrom(params);
  if (!roundIdOk(id)) return json({ error: "bad id" }, 400);
  const round = await readRound(who.owner, id);
  if (!round) return json({ error: "not found" }, 404);
  return json(round);
}

export async function PUT(request, { params }) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const id = await idFrom(params);
  if (!roundIdOk(id)) return json({ error: "bad id" }, 400);
  const body = await readJson(request);
  if (body.error) return body.error;
  return json(await writeRound(who.owner, id, body.value));
}

export async function DELETE(request, { params }) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const id = await idFrom(params);
  if (!roundIdOk(id)) return json({ error: "bad id" }, 400);
  if (!request.headers.get("sec-fetch-site") && (!request.headers.get("origin") || request.headers.get("origin") === "null")) {
    return json({ error: "forbidden" }, 403);
  }
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return json({ error: "forbidden" }, 403);
  await deleteRound(who.owner, id);
  return json({ ok: true });
}
