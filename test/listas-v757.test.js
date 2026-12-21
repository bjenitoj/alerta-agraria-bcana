import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { aidNoticeKind, appealSentence, classify, decorateItem, isNotApplicableAid } from "../lib/classify.js";
import { bocylHtmlUrl } from "../lib/collect.js";
import { composeDigest } from "../lib/digest.js";

const ZLN = "ANUNCIO de la Dirección General de Política Agraria Comunitaria, por el que se da publicidad a la relación de personas beneficiarias incluidas en la Resolución de 30 de octubre de 2026, por la que se concede el pago de las solicitudes 2025 de la ayuda a zonas con limitaciones, pago 7/2025, ayuda cofinanciada por el FEADER en el marco del Plan Estratégico de la Política Agrícola Común del Reino de España para el período 2023-2027, convocada por la Orden de 27 de enero de 2025, de la Consejería de Agricultura, Ganadería y Desarrollo Rural, con BDNS 810706.";
const OPAS = "RESOLUCIÓN de 1 de diciembre de 2026, de la Secretaría General de la Consejería de Agricultura, Ganadería, Medio Rural y Política Ambiental, por la que se hace pública la relación de los beneficiarios de las subvenciones a las organizaciones profesionales agrarias más representativas en la Comunidad de Castilla y León, al amparo de la Orden de 29 de octubre de 2026, de la misma Consejería.";
const JOVENES = "ANUNCIO por el que se da publicidad a la relación de beneficiarios de las ayudas a la incorporación de jóvenes agricultores en Castilla y León.";
const REGADIO = "ANUNCIO por el que se da publicidad a la relación de beneficiarios de las ayudas de regadío en Castilla y León.";
const SEGUROS = "Resolución de concesión de las subvenciones a la suscripción de pólizas de seguros agrarios en Castilla y León.";
const APELACION = "Contra la presente resolución, que pone fin a la vía administrativa, podrán interponerse recurso de reposición en el plazo de un mes ante el órgano que dictó el acto recurrido.";

function item(title, extra = {}) {
  return decorateItem({
    id: extra.id || "x",
    sourceId: "bocyl",
    sourceName: "BOCyL",
    title,
    url: extra.url || "https://bocyl.jcyl.es/boletines/2026/12/16/pdf/BOCYL-D-16122026-241-19.pdf",
    summary: extra.summary || "Consejería de Agricultura, Ganadería y Desarrollo Rural",
    publishedAt: extra.publishedAt || "2026-12-16T09:00:00.000Z",
    dateSource: "meta",
    appealText: extra.appealText || "",
  });
}

test("v7.5.7 la lista de zonas con limitaciones va a PAC y la de organizaciones agrarias a Ayudas", () => {
  assert.equal(aidNoticeKind(ZLN), "beneficiarios");
  assert.equal(isNotApplicableAid(ZLN), false);
  const pac = item(ZLN, { id: "zln", url: "https://bocyl.jcyl.es/boletines/2026/12/16/pdf/BOCYL-D-16122026-241-19.pdf" });
  assert.equal(pac.category, "pac_pagos");
  assert.equal(pac.notice, "beneficiarios");
  assert.equal(pac.aid.status, "sin_plazo");
  assert.equal(pac.aid.closesAt, null);
  assert.equal(pac.aid.opensAt, null);
  assert.equal(pac.aid.appeal, null);

  assert.equal(aidNoticeKind(OPAS), "beneficiarios");
  const otras = item(OPAS, {
    id: "opas",
    url: "https://bocyl.jcyl.es/boletines/2026/12/04/pdf/BOCYL-D-04122026-235-23.pdf",
    publishedAt: "2026-12-04T09:00:00.000Z",
  });
  assert.equal(otras.category, "ayudas_subvenciones");
  assert.notEqual(otras.category, pac.category);
  assert.equal(otras.notice, "beneficiarios");
  assert.equal(classify({ sourceId: "bocyl", title: OPAS, summary: otras.summary }), "ayudas_subvenciones");
});

test("v7.5.7 jóvenes, regadío y seguros no caen en PAC", () => {
  const jovenes = item(JOVENES, { id: "jov" });
  assert.equal(jovenes.category, "jovenes_modernizacion");
  assert.equal(jovenes.notice, "beneficiarios");
  assert.ok(jovenes.infoTypes.includes("ayudas"));

  const regadio = item(REGADIO, { id: "reg" });
  assert.equal(regadio.category, "ayudas_subvenciones");
  assert.equal(regadio.water, "regadio");
  assert.notEqual(regadio.category, "pac_pagos");

  const seguros = item(SEGUROS, { id: "seg" });
  assert.equal(seguros.notice, "resolucion");
  assert.equal(seguros.category, "ayudas_subvenciones");
  assert.notEqual(seguros.category, jovenes.category);
});

test("v7.5.7 el recurso solo si la frase está en el texto, y no es plazo de solicitud", () => {
  assert.equal(appealSentence("Se publica la relación de beneficiarios."), null);
  assert.match(appealSentence(APELACION), /plazo de un mes/);
  const con = item(SEGUROS, { id: "seg2", appealText: APELACION });
  assert.match(con.aid.appeal, /recurso de reposición en el plazo de un mes/);
  assert.equal(con.aid.closesAt, null);
  assert.equal(con.aid.deadlineNote, null);
  assert.equal(con.aid.status, "sin_plazo");
  const sin = item(SEGUROS, { id: "seg3" });
  assert.equal(sin.aid.appeal, null);
});

test("v7.5.7 el resumen del día incluye listas de dos secciones", () => {
  const pac = item(ZLN, { id: "zln" });
  const otras = item(OPAS, { id: "opas", publishedAt: "2026-12-04T09:00:00.000Z" });
  const digest = composeDigest([], [pac, otras], new Date("2026-12-16T11:00:00.000Z"));
  const ids = digest.items.map((entry) => entry.id);
  assert.ok(ids.includes(pac.id));
  assert.ok(ids.includes(otras.id));
  assert.equal(digest.items.find((entry) => entry.id === pac.id).notice, "beneficiarios");
  assert.equal(digest.items.find((entry) => entry.id === otras.id).category, "ayudas_subvenciones");
});

test("v7.5.7 la ficha muestra la etiqueta y no cuenta la lista como abierta", () => {
  const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /Lista de beneficiarios/);
  assert.match(app, /Resolución/);
  assert.match(app, /if \(isAidNotice\(item\)\) return "aviso"/);
  assert.match(app, /calls\.filter\(\(item\) => matchesAidStatus/);
  assert.match(app, /badge notice/);
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /app\.js\?v=90/);
});

test("v7.5.7 el HTML del BOCyL se deduce del PDF", () => {
  const pdf = "https://bocyl.jcyl.es/boletines/2026/12/16/pdf/BOCYL-D-16122026-241-19.pdf";
  const expected = "https://bocyl.jcyl.es/html/2026/12/16/html/BOCYL-D-16122026-241-19.do";
  assert.equal(bocylHtmlUrl(pdf), expected);
});
