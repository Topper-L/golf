import { writeHole } from "../../../../../../lib/data.mjs";
import { holeOk, json, readJson, roundIdOk, viewer } from "../../../../../../lib/http.mjs";

export const dynamic = "force-dynamic";

export async function PUT(request, { params }) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const value = await params;
  if (!roundIdOk(value.id) || !holeOk(value.hole)) return json({ error: "bad id" }, 400);
  const body = await readJson(request);
  if (body.error) return body.error;
  return json(await writeHole(who.owner, value.id, Number(value.hole), body.value));
}
