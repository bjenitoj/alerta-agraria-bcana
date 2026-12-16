import { normalizePlace, placeAllows, placeFromLegacyZone, ccaaOf, provinceOf, comarcaOf } from "./places.js";
/**
 * Preferencias del agricultor y reglas para leer las fuentes.
 * Este archivo no depende de Node: lo usa el servidor y también el navegador.
 * Las preferencias se guardan en el navegador.
 */

export const PREFS_STORAGE_KEY = "alerta_prefs_v1";
export const PREFS_VERSION = 3;

export const SECTORS = [
  { id: "agricultura", label: "Agricultura", primary: true },
  { id: "ganaderia", label: "Ganadería" },
  { id: "pesca", label: "Pesca" },
  { id: "todos", label: "Todos" },
];

/** v7.5.7: Pesca se ve, con «Próximamente», pero no se elige ni enseña contenido. */
export const PESCA_ENABLED = false;

// v5.9: orden de pantalla España, Castilla y León, Salamanca y CyL, Salamanca (los id guardados no cambian).
export const ZONES = [
  { id: "nacional", label: "España", hint: "Ámbito nacional" },
  { id: "cyl", label: "Castilla y León", hint: "La comunidad, incluida Salamanca" },
  { id: "mi-zona", label: "Salamanca y Castilla y León", hint: "Tu zona y lo nacional que también aplica" },
  { id: "salamanca", label: "Salamanca", hint: "Solo lo que nombra a la provincia" },
];

export const WATERS = [
  { id: "secano", label: "Secano" },
  { id: "regadio", label: "Regadío" },
];

/** Ganadería: tipo de explotación. Solo cuenta si la palabra sale tal cual en el texto oficial. */
export const FARM_TYPES = [
  { id: "extensiva", label: "Extensiva", re: /\bextensiv[oa]s?\b/i },
  { id: "intensiva", label: "Intensiva", re: /\bintensiv[oa]s?\b/i },
  { id: "mixta", label: "Mixta", re: /(?:explotaci[oó]n|explotaciones|ganader[ií]as?|r[eé]gimen)(?: ganaderas?)? mixtas?\b/i },
  { id: "autoconsumo", label: "Autoconsumo", re: /(?:explotaci[oó]n|explotaciones|granjas?|ganader[ií]as?|cr[ií]a)(?: \w+)? (?:de |para (?:el )?)?autoconsumo|autoconsumo familiar/i },
];

/** Pesca: actividad. Mismo criterio: solo palabras literales del texto oficial. */
export const FISHING = [
  { id: "pesca-maritima", label: "Pesca marítima", re: /pesca mar[ií]tima|buques? pesquer|flota pesquer|caladero|pesca de (?:bajura|altura)|artes de pesca/i },
  { id: "marisqueo", label: "Marisqueo", re: /marisque|mariscador/i },
  { id: "acuicultura", label: "Acuicultura", re: /acuicult/i },
  { id: "pesca-continental", label: "Pesca continental", re: /pesca continental|aguas continentales|pesca fluvial/i },
];

export const INFO_TYPES = [
  { id: "ayudas", label: "Ayudas y subvenciones" },
  { id: "pac", label: "PAC" },
  { id: "normativa", label: "Normativa" },
  { id: "alertas", label: "Alertas" },
  // v5.7: sin «Noticias» (ni pestaña ni tipo en Mis preferencias). Lo guardado antes se ignora al normalizar.
];

