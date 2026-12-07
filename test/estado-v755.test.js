import test from "node:test";
import assert from "node:assert/strict";
import { chooseStoredState, startupCollectDue } from "../lib/store.js";
import { postgresStateStore } from "../lib/sync-store.js";

test("v7.5.5 al arrancar gana el estado de la base si el archivo está vacío", () => {
  const remote = { lastCollectAt: "2026-12-07T08:00:00.000Z", digests: [{ date: "2026-12-07", items: [{ id: "a" }] }], items: [], archive: [] };
  const file = { items: [], archive: [], digests: [], lastCollectAt: null };
  const chosen = chooseStoredState(remote, file);
  assert.equal(chosen.lastCollectAt, remote.lastCollectAt);
  assert.equal(chosen.digests[0].date, "2026-12-07");
});

test("v7.5.5 si la base falla o está vacía se usa store.json", () => {
  const file = { lastCollectAt: "2026-12-06T08:00:00.000Z", digests: [{ date: "2026-12-06", items: [] }], items: [{ id: "b" }], archive: [] };
  const chosen = chooseStoredState(null, file);
  assert.equal(chosen.items[0].id, "b");
  const newerFile = chooseStoredState(
    { lastCollectAt: "2026-12-01T08:00:00.000Z", digests: [{ date: "2026-12-01", items: [] }], items: [], archive: [] },
    file
  );
  assert.equal(newerFile.lastCollectAt, file.lastCollectAt);
});

test("v7.5.5 no recoge al arrancar si la última consulta tiene menos de 3 horas", () => {
  const now = Date.parse("2026-12-07T12:00:00.000Z");
  assert.equal(startupCollectDue("2026-12-07T10:00:00.000Z", now), false);
  assert.equal(startupCollectDue("2026-12-07T08:00:00.000Z", now), true);
  assert.equal(startupCollectDue(null, now), true);
});

test("v7.5.5 el estado se guarda en alerta_estado y se vuelve a leer", async () => {
  let saved = null;
  const sql = [];
  const query = async (text, params) => {
    sql.push(text);
    if (text.startsWith("SELECT")) return { rows: saved ? [{ doc: saved }] : [] };
    if (text.includes("INSERT")) saved = JSON.parse(params[0]);
    return { rows: [] };
  };
  const store = postgresStateStore("postgres://local/test", query);
  await store.save({ lastCollectAt: "2026-12-07T09:00:00.000Z", digests: [{ date: "2026-12-07", items: [{ id: "hoy" }] }] });
  const loaded = await store.load();
  assert.equal(loaded.digests[0].items[0].id, "hoy");
  assert.match(sql.join("\n"), /CREATE TABLE IF NOT EXISTS alerta_estado/);
  assert.match(sql.join("\n"), /INSERT INTO alerta_estado/);
});
