import { readPlayers, writePlayers } from "../../../lib/data.mjs";
import { json, readJson, viewer } from "../../../lib/http.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const row = await readPlayers(who.owner);
  return json({ players: row.players || [], updatedAt: row.updatedAt || "" });
}

export async function PUT(request) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const body = await readJson(request);
  if (body.error) return body.error;
  const saved = await writePlayers(who.owner, body.value || {});
  return json({ players: saved.players || [], updatedAt: saved.updatedAt || "" });
}