export const CROP_RULES = [
  { id: "cereal", label: "Cereal", sector: "agricultura", re: /cereal|trigo|cebada|avena|centeno|triticale/i },
  { id: "girasol", sector: "agricultura", label: "Girasol", re: /girasol/i },
  { id: "mejorantes", sector: "agricultura", label: "Especies mejorantes y leguminosas", re: /especies mejorantes|mejorante|leguminosa|proteaginos|alfalfa|veza|guisante|garbanzo|lenteja|\bhabas?\b/i },
  { id: "maiz", sector: "agricultura", label: "Maíz", re: /ma[ií]z/i },
  { id: "remolacha", sector: "agricultura", label: "Remolacha", re: /remolacha/i },
  { id: "vinedo", sector: "agricultura", label: "Viñedo", re: /viñed|vined|vitivin|\buva\b/i },
  { id: "olivar", sector: "agricultura", label: "Olivar", re: /olivar|aceituna|aceite de oliva/i },
  { id: "horticolas", sector: "agricultura", label: "Hortícolas y frutales", re: /hort[ií]col|hortaliza|tomate|pimiento|frutal|frut[ií]cola/i },
  { id: "vacuno", sector: "ganaderia", label: "Vacuno", re: /vacuno|bovino|ternero|vaca nodriza|novilla/i },
  { id: "ovino-caprino", sector: "ganaderia", label: "Ovino y caprino", re: /ovino|caprino|oveja|cabra/i },
  { id: "porcino", sector: "ganaderia", label: "Porcino", re: /porcino|\bcerdo/i },
  { id: "avicola", sector: "ganaderia", label: "Avícola", re: /av[ií]col|gallina|pollo de engorde|avicultura/i },
  { id: "apicultura", sector: "ganaderia", label: "Apicultura", re: /ap[ií]col|abeja|colmena|\bmiel\b/i },
  { id: "lacteo", sector: "ganaderia", label: "Lácteo", re: /l[aá]cte|leche de vaca|leche de oveja|leche de cabra/i },
  { id: "peces", sector: "pesca", label: "Peces", re: /\bpeces\b|trucha|salm[oó]n|dorada|lubina|rodaballo|merluza|\bat[uú]n(?![a-záéíóúñ])|sardina|anchoa|boquer[oó]n|caballa|bacalao/i },
  { id: "moluscos", sector: "pesca", label: "Moluscos", re: /molusco|mejill[oó]n|ostra|almeja|berberecho|\bpulpo|calamar|\bsepia/i },
  { id: "crustaceos", sector: "pesca", label: "Crustáceos", re: /crust[aá]ce|langostino|\bgambas?\b|cigala|n[eé]cora|bogavante|cangrejo/i },
  { id: "algas", sector: "pesca", label: "Algas", re: /\balgas?\b|macroalga|microalga/i },
];

/** Qué bloques aplican a cada sector. «Todos» los enseña todos. */
export function sectorScope(sector) {
  const all = sector === "todos" || !SECTORS.some((item) => item.id === sector);
  return {
    agricultura: all || sector === "agricultura",
    ganaderia: all || sector === "ganaderia",
    pesca: PESCA_ENABLED && (all || sector === "pesca"),
  };
}

/** Pieza solo de pesca (no agricultura ni ganadería). Con la pesca apagada, no se enseña. */
export function isPescaItem(item) {
  if (PESCA_ENABLED || !item) return false;
  const sectors = Array.isArray(item.sectors) ? item.sectors : [];
  const campo = sectors.includes("agricultura") || sectors.includes("ganaderia");
  if (sectors.includes("pesca") && !campo) return true;
  const source = String(item.sourceId || "");
  return !campo && (source === "boe_pesca" || source === "cyl_pesca" || source === "mapa_pesca");
}

/** Cultivos, especies de ganado o de pesca que se enseñan con el sector elegido. */
export function cropsForSector(sector) {
  const scope = sectorScope(sector);
  return CROP_RULES.filter((rule) => scope[rule.sector]);
}

/** Texto oficial de una pieza (título, resumen, objeto y beneficiarios) para buscar palabras literales. */
export function itemText(item) {
  return [item?.title, item?.summary, item?.aid?.what, item?.aid?.who].filter(Boolean).join(" \n ");
}

export const DEFAULT_PREFS = {
  version: PREFS_VERSION,
  sector: "agricultura",
  zone: "mi-zona",
  // v5.9: la zona es ahora País › Comunidad › Provincia › Comarca. Por defecto: España › Castilla y León › Salamanca.
  place: { country: "es", ccaa: ["es-cl"], province: ["37"], comarca: [] },
  water: ["secano", "regadio"],
  crops: ["cereal", "girasol", "mejorantes"],
  farm: [],
  fishing: [],
  info: ["ayudas", "pac"],
  infoOrder: ["ayudas", "pac", "normativa", "alertas"],
};

const MONTHS = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

