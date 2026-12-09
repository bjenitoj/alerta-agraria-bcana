import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { itemsFromBocylFeed, uniqueByStory } from "../lib/collect.js";
import { isNotApplicableAid, isRelevant } from "../lib/classify.js";

const xml = readFileSync(new URL("./fixtures/bocyl-rss-2026-12-09.xml", import.meta.url), "utf8");

test("v7.5.6 el RSS del BOCyL extrae la orden del cereal y no duplica el código", () => {
  const items = itemsFromBocylFeed(xml);
  const orden = items.filter((item) => /AGR\/1349\/2026/.test(item.title));
  assert.equal(orden.length, 1);
  assert.match(orden[0].url, /BOCYL-D-09122026-236-20\.pdf$/);
  assert.match(orden[0].title, /cereal/);
  assert.match(orden[0].title, /gas[oó]leo/);
  assert.equal(isRelevant(`${orden[0].title} ${orden[0].summary} ${orden[0].extra}`), true);
  assert.equal(isNotApplicableAid(orden[0].title), false);
  const htmlTwin = {
    ...orden[0],
    url: "https://bocyl.jcyl.es/html/2026/12/09/html/BOCYL-D-09122026-236-20.do",
  };
  assert.equal(uniqueByStory([orden[0], htmlTwin]).length, 1);
  const codes = items.map((item) => item.url.match(/BOCYL-D-\d{8}-\d+-\d+/i)?.[0]).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
});
