import { readTotals, writeTotals } from "../../../lib/data.mjs";
import { json, readJson, viewer } from "../../../lib/http.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const row = await readTotals(who.owner);
  return json({ totals: row.totals || {}, moneyStart: row.moneyStart || "", updatedAt: row.updatedAt || "" });
}

export async function PUT(request) {
  const who = await viewer(request);
  if (who instanceof Response) return who;
  const body = await readJson(request);
  if (body.error) return body.error;
  const saved = await writeTotals(who.owner, body.value || {});
  return json({ totals: saved.totals || {}, moneyStart: saved.moneyStart || "", updatedAt: saved.updatedAt || "" });
}