export function publicSchema() {
  return {
    version: PREFS_VERSION,
    storageKey: PREFS_STORAGE_KEY,
    futureAccount: "Se guarda en el navegador, en alerta_prefs_v1.",
    defaults: DEFAULT_PREFS,
    sectors: SECTORS,
    zones: ZONES,
    waters: WATERS,
    farmTypes: FARM_TYPES.map(({ id, label }) => ({ id, label })),
    fishing: FISHING.map(({ id, label }) => ({ id, label })),
    crops: CROP_RULES.map(({ id, label, sector }) => ({ id, label, sector })),
    infoTypes: INFO_TYPES,
  };
}

export function madridTodayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function normalizePrefs(input) {
  const raw = input && typeof input === "object" ? input : {};
  let sector = SECTORS.some((item) => item.id === raw.sector) ? raw.sector : DEFAULT_PREFS.sector;
  // Pesca apagada: se ignora esa elección. La zona y el resto de preferencias se quedan.
  if (!PESCA_ENABLED && sector === "pesca") sector = DEFAULT_PREFS.sector;
  // v5.9: lugar nuevo; si solo hay la zona antigua, se traduce (Salamanca y CyL / Salamanca → CyL + Salamanca, …).
  const place = raw.place && typeof raw.place === "object"
    ? normalizePlace(raw.place)
    : normalizePlace(placeFromLegacyZone(raw.zone) || DEFAULT_PREFS.place);
  // `zone` se sigue guardando, deducida del lugar, para lo que aún puntúa por zona.
  const zone = legacyZoneOf(place);
  const scope = sectorScope(sector);
  const pick = (list, values) => (Array.isArray(values) ? [...new Set(values.filter((id) => list.some((item) => item.id === id)))] : []);
  // Lo que no aplica al sector elegido se quita: no queda escondido cambiando el orden.
  const water = scope.agricultura ? pick(WATERS, raw.water) : [];
  const crops = pick(CROP_RULES, raw.crops).filter((id) => scope[CROP_RULES.find((rule) => rule.id === id).sector]);
  const farm = scope.ganaderia ? pick(FARM_TYPES, raw.farm) : [];
  // Antes «Pesca marítima» y «Acuicultura» estaban entre los cultivos: pasan a «Actividad».
  const fishing = scope.pesca ? pick(FISHING, [...(Array.isArray(raw.fishing) ? raw.fishing : []), ...(Array.isArray(raw.crops) ? raw.crops : [])]) : [];
  const validInfo = (id) => INFO_TYPES.some((item) => item.id === id);
  // Tipos de información elegidos, en el orden en que el agricultor los pulsó.
  // Las preferencias antiguas (v1) solo guardaban `infoOrder`: lo elegido era el primero.
  let info = [];
  if (Array.isArray(raw.info)) info = [...new Set(raw.info.filter(validInfo))];
  else if (Array.isArray(raw.infoOrder) && validInfo(raw.infoOrder[0])) info = [raw.infoOrder[0]];
  if (!info.length) info = [...DEFAULT_PREFS.info];
  const seen = new Set(info);
  const infoOrder = [...info];
  for (const id of Array.isArray(raw.infoOrder) ? raw.infoOrder : []) {
    if (validInfo(id) && !seen.has(id)) {
      infoOrder.push(id);
      seen.add(id);
    }
  }
  for (const item of INFO_TYPES) {
    if (!seen.has(item.id)) infoOrder.push(item.id);
  }
  return {
    version: PREFS_VERSION,
    sector,
    zone,
    place,
    water: water.length ? water : [...DEFAULT_PREFS.water],
    crops,
    farm,
    fishing,
    info,
    infoOrder,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

/** Tipos de información de una pieza, con las mismas reglas que usan las pestañas. */
export function itemInfoTypes(item) {
  const types = new Set((item?.infoTypes || []).filter((id) => INFO_TYPES.some((type) => type.id === id)));
  if (item?.category === "ayudas_subvenciones" || item?.kind === "ayuda" || item?.sourceId === "bdns") types.add("ayudas");
  if (item?.category === "pac_pagos" || item?.sourceId === "pac_lineas") types.add("pac");
  if (item?.category === "normativa_convocatorias") types.add("normativa");
  if ((item?.themes || []).includes("alerta")) types.add("alertas");
  return [...types];
}

/** Posición del primer tipo elegido que tiene la pieza (0 = el primero). Si no tiene ninguno, va detrás. */
export function infoRank(item, prefs) {
  const preferences = normalizePrefs(prefs);
  const types = itemInfoTypes(item);
  const index = preferences.info.findIndex((id) => types.includes(id));
  return index === -1 ? preferences.info.length : index;
}

/** Sección (tipo de información) en la que cae una pieza, según el orden del agricultor. */
export function infoSection(item, prefs) {
  const preferences = normalizePrefs(prefs);
  const types = itemInfoTypes(item);
  return preferences.infoOrder.find((id) => types.includes(id)) || "otras";
}

/**
 * Resumen del día: solo los tipos de información elegidos (si no hay ninguno, los de partida: Ayudas y PAC).
 * Cada pieza va en la sección del primer tipo elegido que tiene. No se crea ni se cambia ninguna pieza.
 */
export function digestSelection(items, prefs) {
  const preferences = normalizePrefs(prefs);
  const groups = preferences.info.map((id) => ({ id, items: [] }));
  for (const item of items || []) {
    const types = itemInfoTypes(item);
    const id = preferences.info.find((type) => types.includes(type));
    if (id) groups.find((group) => group.id === id).items.push(item);
  }
  return groups;
}

function labelOf(list, id) {
  return list.find((item) => item.id === id)?.label || "";
}

function joinY(parts) {
  const list = parts.filter(Boolean);
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}`;
}

/**
 * Resumen corto de lo que ha elegido el agricultor (barra de «Mis preferencias»).
 * Solo salen sus elecciones: no hay zona ni tipo de tierra por defecto escritos a mano.
 */
export function prefsSummary(prefs) {
  const preferences = normalizePrefs(prefs);
  const sector = labelOf(SECTORS, preferences.sector);
  const zone = placeLabel(preferences.place);
  const scope = sectorScope(preferences.sector);
  const water = scope.agricultura && preferences.sector !== "todos" ? joinY(preferences.water.map((id) => labelOf(WATERS, id))) : "";
  const farm = joinY(preferences.farm.map((id) => labelOf(FARM_TYPES, id)));
  const fishing = joinY(preferences.fishing.map((id) => labelOf(FISHING, id)));
  const crops = preferences.crops.map((id) => labelOf(CROP_RULES, id)).filter(Boolean);
  const info = preferences.info.map((id) => labelOf(INFO_TYPES, id)).filter(Boolean);
  const none = preferences.sector === "agricultura" ? "sin cultivo concreto" : "sin especie concreta";
  const bar = [sector, zone, water.toLowerCase(), farm.toLowerCase(), fishing.toLowerCase(), crops.length ? crops.slice(0, 3).join(", ") : none, info.join(" > ")].filter(Boolean).join(" · ");
  return { sector, zone, water, farm, fishing, crops, info, bar };
}

function pad(number) {
  return String(number).padStart(2, "0");
}

function isoDay(year, month, day) {
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function monthOf(name) {
  return MONTHS[String(name || "").toLowerCase()] || 0;
}

function isRealDay(year, month, day) {
  if (!year || year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function realDay(year, month, day) {
  return isRealDay(year, month, day) ? isoDay(year, month, day) : null;
}

/** Palabras que dicen que una fecha es del plazo de solicitud (y no, por ejemplo, de ejecución o de gasto). */
const DEADLINE_CONTEXT = /plazo|solicitud|presentaci[oó]n|presentar|fecha l[ií]mite|inscripci[oó]n/i;
const EXECUTION_CONTEXT = /ejecuci[oó]n|ejecutar|justificaci[oó]n|justificar|gastos?|realizad[oa]s?|vigencia|periodo de (?:compromiso|mantenimiento)|actuaciones/i;

function contextOk(raw, index, length) {
  const before = raw.slice(Math.max(0, index - 160), index);
  const own = raw.slice(index, index + length);
  if (DEADLINE_CONTEXT.test(own)) return true;
  const hits = [...before.matchAll(new RegExp(DEADLINE_CONTEXT.source, "gi"))];
  if (!hits.length) return false;
  // Si entre la palabra «plazo/solicitud» y la fecha se habla de ejecución, justificación o gastos,
  // la fecha no es del plazo de solicitud.
  const tail = before.slice(hits[hits.length - 1].index);
  return !EXECUTION_CONTEXT.test(tail);
}

/**
 * Plazo de solicitud, solo si el texto lo dice sin dudas.
 * Si aparecen varias fechas de cierre distintas, o falta el año de una fecha, no se elige ninguna:
 * se marca `ambiguous` y la app pide mirar la convocatoria oficial.
 */
export function extractDeadline(text) {
  const raw = String(text || "").replace(/\s+/g, " ").trim();
  const empty = { opensAt: null, closesAt: null, deadlineNote: null, ambiguous: false };
  if (/sin plazo de solicitud/i.test(raw)) {
    return { ...empty, deadlineNote: "Sin plazo de solicitud" };
  }
  if (!DEADLINE_CONTEXT.test(raw)) return empty;

  const MONTH_NAME = "([a-záéíóúñ]+)";
  const MONTH_DATE = `(\\d{1,2})\\s+de\\s+${MONTH_NAME}\\s+de(?:l)?\\s+(\\d{4})`;
  const NUM_DATE = "(\\d{1,2})[\\/\\-.](\\d{1,2})[\\/\\-.](\\d{4})";
  const CLOSE_WORDS =
    "(?:hasta el|hasta|finaliza(?:r[aá])? el|terminar[aá] el|termina el|concluir[aá] el|antes del|fecha l[ií]mite(?: de presentaci[oó]n)?(?: de solicitudes)?(?: ser[aá])?(?: el)?:?|fin del plazo(?: ser[aá])?(?: el)?:?)";
  const candidates = [];
  let doubtful = false;
  const add = (match, opensAt, closesAt) => {
    if (!contextOk(raw, match.index, match[0].length)) return;
    if (!opensAt && !closesAt) {
      doubtful = true;
      return;
    }
    candidates.push({ opensAt, closesAt });
  };

  for (const m of raw.matchAll(new RegExp(`del\\s+(\\d{1,2})\\s+al\\s+(\\d{1,2})\\s+de\\s+${MONTH_NAME}\\s+de\\s+(\\d{4})`, "gi"))) {
    const month = monthOf(m[3]);
    add(m, realDay(Number(m[4]), month, Number(m[1])), realDay(Number(m[4]), month, Number(m[2])));
  }
  for (const m of raw.matchAll(new RegExp(`del\\s+(\\d{1,2})\\s+de\\s+${MONTH_NAME}\\s+al\\s+(\\d{1,2})\\s+de\\s+${MONTH_NAME}\\s+de\\s+(\\d{4})`, "gi"))) {
    const year = Number(m[5]);
    const openMonth = monthOf(m[2]);
    const closeMonth = monthOf(m[4]);
    // Sin año de apertura y con cambio de año («del 15 de diciembre al 15 de enero de 2027»): dudoso.
    if (openMonth > closeMonth) {
      if (contextOk(raw, m.index, m[0].length)) doubtful = true;
      continue;
    }
    add(m, realDay(year, openMonth, Number(m[1])), realDay(year, closeMonth, Number(m[3])));
  }
  for (const m of raw.matchAll(new RegExp(`desde el\\s+${MONTH_DATE}\\s+hasta el\\s+${MONTH_DATE}`, "gi"))) {
    add(m, realDay(Number(m[3]), monthOf(m[2]), Number(m[1])), realDay(Number(m[6]), monthOf(m[5]), Number(m[4])));
  }
  for (const m of raw.matchAll(new RegExp(`entre el\\s+(\\d{1,2})\\s+de\\s+${MONTH_NAME}\\s+(?:de\\s+(\\d{4})\\s+)?y el\\s+${MONTH_DATE}`, "gi"))) {
    const closeYear = Number(m[6]);
    const openMonth = monthOf(m[2]);
    const closeMonth = monthOf(m[5]);
    if (!m[3] && openMonth > closeMonth) {
      if (contextOk(raw, m.index, m[0].length)) doubtful = true;
      continue;
    }
    const openYear = m[3] ? Number(m[3]) : closeYear;
    add(m, realDay(openYear, openMonth, Number(m[1])), realDay(closeYear, closeMonth, Number(m[4])));
  }
  for (const m of raw.matchAll(new RegExp(`${NUM_DATE}\\s*(?:al|a|hasta|-)\\s*${NUM_DATE}`, "g"))) {
    add(m, realDay(Number(m[3]), Number(m[2]), Number(m[1])), realDay(Number(m[6]), Number(m[5]), Number(m[4])));
  }
  for (const m of raw.matchAll(new RegExp(`${CLOSE_WORDS}\\s+(?:el\\s+)?(?:d[ií]a\\s+)?${MONTH_DATE}`, "gi"))) {
    add(m, null, realDay(Number(m[3]), monthOf(m[2]), Number(m[1])));
  }
  for (const m of raw.matchAll(new RegExp(`${CLOSE_WORDS}\\s+(?:el\\s+)?(?:d[ií]a\\s+)?${NUM_DATE}`, "gi"))) {
    add(m, null, realDay(Number(m[3]), Number(m[2]), Number(m[1])));
  }
  for (const m of raw.matchAll(new RegExp(`desde el\\s+(?:d[ií]a\\s+)?${MONTH_DATE}`, "gi"))) {
    add(m, realDay(Number(m[3]), monthOf(m[2]), Number(m[1])), null);
  }
  // Fecha de cierre con día y mes pero sin año («hasta el 30 de abril»): no se adivina el año.
  for (const m of raw.matchAll(new RegExp(`${CLOSE_WORDS}\\s+(?:el\\s+)?(?:d[ií]a\\s+)?(\\d{1,2})\\s+de\\s+${MONTH_NAME}(?!\\s+de(?:l)?\\s+\\d{4})`, "gi"))) {
    if (monthOf(m[2]) && contextOk(raw, m.index, m[0].length)) doubtful = true;
  }

  const closes = [...new Set(candidates.map((c) => c.closesAt).filter(Boolean))];
  const opens = [...new Set(candidates.map((c) => c.opensAt).filter(Boolean))];
  if (closes.length > 1 || (doubtful && closes.length === 0 && opens.length === 0) || (doubtful && closes.length >= 1)) {
    if (closes.length > 1 || doubtful) return { ...empty, ambiguous: true };
  }
  const closesAt = closes.length === 1 ? closes[0] : null;
  const opensAt = opens.length === 1 && (!closesAt || opens[0] <= closesAt) ? opens[0] : null;
  let deadlineNote = null;
  if (!closesAt) {
    const relative = raw.match(
      /plazo de (?:presentaci[oó]n(?: de (?:las )?solicitudes)? )?(?:ser[aá] de )?(?:(\d{1,3})|(un|uno|dos|tres|cinco|diez|quince|veinte|treinta)) (d[ií]as|mes(?:es)?)(?: (h[aá]biles|naturales))?[^.;]{0,120}/i
    );
    if (relative) {
      const note = relative[0].replace(/\s+/g, " ").trim();
      deadlineNote = note.charAt(0).toUpperCase() + note.slice(1);
      if (deadlineNote.length > 170) deadlineNote = `${deadlineNote.slice(0, 167)}…`;
    }
  }
  return { opensAt, closesAt, deadlineNote, ambiguous: false };
}

export function extractWho(text) {
  const match = String(text || "").match(
    /(?:podr[aá]n ser beneficiarios|podr[aá]n recibir ayuda|beneficiarios?|s[oó]lo podr[aá]n recibir|agricultores (?:activos )?que|ganaderos que|titulares de explotaciones)[^.]{8,220}/i
  );
  return match ? match[0].replace(/\s+/g, " ").trim() : null;
}

const EURO_RE = /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*(?:€|euros)/gi;

/** Importes en euros distintos que aparecen en el texto (normalizados). */
export function euroAmountsIn(text) {
  const raw = String(text || "").replace(/\s+/g, " ");
  return [...new Set([...raw.matchAll(EURO_RE)].map((m) => m[1].replace(/\./g, "").replace(",", ".")).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
}

/** Importe literal del texto. Si hay varios importes distintos, no se elige: `ambiguous`. */
export function extractAmountInfo(text) {
  const raw = String(text || "").replace(/\s+/g, " ");
  const amounts = euroAmountsIn(raw);
  if (amounts.length > 1) return { amount: null, ambiguous: true };
  const euros = raw.match(/[^.]{0,90}\d[\d.]*(?:,\d+)?\s*(?:€|euros)/i);
  if (euros) return { amount: euros[0].trim(), ambiguous: false };
  const pago = raw.match(/pago anual por (?:hect[aá]rea|animal|cabeza|colmena)[^.]{0,100}/i);
  return { amount: pago ? pago[0].trim() : null, ambiguous: false };
}

export function extractAmount(text) {
  return extractAmountInfo(text).amount;
}

export function extractImplies(text) {
  const match = String(text || "").match(
    /(?:el objeto de esta ayuda es|el objetivo de esta ayuda es|contribuye a|para hacer frente a)[^.]{8,220}/i
  );
  return match ? match[0].replace(/\s+/g, " ").trim() : null;
}

export function waterOf(text) {
  const raw = String(text || "");
  const secano = /\bsecano\b/i.test(raw);
  const regadio = /\bregad[ií]o\b/i.test(raw);
  if (secano && regadio) return "ambos";
  if (secano) return "secano";
  if (regadio) return "regadio";
  return null;
}

export function cropsIn(text) {
  const raw = String(text || "");
  return CROP_RULES.filter((rule) => rule.re.test(raw)).map((rule) => rule.id);
}

export function daysUntil(value, todayKey) {
  if (!value || !todayKey) return null;
  const key = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !/^\d{4}-\d{2}-\d{2}$/.test(todayKey)) return null;
  const close = Date.parse(`${key}T00:00:00Z`);
  const today = Date.parse(`${todayKey}T00:00:00Z`);
  if (Number.isNaN(close) || Number.isNaN(today)) return null;
  return Math.round((close - today) / 86400000);
}

export function statusOf(aid, todayKey) {
  if (!aid) return "sin_plazo";
  if (aid.deadlineNote && /sin plazo/i.test(aid.deadlineNote)) return "sin_plazo";
  const openDays = aid.opensAt ? daysUntil(aid.opensAt, todayKey) : null;
  const closeDays = aid.closesAt ? daysUntil(aid.closesAt, todayKey) : null;
  if (openDays != null && openDays > 0) return "proxima";
  if (closeDays != null && closeDays < 0) return "cerrada";
  if (closeDays != null && closeDays <= 15) return "cierra_pronto";
  if (closeDays != null) return "abierta";
  // Solo con fecha de apertura pasada no sabemos si sigue abierta: no se afirma.
  if (aid.sourceOpen === true) return "abierta";
  return "sin_plazo";
}

export function legacyZoneOf(place) {
  if (place?.province?.includes("37")) return "mi-zona";
  if (place?.ccaa?.includes("es-cl")) return "cyl";
  return "nacional";
}

/** Texto del lugar, de lo más concreto elegido: «Salamanca (Peñaranda de Bracamonte, Salamanca) · Zamora». */
export function placeLabel(place) {
  const where = normalizePlace(place);
  if (!where.ccaa.length) return "España";
  const parts = [];
  for (const c of where.ccaa) {
    const provs = where.province.filter((id) => provinceOf(id)?.ccaa === c);
    if (!provs.length) { parts.push(ccaaOf(c).label); continue; }
    for (const p of provs) {
      const coms = where.comarca.filter((id) => id.startsWith(p)).map((id) => comarcaOf(id).label);
      parts.push(coms.length ? `${provinceOf(p).label} (${coms.join(", ")})` : provinceOf(p).label);
    }
  }
  return parts.join(" · ");
}

export function inZone(zone, pref) {
  if (pref === "mi-zona") return zone === "salamanca" || zone === "cyl" || zone === "nacional";
  if (pref === "cyl") return zone === "cyl" || zone === "salamanca";
  if (pref === "salamanca") return zone === "salamanca";
  if (pref === "nacional") return zone === "nacional";
  return true;
}

export function forYou(item, prefs) {
  const preferences = normalizePrefs(prefs);
  const sectors = item?.sectors || [];
  const sectorOk = preferences.sector === "todos" || sectors.includes(preferences.sector);
  const waterOk = !sectorScope(preferences.sector).agricultura || !item?.water || item.water === "ambos" || preferences.water.includes(item.water);
  const crops = item?.crops || [];
  const cropsOk = !crops.length || !preferences.crops.length || crops.some((id) => preferences.crops.includes(id));
  const zoneOk = placeAllows(item?.zone || "nacional", preferences.place);
  const types = itemInfoTypes(item);
  const infoOk = types.some((id) => preferences.info.includes(id));
  return Boolean(sectorOk && waterOk && cropsOk && zoneOk && infoOk);
}

/**
 * Cuántos tipos de explotación (ganadería) o actividades (pesca) elegidos salen escritos tal cual
 * en el texto oficial. No se deduce nada: si la palabra no está, no cuenta.
 */
export function activityHits(item, prefs) {
  const preferences = normalizePrefs(prefs);
  const text = itemText(item);
  if (!text) return 0;
  const rules = [
    ...FARM_TYPES.filter((rule) => preferences.farm.includes(rule.id)),
    ...FISHING.filter((rule) => preferences.fishing.includes(rule.id)),
  ];
  return rules.filter((rule) => rule.re.test(text)).length;
}

export function matchScore(item, prefs, todayKey) {
  const preferences = normalizePrefs(prefs);
  const kinds = itemInfoTypes(item);
  let info = 0;
  preferences.infoOrder.forEach((id, index) => {
    if (kinds.includes(id)) info = Math.max(info, (preferences.infoOrder.length - index) * 100);
  });
  const sectors = item?.sectors || [];
  const sector = preferences.sector === "todos" ? 30 : sectors.includes(preferences.sector) ? 80 : 0;
  let zone = 0;
  const itemZone = item?.zone || "nacional";
  if (preferences.zone === "mi-zona") {
    zone = itemZone === "salamanca" ? 50 : itemZone === "cyl" ? 40 : itemZone === "nacional" ? 20 : 0;
  } else if (placeAllows(itemZone, preferences.place)) zone = 40;
  const water = !sectorScope(preferences.sector).agricultura ? 0 : !item?.water ? 4 : item.water === "ambos" || preferences.water.includes(item.water) ? 25 : 0;
  const hits = (item?.crops || []).filter((id) => preferences.crops.includes(id)).length;
  const crops = hits ? 15 + hits * 12 : item?.crops?.length ? 0 : 4;
  const kind = activityHits(item, preferences);
  const activity = kind ? 15 + kind * 12 : 0;
  const left = daysUntil(item?.aid?.closesAt, todayKey);
  const soon = left != null && left >= 0 && left <= 15 ? 70 : 0;
  return info + sector + zone + water + crops + activity + soon;
}

/**
 * Grupo de orden: primero el sector elegido (con lo que cierra pronto delante), luego lo que cierra pronto
 * y luego el resto. No hay ningún sector fijo: si se elige Ganadería, Ganadería pasa delante.
 */
export function digestGroup(item, prefs, todayKey) {
  const preferences = normalizePrefs(prefs);
  const sectors = item?.sectors || [];
  const left = daysUntil(item?.aid?.closesAt, todayKey);
  const soon = left != null && left >= 0 && left <= 15;
  const preferred = preferences.sector === "todos" || sectors.includes(preferences.sector);
  if (preferred && soon) return 0;
  if (preferred) return 1;
  if (soon) return 2;
  return 3;
}

/**
 * Orden de las listas y del resumen. Nunca quita nada: solo ordena.
 * 1) sector elegido, 2) tipos de información elegidos en su orden, 3) plazo que cierra pronto,
 * 4) zona, agua y cultivos, 5) fecha de cierre y título.
 */
export function compareItems(a, b, prefs, todayKey) {
  const preferences = normalizePrefs(prefs);
  const sectorOf = (item) => (preferences.sector === "todos" || (item?.sectors || []).includes(preferences.sector) ? 0 : 1);
  const sector = sectorOf(a) - sectorOf(b);
  if (sector) return sector;
  const rank = infoRank(a, preferences) - infoRank(b, preferences);
  if (rank) return rank;
  const group = digestGroup(a, preferences, todayKey) - digestGroup(b, preferences, todayKey);
  if (group) return group;
  const score = matchScore(b, preferences, todayKey) - matchScore(a, preferences, todayKey);
  if (score) return score;
  const closeA = a?.aid?.closesAt || "9999-99-99";
  const closeB = b?.aid?.closesAt || "9999-99-99";
  if (closeA !== closeB) return closeA < closeB ? -1 : 1;
  return String(a?.title || "").localeCompare(String(b?.title || ""), "es");
}
