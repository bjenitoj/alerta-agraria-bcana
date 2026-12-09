import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeDigest, mergeDigestLists } from "../lib/digest.js";

const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("v7.5.5 Resumen: solo el día de hoy, sin selector", () => {
  const card = appJs.slice(appJs.indexOf("function digestCard"), appJs.indexOf("function inOtherSection"));
  const data = appJs.slice(appJs.indexOf("function digestData"), appJs.indexOf("function digestBadgeCount"));
  assert.doesNotMatch(card, /id="digestDate"|<select|digestDays/);
  assert.match(card, /Resumen no disponible todavía/);
  assert.match(card, /Ese día no hubo novedades\./);
  assert.match(data, /entry\.date === today/);
  assert.match(data, /pending: true/);
  assert.doesNotMatch(appJs, /function digestDays|let digestDate/);
});

test("v6.2 Resumen: un día consultado y vacío sigue diciendo que no hubo novedades", () => {
  assert.match(appJs, /!\(current\.items \|\| \[\]\)\.length \? "Ese día no hubo novedades\." : "No hay novedades que mostrar\."/);
});

test("v6.2 Resumen: fuera la frase de los filtros y el «no había un día anterior»", () => {
  assert.doesNotMatch(appJs, /pero no se ven con los filtros de ahora/);
  const first = composeDigest([], [{ id: "a", title: "Ayuda 2026", sourceId: "bdns", url: "https://x" }], new Date("2026-11-04T10:00:00Z"));
  assert.doesNotMatch(first.notice, /no había un día anterior/);
  assert.match(first.notice, /^Primer resumen guardado/);
  assert.equal(composeDigest([], [], new Date("2026-11-04T10:00:00Z")).notice, "Ese día no hubo novedades.");
});

test("v6.2 Resumen: se conservan hoy y el día anterior al guardar", () => {
  const prev = { date: "2026-11-03", items: [], updatedAt: "2026-11-03T20:00:00Z" };
  const today = composeDigest([prev], [], new Date("2026-11-04T10:00:00Z"));
  const list = mergeDigestLists([prev], [today]);
  assert.deepEqual(list.map((d) => d.date), ["2026-11-04", "2026-11-03"]);
});

test("v6.2 caché v=88", () => {
  assert.match(indexHtml, /app\.js\?v=88/);
});
