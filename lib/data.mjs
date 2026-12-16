import { sql } from "./db.mjs";
import { stamp } from "./http.mjs";

function parse(text, fallback) {
  try { return JSON.parse(text); } catch (e) { return fallback; }
}

async function holeMap(owner, id) {
  const rows = await sql(
    "select hole, scores, marks, updated_at from holes where owner = $1 and round_id = $2 order by hole",
    [owner, id]
  );
  const holes = {};
  rows.forEach((row) => {
    holes[String(row.hole)] = {
      scores: parse(row.scores, []),
      marks: parse(row.marks, []),
      updatedAt: new Date(row.updated_at).toISOString()
    };
  });
  return holes;
}

function overlay(round, holes) {
  const copy = Object.assign({}, round || {});
  copy.scores = (copy.scores || []).map((row) => (row || []).slice());
  copy.marks = (copy.marks || []).map((row) => (row || []).slice());
  Object.keys(holes).forEach((hole) => {
    const cell = holes[hole];
    (cell.scores || []).forEach((score, i) => {
      if (!copy.scores[i]) copy.scores[i] = [];
      copy.scores[i][Number(hole)] = score;
    });
    (cell.marks || []).forEach((mark, i) => {
      if (!copy.marks[i]) copy.marks[i] = [];
      copy.marks[i][Number(hole)] = mark;
    });
  });
  return copy;
}

export async function listRounds(owner) {
  const rows = await sql("select id, body, updated_at from rounds where owner = $1 order by updated_at desc", [owner]);
  const out = [];
  for (const row of rows) {
    const holes = await holeMap(owner, row.id);
    out.push({
      id: row.id,
      round: overlay(parse(row.body, {}), holes),
      holes,
      updatedAt: new Date(row.updated_at).toISOString()
    });
  }
  return out;
}

export async function readRound(owner, id) {
  const rows = await sql("select id, body, updated_at from rounds where owner = $1 and id = $2", [owner, id]);
  if (!rows.length) return null;
  const holes = await holeMap(owner, id);
  return {
    id,
    round: overlay(parse(rows[0].body, {}), holes),
    holes,
    updatedAt: new Date(rows[0].updated_at).toISOString()
  };
}

async function keepHole(owner, id, hole, scores, marks, updatedAt) {
  const when = stamp(updatedAt);
  const existing = await sql(
    "select scores, marks, updated_at from holes where owner = $1 and round_id = $2 and hole = $3",
    [owner, id, hole]
  );
  if (existing.length && new Date(existing[0].updated_at).getTime() >= Date.parse(when)) {
    return {
      hole,
      scores: parse(existing[0].scores, []),
      marks: parse(existing[0].marks, []),
      updatedAt: new Date(existing[0].updated_at).toISOString(),
      kept: true
    };
  }
  await sql(
    `insert into holes (owner, round_id, hole, scores, marks, updated_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (owner, round_id, hole) do update
     set scores = excluded.scores, marks = excluded.marks, updated_at = excluded.updated_at
     where holes.updated_at < excluded.updated_at`,
    [owner, id, hole, JSON.stringify(scores || []), JSON.stringify(marks || []), when]
  );
  return { hole, scores: scores || [], marks: marks || [], updatedAt: when, kept: false };
}

export async function writeRound(owner, id, body) {
  const when = stamp(body && body.updatedAt);
  const round = body && body.round && typeof body.round === "object" ? body.round : {};
  round.id = id;
  await sql(
    `insert into rounds (owner, id, body, updated_at) values ($1, $2, $3, $4)
     on conflict (owner, id) do update set body = excluded.body, updated_at = excluded.updated_at
     where rounds.updated_at <= excluded.updated_at`,
    [owner, id, JSON.stringify(round), when]
  );
  const holes = body && body.holes && typeof body.holes === "object" ? body.holes : {};
  for (const hole of Object.keys(holes)) {
    const n = Number(hole);
    if (!Number.isInteger(n) || n < 0 || n > 35) continue;
    const cell = holes[hole] || {};
    await keepHole(owner, id, n, cell.scores, cell.marks, cell.updatedAt || when);
  }
  return readRound(owner, id);
}

export async function writeHole(owner, id, hole, body) {
  const have = await readRound(owner, id);
  if (!have) {
    await sql(
      "insert into rounds (owner, id, body, updated_at) values ($1, $2, $3, $4) on conflict (owner, id) do nothing",
      [owner, id, JSON.stringify({ id }), stamp(body && body.updatedAt)]
    );
  }
  const saved = await keepHole(owner, id, hole, body && body.scores, body && body.marks, body && body.updatedAt);
  return saved;
}

export async function deleteRound(owner, id) {
  await sql("delete from holes where owner = $1 and round_id = $2", [owner, id]);
  await sql("delete from rounds where owner = $1 and id = $2", [owner, id]);
}

async function readBlob(owner, kind) {
  const rows = await sql("select body, updated_at from blobs where owner = $1 and kind = $2", [owner, kind]);
  if (!rows.length) return { updatedAt: "" };
  return Object.assign(parse(rows[0].body, {}), { updatedAt: new Date(rows[0].updated_at).toISOString() });
}

async function writeBlob(owner, kind, body) {
  const when = stamp(body && body.updatedAt);
  const current = await readBlob(owner, kind);
  if (current.updatedAt && Date.parse(current.updatedAt) > Date.parse(when)) return current;
  const stored = Object.assign({}, body, { updatedAt: when });
  await sql(
    `insert into blobs (owner, kind, body, updated_at) values ($1, $2, $3, $4)
     on conflict (owner, kind) do update set body = excluded.body, updated_at = excluded.updated_at
     where blobs.updated_at <= excluded.updated_at`,
    [owner, kind, JSON.stringify(stored), when]
  );
  return readBlob(owner, kind);
}

export function readPlayers(owner) { return readBlob(owner, "players"); }
export function writePlayers(owner, body) {
  return writeBlob(owner, "players", { players: Array.isArray(body.players) ? body.players : [], updatedAt: body.updatedAt });
}
export function readTotals(owner) { return readBlob(owner, "totals"); }
export function writeTotals(owner, body) {
  return writeBlob(owner, "totals", {
    totals: body.totals && typeof body.totals === "object" ? body.totals : {},
    moneyStart: typeof body.moneyStart === "string" ? body.moneyStart : "",
    updatedAt: body.updatedAt
  });
}
