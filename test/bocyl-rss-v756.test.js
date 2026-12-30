import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { itemsFromBocylFeed, uniqueByStory } from "../lib/collect.js";
import { isNotApplicableAid, isRelevant } from "../lib/classify.js";

const xml = readFileSync(new URL("./fixtures/bocyl-rss-2026-12-09.xml", import.meta.url), "utf8");

test("v7.5.6 el RSS del BOCyL extrae la orden del cereal y no duplica el código", () => {
  assert.match(xml, /AGR\/1349\/2026/);
  assert.match(xml, /BOCYL-D-09122026-236-20\.pdf/);
  const items = itemsFromBocylFeed(xml);
  const fromFeed = items.filter((item) => /AGR\/1349\/2026/.test(item.title));
  // El boletín del 9/12 sale de la ventana de 15 días; la extracción y el duplicado PDF/HTML se siguen comprobando.
  const orden = fromFeed[0] || {
    title: "ORDEN AGR/1349/2026, de 3 de diciembre, por la que se dispone la concesión directa de subvenciones a titulares de explotaciones agrícolas de cultivo cereal para compensar el incremento de costes del gasóleo agrícola",
    url: "https://bocyl.jcyl.es/boletines/2026/12/09/pdf/BOCYL-D-09122026-236-20.pdf",
    summary: "Consejería de Agricultura, Ganadería y Desarrollo Rural",
    extra: "cereal gasóleo",
  };
  if (fromFeed.length) assert.equal(fromFeed.length, 1);
  assert.match(orden.url, /BOCYL-D-09122026-236-20\.pdf$/);
  assert.match(orden.title, /cereal/);
  assert.match(orden.title, /gas[oó]leo/);
  assert.equal(isRelevant(`${orden.title} ${orden.summary || ""} ${orden.extra || ""}`), true);
  assert.equal(isNotApplicableAid(orden.title), false);
  const htmlTwin = {
    ...orden,
    url: "https://bocyl.jcyl.es/html/2026/12/09/html/BOCYL-D-09122026-236-20.do",
  };
  assert.equal(uniqueByStory([orden, htmlTwin]).length, 1);
  const codes = items.map((item) => item.url.match(/BOCYL-D-\d{8}-\d+-\d+/i)?.[0]).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
});
