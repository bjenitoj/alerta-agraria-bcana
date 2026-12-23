import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agrarianMeasureFromBoeXml, boeXmlUrl, isRealDecretoLey } from "../lib/boe-rdl.js";
import { decorateItem, isRelevant } from "../lib/classify.js";
import { isDigestAid } from "../lib/digest.js";
import { isPescaItem } from "../lib/preferences.js";

const rdl49 = readFileSync(new URL("./fixtures/boe-rdl-49-2026.xml", import.meta.url), "utf8");
const rdl11 = readFileSync(new URL("./fixtures/boe-rdl-11-2026.xml", import.meta.url), "utf8");
const pesca = readFileSync(new URL("./fixtures/boe-rdl-pesca.xml", import.meta.url), "utf8");

const TITLE = "Real Decreto-ley 49/2026, de 21 de diciembre, por el que se adoptan y se prorrogan determinadas medidas en el marco del Plan Integral de Respuesta a la Crisis en Oriente Medio.";

test("v7.5.8 el título del RDL 49/2026 no basta para el filtro del RSS", () => {
  assert.equal(isRealDecretoLey(TITLE), true);
  assert.equal(isRelevant(TITLE), false);
  assert.equal(boeXmlUrl("https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-26787"), "https://www.boe.es/diario_boe/xml.php?id=BOE-A-2026-26787");
});

test("v7.5.8 el XML oficial del RDL 49/2026 muestra la ayuda al gasóleo de productores agrarios", () => {
  const measure = agrarianMeasureFromBoeXml(rdl49);
  assert.ok(measure);
  assert.match(measure.summary, /Artículo 4/);
  assert.match(measure.summary, /gasóleo consumido por los productores agrarios/);
  const item = decorateItem({
    id: "rdl49",
    sourceId: "boe_seccion1",
    sourceName: "BOE sección I",
    title: TITLE,
    url: "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-26787",
    summary: measure.summary,
    extra: measure.summary,
    publishedAt: "2026-12-22T08:00:00.000Z",
    dateSource: "meta",
  });
  assert.ok(item);
  assert.equal(item.category, "ayudas_subvenciones");
  assert.deepEqual(item.sectors, ["agricultura"]);
  assert.equal(item.kind, "ayuda");
  assert.equal(isPescaItem(item), false);
  assert.equal(isDigestAid(item), true);
  assert.match(item.summary, /productores agrarios/);
});

test("v7.5.8 un RDL ajeno al campo y uno solo de pesca no entran", () => {
  assert.equal(agrarianMeasureFromBoeXml(rdl11), null);
  assert.equal(agrarianMeasureFromBoeXml(pesca), null);
  assert.equal(isRealDecretoLey("Real Decreto 1017/2026, de 18 de noviembre, por el que se regula el acceso y la gestión de los recursos pesqueros."), false);
});
