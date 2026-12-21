import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PESCA_ENABLED, isPescaItem, normalizePrefs } from "../lib/preferences.js";
import { isDigestAid } from "../lib/digest.js";

const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");

test("v7.5.7 pesca apagada: la opción sigue en pantalla, difuminada y sin clic", () => {
  assert.equal(PESCA_ENABLED, false);
  assert.match(app, /aria-disabled="true"/);
  assert.match(app, /Próximamente/);
  assert.match(app, /class="chip \$\{on \? "on" : ""\}\$\{locked \? " soon" : ""\}"/);
  assert.match(app, /disabled aria-disabled="true"/);
  assert.match(css, /\.chip\.soon, \.tile\.soon, \.pesca-prices\.soon \{\s*opacity: 0\.45;/);
  assert.match(css, /\.chip\.soon, \.tile\.soon \{ pointer-events: none; \}/);
});

test("v7.5.7 pesca guardada se ignora y no se pierde la zona ni el cereal", () => {
  const prefs = normalizePrefs({
    sector: "pesca",
    zone: "cyl",
    water: ["secano"],
    crops: ["cereal", "peces"],
    fishing: ["marisqueo"],
    info: ["ayudas", "pac"],
  });
  assert.equal(prefs.sector, "agricultura");
  assert.equal(prefs.zone, "cyl");
  assert.deepEqual(prefs.water, ["secano"]);
  assert.deepEqual(prefs.crops, ["cereal"]);
  assert.deepEqual(prefs.fishing, []);
  assert.deepEqual(prefs.info, ["ayudas", "pac"]);
});

test("v7.5.7 el contenido solo de pesca no entra en listas ni en el resumen", () => {
  const solo = { id: "p", sectors: ["pesca"], url: "https://www.boe.es/p", infoTypes: ["ayudas"], aid: { status: "abierta" } };
  const campo = { id: "a", sectors: ["agricultura", "pesca"], url: "https://www.boe.es/a", infoTypes: ["ayudas"], aid: { status: "abierta" } };
  assert.equal(isPescaItem(solo), true);
  assert.equal(isPescaItem(campo), false);
  assert.equal(isDigestAid(solo), false);
  assert.equal(isDigestAid(campo), true);
  assert.match(app, /if \(isPescaItem\(item\)\) return false/);
  assert.match(app, /!isPescaItem\(item\) && inSector\(item\)/);
  assert.match(app, /function keptFavorite/);
});
