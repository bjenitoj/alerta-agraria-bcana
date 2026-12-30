import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { uniqueByStory } from "../lib/collect.js";
import { decorateItem, samePublication, titleKey } from "../lib/classify.js";
import { combineItems } from "../lib/store.js";
import { composeDigest } from "../lib/digest.js";

const rows = JSON.parse(readFileSync(new URL("./fixtures/bocyl-listas-2026-12-28.json", import.meta.url), "utf8"));

function notice(row) {
  return {
    id: row.code,
    sourceId: "bocyl",
    sourceName: "BOCyL",
    title: row.title,
    url: `https://bocyl.jcyl.es/boletines/2026/12/28/pdf/${row.code}.pdf`,
    summary: "Dirección General de Política Agraria Comunitaria",
    publishedAt: "2026-12-28T08:00:00.000Z",
    dateSource: "meta",
  };
}

test("v7.5.9 los ocho anuncios del 28/12 no se confunden aunque el título empiece igual", () => {
  const items = rows.map(notice);
  const prefixes = new Set(items.map((item) => titleKey(item.title)));
  assert.ok(prefixes.size < items.length, "el recorte antiguo juntaba varios títulos");
  assert.equal(uniqueByStory(items).length, 8);
  const kept = combineItems(items.map((item) => decorateItem(item)).filter(Boolean));
  assert.equal(kept.length, 8);
  const codes = kept.map((item) => item.url.match(/BOCYL-D-\d{8}-\d+-\d+/)[0]).sort();
  assert.deepEqual(codes, rows.map((row) => row.code).sort());
  for (const item of kept) {
    assert.equal(item.notice, "beneficiarios");
    assert.ok(["pac_pagos", "ayudas_subvenciones", "jovenes_modernizacion"].includes(item.category), item.category);
  }
});

test("v7.5.9 el PDF y el HTML de la misma disposición del BOCyL siguen siendo una", () => {
  const pdf = notice(rows[6]);
  const html = {
    ...pdf,
    url: "https://bocyl.jcyl.es/html/2026/12/28/html/BOCYL-D-28122026-248-14.do",
  };
  assert.equal(samePublication(pdf, html), true);
  assert.equal(uniqueByStory([pdf, html]).length, 1);
});

test("v7.5.9 el mismo extracto en el BOCyL y en la BDNS sigue juntándose por el título entero", () => {
  const bocyl = {
    title: "EXTRACTO de la Orden de 30 de junio de 2025, por la que se convocan ayudas a la modernización de explotaciones agrarias",
    url: "https://bocyl.jcyl.es/boletines/2026/12/28/pdf/BOCYL-D-28122026-248-40.pdf",
  };
  const bdns = {
    title: bocyl.title,
    url: "https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/999001",
    bdnsCode: "999001",
  };
  assert.equal(samePublication(bocyl, bdns), true);
  const other = {
    title: bocyl.title,
    url: "https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/999002",
    bdnsCode: "999002",
  };
  assert.equal(samePublication(bdns, other), false);
});

test("v7.5.9 el título recortado no cambia la sección si el texto oficial sigue en la ficha", () => {
  const row = rows[0];
  const item = decorateItem({
    ...notice(row),
    title: `${row.title.slice(0, 349)}…`,
    extra: row.title,
  });
  assert.equal(item.notice, "beneficiarios");
  assert.equal(item.category, "pac_pagos");
});

test("v7.5.9 el resumen del día recoge las ocho listas", () => {
  const items = rows.map((row) => decorateItem(notice(row))).filter(Boolean);
  assert.equal(items.length, 8);
  const digest = composeDigest([], items, new Date("2026-12-28T12:00:00.000Z"));
  assert.equal(digest.date, "2026-12-28");
  assert.equal(digest.items.length, 8);
});
