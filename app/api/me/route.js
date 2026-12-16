import { json, viewer } from "../../../lib/http.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  return json({ ok: true });
}
