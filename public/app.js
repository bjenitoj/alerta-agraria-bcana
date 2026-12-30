import {
  DEFAULT_PREFS,
  FARM_TYPES,
  FISHING,
  INFO_TYPES,
  PREFS_STORAGE_KEY,
  SECTORS,
  WATERS,
  ZONES,
  CROP_RULES,
  compareItems,
  cropsForSector,
  daysUntil,
  digestSelection,
  forYou,
  isPescaItem,
  itemInfoTypes,
  madridTodayKey,
  normalizePrefs,
  PESCA_ENABLED,
  prefsSummary,
  sectorScope,
} from "/mod/preferences.js";
import { CCAA, PLACES_SOURCE, normalizePlace, provinceOf, comarcaOf, ccaaOf, placeAllows } from "/mod/places.js";
import { placeLabel } from "/mod/preferences.js";
import { closesWithin, deadlineInfo, fmtDayKey, hasSourceUrl, icsHref, icsLink, itemDetails, whatsappUrl, whyForYou } from "/mod/aid-view.js";
import { absorbHideKeys, buildDeletedRows, createSyncCode, mergeSync, normalizeFavorite, normalizeSyncCode, syncAgeText } from "/mod/sync.js";
import QRCode from "/vendor/qrcode.js";

const tabsEl = document.getElementById("tabs");
const appEl = document.getElementById("app");
const stampEl = document.getElementById("stamp");
const qEl = document.getElementById("q");
const onlyNewEl = document.getElementById("onlyNew");
const onlyTodayBtn = document.getElementById("onlyToday");
const refreshBtn = document.getElementById("refresh");
const readAllBtn = document.getElementById("readAll");
const clearReadBtn = document.getElementById("clearRead");
const settingsBtn = document.getElementById("settingsBtn");
const toolsBtn = document.getElementById("toolsBtn");
const digestBtn = document.getElementById("digestBtn");
const favBtn = document.getElementById("favBtn");
const sectorChoices = document.getElementById("sectorChoices");
const zoneChoices = document.getElementById("zoneChoices");
const sectorBlocks = document.getElementById("sectorBlocks");
const cropsTitle = document.getElementById("cropsTitle");
const infoChoices = document.getElementById("infoChoices");
const cropChoices = document.getElementById("cropChoices");
const wizard = document.getElementById("wizard");
const wizardForm = document.getElementById("wizardForm");
const wizardStep = document.getElementById("wizardStep");
const wizardTitle = document.getElementById("wizardTitle");
const wizardLead = document.getElementById("wizardLead");
const wizardBody = document.getElementById("wizardBody");
const wizardBack = document.getElementById("wizardBack");
const wizardNext = document.getElementById("wizardNext");
const wizardDefault = document.getElementById("wizardDefault");
const prefSheet = document.getElementById("prefSheet");

const PATH = location.pathname.replace(/\/$/, "") || "/";
const QUIET = new Set(["/fuentes", "/quienes-somos", "/aviso-legal", "/privacidad", "/cookies", "/planes", "/herramientas"]);
const PRO_PLAN_COPY = "Próximamente: plan Pro con alertas personalizadas por cultivo y zona, avisos de plazos por correo/WhatsApp, calendario de la explotación.";

let onlyToday = false;
// «/#resumen» abre directamente el Resumen del día (lo usa el botón de la cabecera desde las páginas sueltas).
let active = location.hash === "#resumen" ? "resumen" : "inicio";
let prefs = normalizePrefs(null);
let wizardIndex = 0;
let wizardFirstRun = false;
let wizardBefore = null;
let state = {
  categories: [],
  items: [],
  archive: [],
  sources: {},
  sourceCatalog: [],
  digests: [],
  lastCollectAt: null,
  collecting: false,
};
let loadedStamp = "";

function isAdmin() {
  return document.body.classList.contains("admin");
}

function storageGet(key) {
  try {
    return localStorage.getItem(key) || sessionStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* el móvil puede bloquear el almacén */ }
  try { sessionStorage.setItem(key, value); } catch { /* igual que arriba */ }
}

let token = storageGet("alerta_token");
try {
  const params = new URLSearchParams(location.search);
  const entrada = params.get("entrada");
  if (entrada) {
    token = entrada;
    storageSet("alerta_token", token);
    params.delete("entrada");
    const rest = params.toString();
    history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
} catch { /* la dirección puede no tener búsqueda */ }

function cleanKey(value) {
  return String(value || "").normalize("NFKC").replace(/[\s\u200b\u200c\u200d\ufeff]/g, "");
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", "Bearer " + token);
  const target = token ? url + (url.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token) : url;
  return fetch(target, { ...options, headers, cache: "no-store" });
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function madridDay(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function fmtDay(value) {
  if (!value) return "No disponible";
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value).slice(0, 10) : madridDay(value);
  if (!key) return "No disponible";
  const [year, month, day] = key.split("-");
  return `${day}/${month}/${year}`;
}

function fmtStamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });
}

function canonicalUrl(url) {
  try {
    const parsed = new URL(String(url || ""));
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|fbclid|mc_|blobheader|blobnocache)/i.test(key)) parsed.searchParams.delete(key);
    }
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    const query = parsed.searchParams.toString();
    return `${parsed.hostname.replace(/^www\./, "")}${pathname}${query ? `?${query}` : ""}`.toLowerCase();
  } catch {
    return String(url || "").split("#")[0].trim().toLowerCase();
  }
}

function documentKeys(url, title = "") {
  const found = new Set();
  try {
    const parsed = new URL(String(url || ""));
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const id = parsed.searchParams.get("id");
    if (host && id && id.trim().length >= 6) found.add(`d:${host}:${id.trim().toLowerCase()}`);
  } catch { /* la url puede ser relativa */ }
  const blob = `${url || ""} ${title || ""}`;
  for (const match of blob.matchAll(/\b((?:boe|doue|bocyl)[-–][a-z0-9]+(?:[-–][a-z0-9]+){2,6})\b/gi)) {
    found.add(`d:${match[1].replace(/–/g, "-").toLowerCase()}`);
  }
  const uuid = blob.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuid) found.add(`d:${uuid[0].toLowerCase()}`);
  return [...found];
}

function titleKey(title) {
  return String(title || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function fullTitleKey(title) {
  return String(title || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function officialPair(item) {
  const blob = `${item?.url || ""} ${item?.title || ""}`;
  const bocyl = blob.match(/\bBOCYL-D-\d{8}-\d+-\d+\b/i);
  const boe = blob.match(/\bBOE-A-\d{4}-\d+\b/i);
  const bdns = item?.bdnsCode || (String(item?.url || "").match(/infosubvenciones\.es\/bdnstrans\/GE\/es\/convocatoria\/(\d+)/i) || [])[1] || "";
  return {
    bocyl: bocyl ? bocyl[0].toUpperCase() : "",
    boe: boe ? boe[0].toUpperCase() : "",
    bdns: bdns ? String(bdns) : "",
  };
}

function samePublication(a, b) {
  const urlA = canonicalUrl(a?.url);
  const urlB = canonicalUrl(b?.url);
  if (urlA && urlA === urlB) return true;
  const idA = officialPair(a);
  const idB = officialPair(b);
  if (idA.bocyl && idB.bocyl) return idA.bocyl === idB.bocyl;
  if (idA.boe && idB.boe) return idA.boe === idB.boe;
  if (idA.bdns && idB.bdns) return idA.bdns === idB.bdns;
  const titleA = fullTitleKey(a?.title);
  const titleB = fullTitleKey(b?.title);
  return titleA.length >= 40 && titleA === titleB;
}

function storyKeys(item) {
  const keys = [];
  if (item?.id) keys.push(item.id);
  const url = canonicalUrl(item?.url);
  const title = titleKey(item?.title);
  if (item?.kind === "linea") {
    if (url && title) keys.push(`t:${url}|${title}`);
    return keys;
  }
  if (url) keys.push(`u:${url}`);
  const full = fullTitleKey(item?.title);
  if (full.length >= 40) keys.push(`t:${full}`);
  else if (title.length >= 40) keys.push(`t:${title}`);
  for (const key of documentKeys(item?.url, item?.title)) keys.push(key);
  return keys;
}

function readSet(name) {
  try {
    return new Set(JSON.parse(localStorage.getItem(name) || "[]"));
  } catch {
    return new Set();
  }
}

function writeSet(name, values) {
  try {
    localStorage.setItem(name, JSON.stringify([...values].slice(-4000)));
  } catch { /* sin almacén local */ }
}

function absorbHidden(list) {
  const set = new Set();
  const gone = readSet("alerta_suprimidas");
  for (const key of list || []) {
    const text = String(key);
    if (/^(u|t|x|r|p|d):/.test(text)) set.add(text);
    if (/^(u|t|x|d):/.test(text)) gone.add(text);
  }
  writeSet("alerta_ocultas", set);
  writeSet("alerta_suprimidas", gone);
}

async function pushSuppressed() {
  if (!token) return;
  const hidden = [...readSet("alerta_suprimidas")].filter((key) => /^(u|t|x|d):/.test(String(key)));
  if (!hidden.length) return;
  try {
    await api("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden, archive: [], items: [] }),
    });
  } catch { /* se reintenta en la siguiente carga */ }
}

function rememberMark(item, prefix) {
  const url = canonicalUrl(item?.url);
  if (!url) return;
  const set = readSet("alerta_ocultas");
  set.add(prefix + url);
  writeSet("alerta_ocultas", set);
}

function forgetMark(item, prefix) {
  const url = canonicalUrl(item?.url);
  if (!url) return;
  const set = readSet("alerta_ocultas");
  set.delete(prefix + url);
  writeSet("alerta_ocultas", set);
}

function remember(item, bucket) {
  const set = readSet(bucket);
  for (const key of storyKeys(item)) set.add(key);
  writeSet(bucket, set);
}

function forgetHideSets(keys) {
  for (const name of ["alerta_ocultas", "alerta_suprimidas"]) {
    const set = readSet(name);
    let changed = false;
    for (const key of keys || []) if (set.delete(String(key))) changed = true;
    if (changed) writeSet(name, set);
  }
}

function suppress(item) {
  remember(item, "alerta_suprimidas");
}

function unseen(items, bucket, options = {}) {
  // v5.6: las listas de ocultas/suprimidas son solo de la administración; al público no se le oculta nada.
  const admin = isAdmin();
  const hidden = admin ? readSet(bucket) : new Set();
  const gone = options.keepArchived || !admin ? new Set() : readSet("alerta_suprimidas");
  const out = [];
  for (const item of items || []) {
    const keys = storyKeys(item);
    if (keys.some((key) => hidden.has(key) || gone.has(key))) continue;
    if (item.kind !== "linea" && out.some((prev) => prev.kind !== "linea" && samePublication(prev, item))) continue;
    out.push(item);
  }
  return out;
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { prefs: normalizePrefs(DEFAULT_PREFS), saved: false };
    return { prefs: normalizePrefs(JSON.parse(raw)), saved: true };
  } catch {
    return { prefs: normalizePrefs(DEFAULT_PREFS), saved: false };
  }
}

function savePrefs(next, options = {}) {
  const updatedAt = options.keepTime && next?.updatedAt ? next.updatedAt : new Date().toISOString();
  prefs = normalizePrefs({ ...next, updatedAt });
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* se mantiene en memoria */ }
  askPersistentStorage();
  paintPrefsNote();
  if (!options.silent) scheduleSync();
  return prefs;
}

let persistAsked = false;
/** Pide al navegador que no borre lo guardado en este dispositivo (si lo permite). */
function askPersistentStorage() {
  if (persistAsked) return;
  persistAsked = true;
  try {
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  } catch { /* no todos los navegadores lo tienen */ }
}

function isStandalone() {
  try {
    return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    return false;
  }
}

function paintPrefsNote() {
  const note = document.getElementById("prefsAccountNote");
  if (!note) return;
  note.textContent = isStandalone()
    ? "Guardado solo en esta app (aparte de Safari)."
    : "Guardado solo en este dispositivo.";
}

async function loadSession() {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch("/api/sesion", { cache: "no-store", headers });
  const data = await res.json().catch(() => ({}));
  const admin = Boolean(data.admin);
  document.body.classList.toggle("admin", admin);
  if (token && !admin) {
    token = "";
    try {
      localStorage.removeItem("alerta_token");
      sessionStorage.removeItem("alerta_token");
    } catch { /* el almacén puede estar cerrado */ }
  }
  if (data.plans) state.plans = data.plans;
  paintPrefsNote();
}

/** Iconos sencillos de cada opción (solo decoración, el lector de pantalla lee la etiqueta).
 *  Agricultura, Ganadería y Pesca usan el SVG de GLYPH (se rellena justo debajo). */
const EMOJI = {
  agricultura: "", ganaderia: "", pesca: "", todos: "🌐",
  ayudas: "💶", pac: "🇪🇺", normativa: "📜", alertas: "⚠️",
  "mi-zona": "⭐", salamanca: "📍", cyl: "🏰", nacional: "🇪🇸",
  secano: "☀️", regadio: "💧",
  cereal: "🌾", girasol: "🌻", mejorantes: "🫘", maiz: "🌽", remolacha: "🥕", vinedo: "🍇", olivar: "🫒",
  horticolas: "🍅", vacuno: "🐄", "ovino-caprino": "🐑", porcino: "🐖", avicola: "🐔", apicultura: "🐝",
  lacteo: "🥛", peces: "🐠", moluscos: "🐚", crustaceos: "🦐", algas: "🌿",
  extensiva: "🌳", intensiva: "🏭", mixta: "🔄", autoconsumo: "🏡",
  "pesca-maritima": "🎣", marisqueo: "🦪", acuicultura: "🐟", "pesca-continental": "🏞️",
};
/** Etiquetas cortas para las tarjetas (la etiqueta completa queda para lectores de pantalla). */
const SHORT = { ayudas: "Ayudas", "mi-zona": "Salamanca y CyL", mejorantes: "Leguminosas", horticolas: "Huerta y frutales", "ovino-caprino": "Ovino y caprino" };

/** Segundo bloque del paso 2, según el sector: tierra, tipo de explotación o actividad. */
const SECTOR_BLOCKS = [
  { sector: "agricultura", title: "Tierra", list: WATERS, group: "water" },
  { sector: "ganaderia", title: "Tipo de explotación", list: FARM_TYPES, group: "farm" },
  { sector: "pesca", title: "Actividad", list: FISHING, group: "fishing" },
];
const sectorName = (id) => SECTORS.find((item) => item.id === id)?.label || "";
const sectorHead = (id, extra = "") => `<p class="sector-head"><span aria-hidden="true">${EMOJI[id]}</span> ${escapeHtml(sectorName(id))}${extra ? ` · ${escapeHtml(extra)}` : ""}</p>`;
const CROPS_TITLE = {
  agricultura: ["¿Qué cultivas?", "Cultivos"],
  ganaderia: ["¿Qué crías?", "Especies"],
  pesca: ["¿Qué pescas o crías?", "Especies"],
  todos: ["¿Qué cultivas, crías o pescas?", "Cultivos y especies"],
};
const PLACE_TITLE = { pesca: "¿Dónde trabajas?" };

/** Bloques que dependen del sector. Con «Todos», cada uno bajo su sector y más compactos. */
function pescaLocked(group, item) {
  if (PESCA_ENABLED) return false;
  if (group === "sector" && item?.id === "pesca") return true;
  if (group === "fishing") return true;
  if (group === "crops" && item?.sector === "pesca") return true;
  return false;
}

function sectorBlocksHtml(current) {
  const scope = sectorScope(current.sector);
  const many = current.sector === "todos";
  return SECTOR_BLOCKS.filter((block) => scope[block.sector] || (!PESCA_ENABLED && block.sector === "pesca" && many))
    .map((block) => {
      const locked = pescaLocked(block.group, { id: block.sector, sector: block.sector });
      const hint = !many && block.group !== "water" && !locked ? ' <span class="hint">Puedes marcar varios</span>' : "";
      const soon = locked ? ` <span class="soon-tag">Próximamente</span>` : "";
      // Con «Todos», una sola línea pequeña: icono del sector y «Agricultura · Tierra».
      const head = many ? sectorHead(block.sector, block.title) + soon : `<p>${block.title}${hint}${soon}</p>`;
      return `<div class="choice-block${locked ? " soon" : ""}" data-block="${block.group}"${locked ? ' aria-disabled="true"' : ""}>${head}<div class="tiles${many ? " tiles-compact" : ""}">${choiceButtons(block.list, current[block.group], block.group)}</div></div>`;
    })
    .join("");
}

/** Solo los cultivos o especies del sector elegido. Con «Todos», agrupados por sector. */
function cropTilesHtml(current) {
  const enabled = cropsForSector(current.sector).map(({ id, label, sector }) => ({ id, label, sector }));
  const showPesca = !PESCA_ENABLED && current.sector === "todos";
  const pescaCrops = showPesca
    ? CROP_RULES.filter((rule) => rule.sector === "pesca").map(({ id, label, sector }) => ({ id, label, sector }))
    : [];
  const list = [...enabled, ...pescaCrops.filter((item) => !enabled.some((row) => row.id === item.id))];
  if (current.sector !== "todos") return `<div class="tiles tiles-compact">${choiceButtons(list, current.crops, "crops")}</div>`;
  return ["agricultura", "ganaderia", "pesca"]
    .map((sector) => {
      const locked = !PESCA_ENABLED && sector === "pesca";
      const soon = locked ? ` <span class="soon-tag">Próximamente</span>` : "";
      return `<div class="crop-group${locked ? " soon" : ""}" data-sector="${sector}"${locked ? ' aria-disabled="true"' : ""}>${sectorHead(sector)}${soon}<div class="tiles tiles-compact">${choiceButtons(list.filter((item) => item.sector === sector), current.crops, "crops")}</div></div>`;
    })
    .join("");
}

function choiceButtons(list, selected, group, options = {}) {
  return list
    .map((item) => {
      const locked = pescaLocked(group, item);
      const on = !locked && (Array.isArray(selected) ? selected.includes(item.id) : selected === item.id);
      const mark = !on ? "" : options.numbered
        ? `<span class="tile-badge num" aria-hidden="true">${selected.indexOf(item.id) + 1}</span>`
        : `<span class="tile-badge" aria-hidden="true">✓</span>`;
      const short = SHORT[item.id] || item.label;
      const aria = locked ? `${item.label}, Próximamente` : options.numbered && on ? `${item.label}, prioridad ${selected.indexOf(item.id) + 1}` : item.label;
      const soon = locked ? `<span class="soon-tag">Próximamente</span>` : "";
      return `<button type="button" class="tile ${on ? "on" : ""}${locked ? " soon" : ""}" data-group="${group}" data-id="${item.id}" aria-pressed="${on ? "true" : "false"}"${locked ? ' disabled aria-disabled="true"' : ""} aria-label="${escapeHtml(aria)}"><span class="tile-icon" aria-hidden="true">${EMOJI[item.id] || "•"}</span><span class="tile-label">${escapeHtml(short)}</span>${soon}${mark}</button>`;
    })
    .join("");
}

function svgIcon(body) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

/** v6.4 · Sectores: mismo trazo, esquinas redondas y un acento cálido (trigo, barro, arena). */
function sectorIcon(id, body) {
  return `<svg class="sector-ico s-${id}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

const GLYPH = {
  agricultura: sectorIcon("agricultura", `<path d="M12 21.2V7"/><path d="M12 18 8.2 15.6M12 18l3.8-2.4M12 14.4 8.8 12.2M12 14.4l3.2-2.2M12 11 9.4 9M12 11l2.6-2"/><path class="accent" d="M12 4.8c.9.8.9 1.6 0 2.5-.9-.9-.9-1.7 0-2.5z"/>`),
  ganaderia: sectorIcon("ganaderia", `<path d="M8.4 9.6 6.5 6.4M15.6 9.6 17.5 6.4"/><path d="M7.2 11.4c-1.5.4-2.4 1.5-2.2 2.9.2 1.1 1.1 1.8 2.2 1.9"/><path d="M16.8 11.4c1.5.4 2.4 1.5 2.2 2.9-.2 1.1-1.1 1.8-2.2 1.9"/><path d="M8 12.4c0-2.4 1.7-4.2 4-4.2s4 1.8 4 4.2v2.6c0 2.5-1.8 4.4-4 4.4s-4-1.9-4-4.4z"/><circle class="accent" cx="10.1" cy="13.6" r=".85"/><circle class="accent" cx="13.9" cy="13.6" r=".85"/><path d="M10.1 16.3h3.8c.55 0 .95.38.95.9s-.4.9-.95.9h-3.8c-.55 0-.95-.38-.95-.9s.4-.9.95-.9z"/>`),
  pesca: sectorIcon("pesca", `<path d="M3.6 12.2c2.5-3.3 5.6-4.6 9-4.6 2.5 0 4.2 1 5.3 2.5L21 8.2v8l-3.1-1.9c-1.1 1.5-2.8 2.5-5.3 2.5-3.4 0-6.5-1.3-9-4.6z"/><circle class="accent" cx="8.3" cy="11.5" r=".85"/><path class="accent" d="M21 8.2 17.8 12.2 21 16.2"/>`),
  todos: svgIcon(`<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>`),
  ayuda: svgIcon(`<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5c.6-1 1.4-1.5 2.5-1.5 1.6 0 2.5.9 2.5 2s-.8 1.8-2.5 2-2.6.8-2.6 2 1 2 2.6 2c1.1 0 2-.5 2.5-1.4"/>`),
  pac: svgIcon(`<path d="M12 20V9"/><path d="M12 13c-2.2-1.2-4.2-1-6.2.2 0-3.2 1.6-5.4 6.2-6.2 4.6.8 6.2 3 6.2 6.2-2-.2-4-.4-6.2-.2z"/>`),
  norma: svgIcon(`<path d="M7 3.5h7l4 4V20H7z"/><path d="M14 3.5V8h4M9 12h6M9 16h6"/>`),
  alerta: svgIcon(`<path d="M12 4a5 5 0 0 1 5 5v3l1.5 2.5H5.5L7 12V9a5 5 0 0 1 5-5z"/><path d="M10 18a2 2 0 0 0 4 0"/>`),
  plazo: svgIcon(`<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/>`),
};
EMOJI.agricultura = GLYPH.agricultura;
EMOJI.ganaderia = GLYPH.ganaderia;
EMOJI.pesca = GLYPH.pesca;

function icon(name) {
  return `<span class="type">${GLYPH[name] || ""}</span>`;
}

// v5.9 · Zona = 4 desplegables en cascada: País › Comunidad autónoma › Provincia › Comarca agraria (MAPA).
// Cada nivel después de País es opcional («Todas»). Se guarda en prefs.place.
function placeSelectsHtml(place) {
  // v5.9: selección múltiple con casillas dentro de un desplegable (<details>): va bien en iPhone/iPad.
  const where = normalizePlace(place);
  const provinces = CCAA.filter((c) => where.ccaa.includes(c.id)).flatMap((c) => c.provinces.map((p) => ({ ...p, group: c.label })));
  const comarcas = provinces.filter((p) => where.province.includes(p.id)).flatMap((p) => p.comarcas.map((c) => ({ ...c, group: p.label })));
  const summary = (chosen, all) => (!chosen.length ? "Todas" : chosen.length <= 2 ? chosen.map((id) => titleCase(all.find((x) => x.id === id)?.label || "")).join(", ") : `${chosen.length} elegidas`);
  const box = (level, label, options, chosen, open) => {
    const disabled = !options.length;
    let lastGroup = "";
    const rows = options.map((o) => {
      const head = o.group && o.group !== lastGroup && new Set(options.map((x) => x.group)).size > 1 ? `<p class="place-group">${escapeHtml(o.group)}</p>` : "";
      lastGroup = o.group || "";
      return `${head}<label class="place-check"><input type="checkbox" data-place-level="${level}" value="${escapeHtml(o.id)}"${chosen.includes(o.id) ? " checked" : ""}> <span>${escapeHtml(titleCase(o.label))}</span></label>`;
    }).join("");
    return `<details class="place-field place-multi" data-place-box="${level}"${open ? " open" : ""}${disabled ? " aria-disabled=\"true\"" : ""}>
      <summary><span class="place-label">${label}</span><span class="place-value">${escapeHtml(disabled ? "Elige antes el nivel de arriba" : summary(chosen, options))}</span></summary>
      ${disabled ? "" : `<div class="place-options">${rows}</div>`}
    </details>`;
  };
  return `<div class="place-selects">
    <label class="place-field"><span class="place-label">País</span><select data-place="country"><option value="es" selected>España</option></select></label>
    ${box("ccaa", "Comunidad autónoma", CCAA, where.ccaa, openPlaceBoxes.has("ccaa"))}
    ${box("province", "Provincia", provinces, where.province, openPlaceBoxes.has("province"))}
    ${box("comarca", "Comarca agraria", comarcas, where.comarca, openPlaceBoxes.has("comarca"))}
  </div><p class="hint">Puedes elegir varias en cada nivel. Se enseña lo de cada zona elegida y lo de encima (provincia, comunidad, España), nunca lo de zonas que no elegiste. Comarcas agrarias oficiales del <a href="${escapeHtml(PLACES_SOURCE.url)}" target="_blank" rel="noopener">MAPA ↗</a>.</p>`;
}function placeText(place) {
  return placeLabel(place).replace(/\(([^)]*)\)/g, (m, inner) => `(${inner.split(", ").map(titleCase).join(", ")})`);
}function titleCase(text) {
  return String(text || "").toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y|El)\b(?!$)/g, (w, x, i) => (i ? w.toLowerCase() : w));
}
const openPlaceBoxes = new Set();
function changePlace(level, value, on) {
  const where = normalizePlace(prefs.place);
  const now = new Set(where[level]);
  if (on) now.add(value); else now.delete(value);
  where[level] = [...now];
  savePrefs({ ...prefs, place: normalizePlace(where) });
  renderChoices();
  document.querySelectorAll("[data-wizard-place]").forEach((el) => { el.innerHTML = placeSelectsHtml(prefs.place); });
  render();
}document.addEventListener("change", (event) => {
  const box = event.target.closest?.("input[data-place-level]");
  if (box) changePlace(box.dataset.placeLevel, box.value, box.checked);
});
document.addEventListener("toggle", (event) => {
  const box = event.target?.dataset?.placeBox;
  if (box) { if (event.target.open) openPlaceBoxes.add(box); else openPlaceBoxes.delete(box); }
}, true);

function renderChoices() {
  if (!sectorChoices) return;
  // v5.8: sin «Todos»; selección múltiple, la misma que los chips Agricultura / Ganadería / Pesca.
  sectorChoices.innerHTML = choiceButtons(CHIP_SECTORS, currentSectors(), "sector");
  zoneChoices.innerHTML = placeSelectsHtml(prefs.place);
  if (sectorBlocks) sectorBlocks.innerHTML = sectorBlocksHtml(prefs);
  if (infoChoices) infoChoices.innerHTML = choiceButtons(INFO_TYPES, prefs.info, "info", { numbered: true });
  cropChoices.innerHTML = cropTilesHtml(prefs);
  if (cropsTitle) cropsTitle.textContent = (CROPS_TITLE[prefs.sector] || CROPS_TITLE.todos)[1];
}

function togglePref(group, id) {
  const next = { ...prefs, water: [...prefs.water], crops: [...prefs.crops], farm: [...prefs.farm], fishing: [...prefs.fishing], info: [...prefs.info], infoOrder: [...prefs.infoOrder] };
  if (!PESCA_ENABLED && (id === "pesca" || group === "fishing" || (group === "crops" && CROP_RULES.some((rule) => rule.id === id && rule.sector === "pesca")))) return;
  if (group === "sector") {
    // v5.8: varios sectores a la vez. Internamente, uno solo = ese sector; ninguno o varios = «todos» (para cultivos).
    const now = currentSectors();
    const chosen = now.includes(id) ? now.filter((entry) => entry !== id) : [...now, id];
    saveChosenSectors(chosen);
    next.sector = chosen.length === 1 ? chosen[0] : "todos";
  }
  if (group === "zone") next.zone = id;
  if (group === "water") {
    const has = next.water.includes(id);
    if (has && next.water.length === 1) return;
    next.water = has ? next.water.filter((item) => item !== id) : [...next.water, id];
  }
  // Al cambiar de sector, lo que ya no aplica se quita al guardar (normalizePrefs). La zona se queda.
  if (group === "farm" || group === "fishing") {
    next[group] = next[group].includes(id) ? next[group].filter((item) => item !== id) : [...next[group], id];
  }
  if (group === "crops") {
    next.crops = next.crops.includes(id) ? next.crops.filter((item) => item !== id) : [...next.crops, id];
  }
  if (group === "info") {
    // Se pueden marcar varios. El orden en que se pulsan es el orden en que salen; siempre queda al menos uno.
    const has = next.info.includes(id);
    if (has && next.info.length === 1) return;
    next.info = has ? next.info.filter((item) => item !== id) : [...next.info, id];
    next.infoOrder = [...next.info, ...next.infoOrder.filter((item) => !next.info.includes(item))];
  }
  savePrefs(next);
  renderChoices();
  render();
}

const FAV_KEY = "alerta_favoritas_v1";
const FAV_REMOVED_KEY = "alerta_favoritas_bajas_v1";
// v5.6: ya no se ocultan noticias. Se borra la lista antigua para que todo vuelva a verse.
const OLD_HIDE_KEY = "alerta_ocultadas_v1";
const OPEN_KEY = "alerta_solo_abiertas";

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

let syncReady = false;
let syncing = false;
let syncTimer = null;
let syncAvailable = null;

function writeJson(key, value, options = {}) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacén local, queda en esta visita */ }
  if (!options.silent && (key === FAV_KEY || key === READ_KEY || key === FAV_REMOVED_KEY)) scheduleSync();
}

function storedFavorites(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw)) {
    const fav = normalizeFavorite(id, value);
    if (fav) out[fav.id || id] = fav;
  }
  return out;
}
let favorites = storedFavorites(readJson(FAV_KEY, {}));
if (!favorites || typeof favorites !== "object" || Array.isArray(favorites)) favorites = {};
try {
  if (JSON.stringify(favorites) !== localStorage.getItem(FAV_KEY)) writeJson(FAV_KEY, favorites, { silent: true });
} catch { /* sin almacén local */ }
let favoriteRemoved = readJson(FAV_REMOVED_KEY, {});
if (!favoriteRemoved || typeof favoriteRemoved !== "object" || Array.isArray(favoriteRemoved)) favoriteRemoved = {};
try { localStorage.removeItem(OLD_HIDE_KEY); } catch { /* sin almacén local */ }
// ── Leídas y borradas (v5.5) ─────────────────────────────────────────────────────────────
// Como en la app original: tocar una noticia la marca como leída (se ve más apagada) y «Borrar leídas»
// las quita de la vista. Aquí se guarda SOLO en este dispositivo (localStorage «alerta_leidas_v1»):
// { v: 1, read: { clave: fecha }, deleted: { clave: fecha } }. Sin cuentas y sin enviar nada al servidor.
// Cada marca caduca a los 15 días (como la app original, que guardaba lo borrado 15 días).
const READ_KEY = "alerta_leidas_v1";
const READ_TTL_DAYS = 15;
const READ_MAX = 3000;

function emptyReadStore() {
  return { v: 1, read: {}, unread: {}, deleted: {}, deletedInfo: {}, gone: {}, restored: {}, aliases: {} };
}

/** Quita de la lista lo borrado hace más de 15 días. La clave se queda en `gone` para que no vuelva a salir. */
function pruneReadStore(store, nowMs = Date.now()) {
  const out = emptyReadStore();
  const limit = nowMs - READ_TTL_DAYS * 86400000;
  for (const bucket of ["read", "unread", "restored"]) {
    const entries = Object.entries((store && typeof store[bucket] === "object" && store[bucket]) || {})
      .filter(([key, when]) => key && Number.isFinite(Date.parse(when)) && Date.parse(when) >= limit)
      .sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]))
      .slice(-READ_MAX);
    out[bucket] = Object.fromEntries(entries);
  }
  const gone = { ...(store?.gone || {}) };
  const info = store?.deletedInfo || {};
  const deletedEntries = Object.entries((store && typeof store.deleted === "object" && store.deleted) || {})
    .filter(([key, when]) => key && Number.isFinite(Date.parse(when)));
  for (const [key, when] of deletedEntries) {
    if (Date.parse(when) < limit) gone[key] = 1;
  }
  const recent = deletedEntries
    .filter(([, when]) => Date.parse(when) >= limit)
    .sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]))
    .slice(-READ_MAX);
  out.deleted = Object.fromEntries(recent);
  out.gone = Object.fromEntries(Object.entries(gone).slice(-READ_MAX));
  for (const key of Object.keys(out.deleted)) {
    const row = info[key];
    if (row && typeof row === "object") {
      out.deletedInfo[key] = {
        title: String(row.title || "").slice(0, 350),
        source: String(row.source || "").slice(0, 120),
        at: row.at || out.deleted[key],
      };
    }
  }
  const alive = new Set([...Object.keys(out.deleted), ...Object.keys(out.gone)]);
  for (const [alias, primary] of Object.entries(store?.aliases || {})) {
    if (alive.has(primary) || alive.has(alias)) out.aliases[alias] = primary;
  }
  return out;
}

function loadReadStore(nowMs = Date.now()) {
  let store = readJson(READ_KEY, null);
  if (!store || typeof store !== "object" || Array.isArray(store)) {
    store = emptyReadStore();
    // Las marcas de antes (solo ids, «alerta_leidas_local») pasan a leídas con la fecha de hoy.
    const old = readJson("alerta_leidas_local", []);
    if (Array.isArray(old)) for (const id of old) if (id) store.read[`id:${id}`] = new Date(nowMs).toISOString();
  }
  return pruneReadStore(store, nowMs);
}

let readStore = loadReadStore();
writeJson(READ_KEY, readStore);

function readKeyOf(item) {
  return cardKey(item);
}

/** v7.3 · Cada tarjeta se marca y se borra sola. No se agrupa por el enlace oficial ni por el título. */
function cardKey(item) {
  if (item?.id) return `id:${item.id}`;
  const url = canonicalUrl(item?.url);
  return url ? `u:${url}` : "";
}

function markKeys(item) {
  const key = cardKey(item);
  return key ? [key] : [];
}

/** La baja viaja con el id y con las claves antiguas (enlace, título, documento). Así una ayuda borrada en el iPad no reaparece en el iPhone. */
function deletionKeys(item) {
  const keys = new Set();
  if (item?.id) {
    keys.add(`id:${item.id}`);
    keys.add(String(item.id));
  }
  const url = canonicalUrl(item?.url);
  const title = String(item?.title || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  if (url) keys.add(`u:${url}`);
  if (item?.kind === "linea" && url && title) keys.add(`t:${url}|${title}`);
  for (const key of documentKeys(item?.url, item?.title)) keys.add(key);
  return [...keys];
}

function hasMark(bucket, item) {
  const keys = bucket === "deleted" ? deletionKeys(item) : markKeys(item);
  if (bucket !== "deleted") return keys.some((key) => readStore[bucket]?.[key]);
  const aliases = readStore.aliases || {};
  return keys.some((key) => readStore.deleted[key] || (aliases[key] && readStore.deleted[aliases[key]]));
}

function isReadItem(item) {
  const keys = markKeys(item);
  const unread = readStore.unread || {};
  let markedAt = 0;
  let clearedAt = 0;
  for (const key of keys) {
    const marked = Date.parse(readStore.read?.[key]);
    const cleared = Date.parse(unread[key]);
    if (Number.isFinite(marked) && marked > markedAt) markedAt = marked;
    if (Number.isFinite(cleared) && cleared > clearedAt) clearedAt = cleared;
  }
  if (clearedAt && clearedAt >= markedAt) return false;
  if (markedAt) return true;
  return Boolean(item?.read);
}

function isDeletedItem(item) {
  if (hasMark("deleted", item)) return true;
  const gone = readStore.gone || {};
  return deletionKeys(item).some((key) => gone[key]);
}

/** Borrada con el botón: la misma historia sale de todas las pestañas, menos de Favoritas. Marcarla no la quita. */
function isClearedItem(item) {
  return isDeletedItem(item);
}

function setRead(item, on) {
  const keys = markKeys(item);
  if (!keys.length) return;
  const now = new Date().toISOString();
  readStore.unread = readStore.unread || {};
  for (const key of keys) {
    if (on) {
      readStore.read[key] = now;
      delete readStore.unread[key];
    } else {
      delete readStore.read[key];
      readStore.unread[key] = now;
    }
  }
  if (item) item.read = Boolean(on);
  writeJson(READ_KEY, readStore);
}

/** Borra (oculta 15 días) las marcadas. Si alguna es favorita, la baja también se guarda para que no vuelva al sincronizar. */
function deleteReadItems(items) {
  const now = new Date().toISOString();
  const keys = [];
  readStore.aliases = readStore.aliases || {};
  for (const item of items || []) {
    if (!isReadItem(item) || isDeletedItem(item)) continue;
    const key = readKeyOf(item);
    if (!key || keys.includes(key)) continue;
    readStore.restored = readStore.restored || {};
    delete readStore.restored[key];
    for (const alias of deletionKeys(item)) delete readStore.restored[alias];
    readStore.deleted[key] = now;
    readStore.deletedInfo = readStore.deletedInfo || {};
    readStore.deletedInfo[key] = { title: item.title || "", source: item.sourceName || "", at: now };
    for (const alias of deletionKeys(item)) if (alias !== key) {
      readStore.deleted[alias] = now;
      readStore.aliases[alias] = key;
    }
    keys.push(key);
    if (isFavorite(item)) forgetFavorite(item.id, item, now);
  }
  writeJson(READ_KEY, readStore);
  return keys;
}

function undeleteKeys(keys) {
  const now = new Date().toISOString();
  readStore.restored = readStore.restored || {};
  const aliases = { ...(readStore.aliases || {}) };
  const dropped = [];
  for (const key of keys || []) {
    dropped.push(key);
    delete readStore.deleted[key];
    if (readStore.deletedInfo) delete readStore.deletedInfo[key];
    if (readStore.gone) delete readStore.gone[key];
    readStore.restored[key] = now;
    for (const [alias, primary] of Object.entries(aliases)) {
      if (primary !== key) continue;
      dropped.push(alias);
      delete readStore.deleted[alias];
      if (readStore.deletedInfo) delete readStore.deletedInfo[alias];
      if (readStore.gone) delete readStore.gone[alias];
      delete readStore.aliases[alias];
      readStore.restored[alias] = now;
    }
  }
  if (typeof forgetHideSets === "function") forgetHideSets(dropped);
  writeJson(READ_KEY, readStore);
}

function deletedStoryCount() {
  const aliases = new Set(Object.keys(readStore.aliases || {}));
  return Object.keys(readStore.deleted).filter((key) => !aliases.has(key)).length;
}

function restoreAllDeleted() {
  const now = new Date().toISOString();
  readStore.restored = readStore.restored || {};
  const keys = Object.keys(readStore.deleted);
  const n = deletedStoryCount();
  for (const key of keys) readStore.restored[key] = now;
  if (typeof forgetHideSets === "function") forgetHideSets(keys);
  readStore.deleted = {};
  readStore.aliases = {};
  writeJson(READ_KEY, readStore);
  return n;
}
// ── fin leídas y borradas ──

/** Oculta una pieza 15 días en todas las pestañas. Si ya estaba borrada, no cambia esa marca. */
function buryItem(item) {
  if (!item || isDeletedItem(item)) return [];
  const key = readKeyOf(item);
  if (!key) return [];
  const now = new Date().toISOString();
  readStore.aliases = readStore.aliases || {};
  readStore.restored = readStore.restored || {};
  delete readStore.restored[key];
  for (const alias of deletionKeys(item)) delete readStore.restored[alias];
  readStore.deleted[key] = now;
  readStore.deletedInfo = readStore.deletedInfo || {};
  readStore.deletedInfo[key] = { title: item.title || "", source: item.sourceName || "", at: now };
  for (const alias of deletionKeys(item)) if (alias !== key) {
    readStore.deleted[alias] = now;
    readStore.aliases[alias] = key;
  }
  writeJson(READ_KEY, readStore);
  return [key];
}

// v5.6: la app solo enseña lo que está abierto o sin plazo conocido. Lo cerrado y lo que aún no ha abierto
// (próximo) no sale en ningún sitio: listas, Inicio, Resumen, contadores ni favoritas. Ya no hay «Solo abiertas».
try { localStorage.removeItem(OPEN_KEY); } catch {}
function isLiveAid(aid, today = madridTodayKey()) {
  if (aid?.status === "cerrada" || aid?.status === "proxima") return false;
  const kind = deadlineInfo(aid, today).kind;
  return kind !== "closed" && kind !== "upcoming";
}

// v5.6: chips de sector de selección múltiple (Agricultura, Ganadería, Pesca). Ninguno = todo; varios = la suma.
const SECTOR_CHIPS_KEY = "alerta_sectores_v1";
const CHIP_SECTORS = SECTORS.filter((sector) => sector.id !== "todos");
// Se lee al usarla (las preferencias se cargan después): sin elección guardada, sale del sector de Mis preferencias.
let chosenSectors = null;
function currentSectors() {
  if (chosenSectors) return chosenSectors;
  try {
    const saved = JSON.parse(localStorage.getItem(SECTOR_CHIPS_KEY) || "null");
    if (Array.isArray(saved)) return (chosenSectors = saved.filter((id) => CHIP_SECTORS.some((sector) => sector.id === id) && (PESCA_ENABLED || id !== "pesca")));
  } catch {}
  return CHIP_SECTORS.some((sector) => sector.id === prefs.sector) ? [prefs.sector] : [];
}
function saveChosenSectors(next) {
  chosenSectors = (next || []).filter((id) => PESCA_ENABLED || id !== "pesca");
  try { localStorage.setItem(SECTOR_CHIPS_KEY, JSON.stringify(next)); } catch { /* queda en esta visita */ }
  touchView();
}

function itemKey(item) {
  return canonicalUrl(item?.url) || String(item?.id || "");
}

function isFavorite(item) {
  return Boolean(favorites[item?.id] || Object.values(favorites).some((fav) => fav.key && fav.key === itemKey(item)));
}

function snapshot(item) {
  const aid = item.aid || {};
  return {
    id: item.id,
    key: itemKey(item),
    title: item.title,
    url: item.url,
    summary: item.summary,
    sourceName: item.sourceName,
    publishedAt: item.publishedAt || item.date,
    kind: item.kind,
    category: item.category,
    infoTypes: item.infoTypes,
    sectors: item.sectors,
    crops: item.crops,
    water: item.water,
    zone: item.zone,
    bdnsCode: item.bdnsCode,
    tramiteUrl: item.tramiteUrl,
    extra: item.extra,
    aid: {
      what: aid.what, who: aid.who, amount: aid.amount, implies: aid.implies,
      opensAt: aid.opensAt, closesAt: aid.closesAt, deadlineNote: aid.deadlineNote,
      status: aid.status, sourceOpen: aid.sourceOpen, organism: aid.organism, funds: aid.funds, maxAmount: aid.maxAmount,
    },
    savedAt: new Date().toISOString(),
  };
}

function favoriteMarks(id, item, fav) {
  return [...new Set([id, item?.id, item ? itemKey(item) : "", fav?.id, fav?.key].filter(Boolean).map(String))];
}

function matchingFavoriteKeys(id, item) {
  const want = new Set(favoriteMarks(id, item));
  return Object.keys(favorites).filter((key) => {
    const fav = favorites[key];
    return want.has(String(key)) || want.has(fav?.id) || want.has(fav?.key);
  });
}

/** Quita la favorita y deja la fecha de la baja, para que el otro aparato no la restaure. */
function forgetFavorite(id, item, now = new Date().toISOString()) {
  const keys = matchingFavoriteKeys(id, item);
  const marks = new Set(favoriteMarks(id, item));
  for (const key of keys) {
    for (const mark of favoriteMarks(key, item, favorites[key])) marks.add(mark);
    delete favorites[key];
  }
  for (const mark of marks) favoriteRemoved[mark] = now;
  writeJson(FAV_KEY, favorites);
  writeJson(FAV_REMOVED_KEY, favoriteRemoved);
  return keys.length > 0;
}

function restoreFavorite(snap) {
  if (!snap) return;
  const now = new Date().toISOString();
  const id = snap.id || snap.key;
  if (!id) return;
  favorites[id] = { ...snap, id, savedAt: now };
  for (const mark of favoriteMarks(id, snap, snap)) delete favoriteRemoved[mark];
  writeJson(FAV_KEY, favorites);
  writeJson(FAV_REMOVED_KEY, favoriteRemoved);
}

function toggleFavorite(id) {
  const item = findItem(id);
  const now = new Date().toISOString();
  if (matchingFavoriteKeys(id, item).length) forgetFavorite(id, item, now);
  else if (item) {
    favorites[item.id] = snapshot(item);
    for (const mark of favoriteMarks(item.id, item, favorites[item.id])) delete favoriteRemoved[mark];
    writeJson(FAV_KEY, favorites);
    writeJson(FAV_REMOVED_KEY, favoriteRemoved);
  }
  paintFavBtn();
}

function findItem(id) {
  const catalog = [
    ...(nuevaPacData?.news || []),
    ...((alertsData?.groups || []).flatMap((group) => group.items || [])),
  ];
  return (state.items || []).find((item) => item.id === id)
    || (state.digests || []).flatMap((entry) => entry.items || []).find((item) => item.id === id)
    || catalog.find((item) => item.id === id)
    || favorites[id]
    || Object.values(favorites).find((fav) => fav && (fav.id === id || fav.key === id))
    || null;
}

function field(label, value) {
  if (!value || !String(value).trim()) return "";
  return `<p><span>${escapeHtml(label)}</span> ${escapeHtml(String(value).trim())}</p>`;
}

const CHECK_OFFICIAL = "Ver en la convocatoria oficial";

function plazoText(aid) {
  if (!aid) return "La convocatoria no indica el plazo";
  if (aid.deadlineAmbiguous && !aid.closesAt && !aid.opensAt) return CHECK_OFFICIAL;
  if (aid.deadlineNote) return aid.deadlineNote;
  const parts = [];
  if (aid.opensAt) parts.push(`Abre el ${fmtDay(aid.opensAt)}`);
  if (aid.closesAt) parts.push(`Cierra el ${fmtDay(aid.closesAt)}`);
  return parts.length ? parts.join(". ") : "La convocatoria no indica el plazo";
}

function isAidNotice(item) {
  return item?.notice === "beneficiarios" || item?.notice === "resolucion";
}

function noticeLabel(item) {
  if (item?.notice === "beneficiarios") return "Lista de beneficiarios";
  if (item?.notice === "resolucion") return "Resolución";
  return "";
}

const STATUS_LABEL = {
  abierta: "Abierta ahora",
  proxima: "Próxima apertura",
  cierra_pronto: "Cierra pronto",
  sin_plazo: "Sin plazo indicado",
  cerrada: "Cerrada",
};

function deadlinePill(aid) {
  const info = deadlineInfo(aid, madridTodayKey());
  // v5.6: «Plazo no indicado» no se enseña (solo plazos reales o lo que dice la fuente).
  if (info.kind === "none") return "";
  const soon = info.kind === "open" && info.days != null && info.days < 15 ? " soon" : "";
  return `<span class="badge deadline dl-${escapeHtml(info.kind)}${soon}">${escapeHtml(info.label)}</span>`;
}

function daysBadge(aid) {
  const left = daysUntil(aid?.closesAt, madridTodayKey());
  if (left == null) return "";
  if (left < 0) return `<p class="days"><strong>—</strong><small>Cerrado</small></p>`;
  if (left === 0) return `<p class="days"><strong>0</strong><small>Último día</small></p>`;
  return `<p class="days"><strong>${left}</strong><small>${left === 1 ? "día" : "días"}</small></p>`;
}

function isAidLike(item) {
  return item.kind === "linea" || item.kind === "ayuda" || (item.infoTypes || []).includes("ayudas") || (item.infoTypes || []).includes("pac");
}

// v5.7: la regla «solo lo abierto» vale SOLO para ayudas (PAC y no PAC). Normativa, alertas y lo demás
// se enseña siempre, por fecha de publicación, tenga el estado que tenga.
function isAidItem(item) {
  return isAidLike(item) || item?.category === "ayudas_subvenciones";
}
function shownByStatus(item, today = madridTodayKey()) {
  return !isAidItem(item) || isLiveAid(item.aid, today);
}

// v5.7: estado de una ayuda para los chips de la pestaña Ayudas.
const AID_STATUS_CHIPS = [
  { id: "abierta", label: "Abiertas" },
  { id: "cierra_pronto", label: "Cierran pronto" },
  { id: "proxima", label: "Próximas" },
  // Sin «Cerradas»: lo cerrado no se enseña en ningún sitio. Un «cerrada» guardado antes vuelve al chip de abiertas.
];
const AID_STATUS_KEY = "alerta_ayudas_estado_v1";
function aidStatusOf(item, today = madridTodayKey()) {
  if (isAidNotice(item)) return "aviso";
  const aid = item?.aid;
  const kind = deadlineInfo(aid, today).kind;
  if (aid?.status === "cerrada" || kind === "closed") return "cerrada";
  if (aid?.status === "proxima" || kind === "upcoming") return "proxima";
  if (aid?.status === "cierra_pronto" || closesWithin(aid, today, 15)) return "cierra_pronto";
  return "abierta";
}
// El chip de abiertas incluye las que cierran pronto (siguen abiertas) y las abiertas sin plazo conocido.
function matchesAidStatus(item, chip, today = madridTodayKey()) {
  const status = aidStatusOf(item, today);
  return chip === "abierta" ? status === "abierta" || status === "cierra_pronto" : status === chip;
}
let aidStatusChip = null;
function currentAidStatus() {
  if (aidStatusChip) return aidStatusChip;
  try {
    const saved = localStorage.getItem(AID_STATUS_KEY);
    if (AID_STATUS_CHIPS.some((chip) => chip.id === saved)) return (aidStatusChip = saved);
  } catch {}
  return (aidStatusChip = "abierta");
}
function saveAidStatus(next) {
  aidStatusChip = AID_STATUS_CHIPS.some((chip) => chip.id === next) ? next : "abierta";
  try { localStorage.setItem(AID_STATUS_KEY, aidStatusChip); } catch { /* queda en esta visita */ }
  touchView();
}
function isPacAid(item) {
  return item.category === "pac_pagos" || (item.infoTypes || []).includes("pac") || item.sourceId === "pac_lineas" || isPacLine(item);
}

// v5.6: «★ Favorita» y «Compartir» arriba a la derecha de la ficha. Compartir usa el menú del sistema
// (navigator.share, iPhone/iPad) y, si no lo hay, WhatsApp.
function topActions(item, options = {}) {
  const today = madridTodayKey();
  const appUrl = location.origin && /^https?:/.test(location.origin) ? `${location.origin}/` : "";
  const fav = isFavorite(item);
  // En Favoritas no hay papelera: quitar y borrar siguen en la fila de abajo.
  const trash = options.trash === false
    ? ""
    : `<button type="button" class="act mini trash" data-trash="${escapeHtml(item.id)}" aria-label="Borrar">${TRASH_ICON}<span class="trash-text">Borrar</span></button>`;
  return `
    <div class="top-actions">
      <button type="button" class="act mini fav ${fav ? "on" : ""}" data-fav="${escapeHtml(item.id)}" aria-pressed="${fav ? "true" : "false"}">${fav ? "★ En favoritas" : "★ Favorita"}</button>
      <button type="button" class="act mini share" data-share="${escapeHtml(item.id)}" data-wa="${escapeHtml(whatsappUrl(item, today, appUrl))}" aria-label="Compartir">${SHARE_ICON}<span class="share-text">Compartir</span></button>
      ${trash}
    </div>`;
}

/** «Añadir al calendario» pequeño, solo si la ficha trae una fecha real y el plazo no ha cerrado. */
function calendarLink(item) {
  const info = deadlineInfo(item.aid, madridTodayKey());
  const ics = info.kind !== "closed" ? icsHref(item) : "";
  return ics ? `<p class="cal-mini"><a class="calendar" href="${escapeHtml(ics)}" download>${icon("plazo")}Añadir al calendario</a></p>` : "";
}

// v5.8: iconos de los chips de apartados (los de Ayudas, Normativa y Precios son los que tenía la barra de abajo).
const tabIcon = (body) => `<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const PRICES_ICON = tabIcon(`<path d="M4 19h16"/><path d="M5 15l4-4 3 3 6-7"/><path d="M15 7h3v3"/>`);
// v5.8: nombre corto bajo el icono en el móvil (el nombre completo va en aria-label y title).
const TAB_SHORT = { calendario: "Calendario", favoritas: "Favoritas", "nueva-pac": "Nueva PAC", varios: "Varios" };
const TAB_ICONS = {
  ayudas: tabIcon(`<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5c.6-1 1.4-1.5 2.5-1.5 1.6 0 2.5.9 2.5 2s-.8 1.8-2.5 2-2.6.8-2.6 2 1 2 2.6 2c1.1 0 2-.5 2.5-1.4"/>`),
  calendario: tabIcon(`<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2"/>`),
  normativa: tabIcon(`<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.5 12h6M9.5 15.5h6"/>`),
  campo: PRICES_ICON,
  favoritas: tabIcon(`<path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>`),
  alertas: tabIcon(`<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>`),
  varios: tabIcon(`<rect x="3.5" y="4" width="7.5" height="16" rx="1.5"/><rect x="13" y="4" width="7.5" height="16" rx="1.5"/>`),
  "nueva-pac": tabIcon(`<path d="M5 19V9l7-5 7 5v10"/><path d="M10 19v-5h4v5"/><path d="M9 11h.01M15 11h.01M12 14.5v-2"/>`),
  archivadas: tabIcon(`<rect x="3.5" y="4" width="17" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>`),
};
const SHARE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>`;
const TRASH_ICON = `<svg class="trash-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7.5 7l.8 13h7.4l.8-13"/><path d="M10 11v6M14 11v6"/></svg>`;

const WHATSAPP_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5 5.6 16A8 8 0 1 1 8.4 18.6z"/><path d="M9.2 8.6c.3 2.6 2.3 4.9 5.2 5.6l1-1.2-1.7-.9-.8.8c-1-.4-1.9-1.3-2.3-2.3l.8-.8-.9-1.7z"/></svg>`;

function typeRow(item) {
  const bits = [];
  if ((item.infoTypes || []).includes("pac") || item.category === "pac_pagos") bits.push(["pac", "PAC"]);
  if ((item.infoTypes || []).includes("normativa") || item.category === "normativa_convocatorias") bits.push(["norma", "Normativa"]);
  if ((item.themes || []).includes("alerta") || (item.infoTypes || []).includes("alertas")) bits.push(["alerta", "Alerta"]);
  // v5.6: sin chips «Ayuda» ni de sector en la ficha; solo el tema (PAC, Normativa, Alerta).
  if (!bits.length) return "";
  return `<div class="types">${bits.map(([id, label]) => `<span class="type">${GLYPH[id] || ""}${escapeHtml(label)}</span>`).join("")}</div>`;
}

function readBadge(read) {
  return read ? `<span class="badge read-badge">✓ Marcada</span>` : `<span class="badge new">Nueva</span>`;
}

/** Piezas que se pueden marcar o borrar (lista del día, resúmenes y Nueva PAC), sin repetir. */
function readPool() {
  const seen = new Set();
  const out = [];
  const pool = [
    ...(state.items || []),
    ...(state.digests || []).flatMap((entry) => entry.items || []),
    ...(nuevaPacData?.news || []),
  ];
  for (const item of pool) {
    const key = readKeyOf(item);
    if (!key || seen.has(key) || !hasSourceUrl(item)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function deletableReadCount() {
  return currentSectionItems().filter((item) => hasSourceUrl(item) && isReadItem(item) && !isDeletedItem(item)).length;
}

/** Fichas que pinta la sección abierta. El número de «Borrar marcadas» es el de estas que están marcadas. */
function currentSectionItems() {
  if (active === "ayudas") return ayudasView().items;
  if (active === "nueva-pac") return visibleNuevaPacNews();
  if (active === "resumen") return digestData()?.visible || [];
  if (active === "varios" && variosPane === "normativa") {
    return byPublication(baseItems().filter((item) => inTab(item, "normativa")));
  }
  if (active === "varios" && variosPane === "alertas") return alertOnly(sortedItems(baseItems()));
  if (active === "inicio") {
    return sortedItems(baseItems()).filter((item) => {
      if (isAidNotice(item) || item.aid?.status !== "sin_plazo") return false;
      if (item.kind === "linea") return /2026|2027/.test(`${item.title} ${item.summary}`);
      return (item.infoTypes || []).includes("ayudas");
    }).slice(0, 8);
  }
  return baseItems().filter((item) => inTab(item, active));
}

const CLEAR_ICON = `<svg class="clear-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7.5 7l.8 13h7.4l.8-13"/></svg>`;

/** Botón grande de la cabecera de la lista. Solo borra al pulsarlo; si no hay marcadas, queda atenuado. */
function readTools() {
  const n = deletableReadCount();
  return `<div class="read-tools"><button type="button" class="clear-read" data-clear-read="1"${n ? "" : " disabled"}>${CLEAR_ICON}<span>Borrar marcadas (${n})</span></button></div>`;
}

function paintReadTools() {
  const html = readTools();
  document.querySelectorAll(".read-tools").forEach((el) => { el.outerHTML = html; });
  paintReadSettings();
}

function catalogItems() {
  const lists = [
    ...(state?.items || []),
    ...((state?.digests || []).flatMap((entry) => entry.items || [])),
    ...(state?.archive || []),
    ...(nuevaPacData?.news || []),
    ...(nuevaPacData?.docs || []),
    ...((alertsData?.groups || []).flatMap((group) => group.items || [])),
    ...(normativaData?.items || []),
    ...(pacData?.hitos || []),
    ...(archiveHints || []),
  ];
  return lists.filter((item) => item && (item.title || item.titulo));
}

function itemTitle(item) {
  return String(item?.title || item?.titulo || "").trim();
}

function itemSource(item) {
  return String(item?.sourceName || item?.source || item?.fuente || item?.departamento || "").trim();
}

function deletedGroups() {
  const groups = [];
  for (const item of catalogItems()) {
    const marks = deletionKeys(item).filter((key) => readStore.deleted?.[key]);
    if (!marks.length) continue;
    groups.push({ marks, title: itemTitle(item), source: itemSource(item) });
  }
  return groups;
}

function rememberDeletedFacts() {
  const groups = deletedGroups();
  let changed = false;
  for (const group of groups) {
    let oldest = "";
    for (const key of group.marks) {
      const when = readStore.deleted?.[key];
      if (when && (!oldest || String(when) < oldest)) oldest = when;
    }
    for (const key of group.marks) {
      if (!readStore.deletedInfo?.[key]?.title && oldest && readStore.deleted[key] !== oldest) {
        readStore.deleted[key] = oldest;
        changed = true;
      }
    }
    const primary = group.marks.find((key) => key.startsWith("id:")) || group.marks[0];
    if (group.title && !readStore.deletedInfo?.[primary]?.title) {
      readStore.deletedInfo = readStore.deletedInfo || {};
      readStore.deletedInfo[primary] = { title: group.title, source: group.source, at: oldest || readStore.deleted[primary] };
      changed = true;
    }
  }
  if (changed) {
    writeJson(READ_KEY, readStore, { silent: true });
    scheduleSync();
  }
  return groups;
}

let listedDeleted = [];
function recentDeleted() {
  const groups = rememberDeletedFacts();
  listedDeleted = buildDeletedRows({
    deleted: readStore.deleted,
    aliases: readStore.aliases,
    info: readStore.deletedInfo,
    groups,
  }).map((row) => {
    const at = Date.parse(row.at);
    const when = row.approximate
      ? "antes del 28 nov"
      : (Number.isFinite(at) ? new Date(at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
    return { ...row, when };
  });
  return listedDeleted;
}

function paintReadSettings() {
  ensureArchiveHints();
  if (typeof ensureNuevaPac === "function") ensureNuevaPac();
  if (typeof loadNormativa === "function") loadNormativa();
  if (typeof ensurePac === "function") ensurePac();
  if (typeof ensureAlerts === "function") ensureAlerts();
  const restore = document.getElementById("restoreDeleted");
  const review = document.getElementById("reviewDeleted");
  const list = document.getElementById("deletedList");
  const rows = recentDeleted();
  if (restore) {
    restore.textContent = `Recuperar todas (${rows.length})`;
    restore.disabled = !rows.length;
  }
  if (review) review.textContent = `Revisar borradas (${rows.length})`;
  if (!list) return;
  list.innerHTML = rows.length
    ? rows.map((row, index) => `<li>
        <span class="deleted-copy"><strong>${escapeHtml(row.title)}</strong><small>${escapeHtml(row.source)}${row.source ? " · " : ""}${escapeHtml(row.when)}</small></span>
        <button type="button" data-restore-index="${index}">Recuperar</button>
      </li>`).join("")
    : `<li class="empty">No hay noticias borradas en los últimos 15 días.</li>`;
}

function paintCardRead(id, read) {
  document.querySelectorAll(`.card[data-id="${CSS.escape(String(id))}"]`).forEach((card) => {
    card.classList.toggle("read", read);
    card.classList.toggle("fresh", !read);
    const badge = card.querySelector(".badge.new, .badge.read-badge");
    if (badge) badge.outerHTML = readBadge(read);
  });
}

let toastTimer = null;
function showToast(text, onUndo) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  toast.innerHTML = `<span>${escapeHtml(text)}</span>${onUndo ? `<button type="button" class="toast-undo">Deshacer</button>` : ""}`;
  toast.hidden = false;
  toast.querySelector(".toast-undo")?.addEventListener("click", () => {
    onUndo();
    toast.hidden = true;
  }, { once: true });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 8000);
}

// v5.9: tras tocar un botón grande (Alertas o Ayudas), que la fila de arriba no quede tapada por el cartel
// amarillo «En revisión», que va fijo arriba: se mide su alto y se baja lo que haga falta.
function bannerBottom() {
  const banner = document.getElementById("reviewBanner");
  if (!banner || banner.hidden) return 0;
  const box = banner.getBoundingClientRect();
  return box.top <= 1 && box.bottom > 0 ? box.bottom : 0;
}
function revealBelowBanner(selector) {
  const el = document.querySelector(selector);
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  const limit = bannerBottom() + 8;
  if (top < limit) window.scrollBy(0, top - limit);
}

function clearRead() {
  const shown = currentSectionItems().filter((item) => hasSourceUrl(item) && isReadItem(item) && !isDeletedItem(item));
  const snaps = shown.flatMap((item) => matchingFavoriteKeys(item.id, item).map((key) => favorites[key]).filter(Boolean));
  const keys = deleteReadItems(shown);
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  if (!keys.length) return;
  const n = shown.length;
  showToast(`${n === 1 ? "Borrada 1 marcada" : `Borradas ${n} marcadas`}`, () => {
    undeleteKeys(keys);
    for (const snap of snaps) restoreFavorite(snap);
    const back = window.scrollY;
    render();
    window.scrollTo(0, back);
  });
}

/** Compartir una ficha: menú del sistema si existe (iPhone/iPad, también en la PWA); si no, WhatsApp. */
function shareItem(button) {
  const item = findItem(button.dataset.share);
  const title = String(item?.title || "Alerta Agraria");
  const url = String(item?.url || "");
  const openWhatsapp = () => window.open(button.dataset.wa, "_blank", "noopener");
  // navigator.share tiene que llamarse en el mismo toque. Si la función es async, iOS (y la PWA) pierde el gesto y no abre el menú.
  if (item && typeof navigator.share === "function") {
    let pending;
    try {
      pending = navigator.share({ title: title, text: title, url: /^https?:/i.test(url) ? url : undefined });
    } catch (error) {
      if (error?.name !== "AbortError") openWhatsapp();
      return;
    }
    Promise.resolve(pending).catch((error) => {
      if (error?.name === "AbortError") return;
      openWhatsapp();
    });
    return;
  }
  openWhatsapp();
}

function aidCard(item, options = {}) {
  // Sin enlace a la fuente oficial no se enseña la ficha.
  if (!hasSourceUrl(item)) return "";
  const aid = item.aid || {};
  const read = isReadItem(item);
  const yours = forYou(item, prefs);
  const status = STATUS_LABEL[aid.status] || "";
  const showAid = isAidLike(item);
  const details = itemDetails(item);
  const info = deadlineInfo(aid, madridTodayKey());
  const waterLine = item.water === "secano"
    ? "«secano»"
    : item.water === "regadio"
      ? "«regadío»"
      : item.water === "ambos"
        ? "«secano» y «regadío»"
        : "";
  const notice = noticeLabel(item);
  const sourceOpenNote = !notice && aid.status === "abierta" && aid.sourceOpen === false
    ? `<p class="note">La BDNS no la marca como abierta. Las fechas salen de la ficha.</p>`
    : "";
  const tramite = item.tramiteUrl && item.tramiteUrl !== item.url
    ? `<a class="official secondary" href="${escapeHtml(item.tramiteUrl)}" target="_blank" rel="noopener">Tramitar en la sede</a>`
    : "";
  const archive = options.archive || !isAdmin()
    ? ""
    : `<label class="marker"><input type="checkbox" class="mark-archive" data-id="${escapeHtml(item.id)}" /><span>Archivar</span></label>`;
  const ghost = options.snapshot ? `<p class="note">Guardada el ${escapeHtml(fmtDay(item.savedAt))}. Ya no sale en la lista de hoy: estos datos son de cuando la guardaste.</p>` : "";
  // v5.6: la fuente es un botón que abre la publicación oficial. La fecha solo sale si la fuente la da.
  const sourceLink = `<a class="official src-btn" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.sourceName || "Fuente oficial")} ↗</a>`;
  const published = item.publishedAt ? `<p class="origin pub">Publicado: ${escapeHtml(fmtDay(item.publishedAt))}</p>` : "";
  const fromText = (key) => (details.from?.[key] === "texto" ? " (leído del texto oficial)" : details.from?.[key] === "ficha" ? " (ficha oficial)" : "");
  const maxAmount = details.maxAmount || (details.maxAmountAmbiguous ? CHECK_OFFICIAL : "");
  const amountText = aid.amount || (aid.amountAmbiguous ? CHECK_OFFICIAL : "La convocatoria no indica el importe");
  const appealLine = notice && aid.appeal ? `<p><span>Recurso:</span> ${escapeHtml(aid.appeal)}</p>` : "";
  const moneyBlock = notice
    ? (appealLine || aid.amount
      ? `<section class="block money"><h4>Plazo e importe</h4>${appealLine}${aid.amount ? `<p><span>Importe:</span> ${escapeHtml(aid.amount)}</p>` : ""}</section>`
      : "")
    : `<section class="block money">
        <h4>Plazo e importe</h4>
        <p><span>Plazo:</span> ${escapeHtml(plazoText(aid))}</p>
        ${info.kind === "relative" ? `<p class="note">La fecha exacta depende de la publicación: mira la fuente oficial.</p>` : ""}
        <p><span>Importe:</span> ${escapeHtml(amountText)}</p>
        ${sourceOpenNote}
        ${calendarLink(item)}
      </section>`;
  const fourBlocks = `
    <div class="blocks">
      <section class="block what">
        <h4>Qué ha salido</h4>
        <p>${escapeHtml(aid.what || item.summary || item.title || "")}</p>
        <div class="facts">
          ${field("Organismo:", details.organism ? details.organism + fromText("organism") : "")}
          ${field("Fondo:", (details.funds || []).length ? details.funds.join(", ") + fromText("funds") : "")}
          ${field("Código BDNS:", details.bdnsCode ? details.bdnsCode + fromText("bdnsCode") : "")}
          ${field("Importe máximo:", maxAmount)}
          ${field("Finalidad o tipo (según la fuente):", aid.implies)}
          ${field("Menciona:", waterLine)}
        </div>
      </section>
      ${moneyBlock}
      <section class="block source">
        <h4>Fuente oficial</h4>
        <p>${sourceLink}</p>
        ${published}
      </section>
    </div>`;
  return `
    <article class="card status-${escapeHtml(aid.status || "sin_plazo")} ${read ? "read" : "fresh"} ${yours ? "yours" : "quiet"} ${options.compact ? "compact" : ""}" data-id="${escapeHtml(item.id)}">
      <div class="card-top">
        <div class="pills">
          ${notice ? `<span class="badge notice">${escapeHtml(notice)}</span>` : ""}
          ${notice ? "" : (showAid || aid.closesAt ? deadlinePill(aid) : "")}
          ${!notice && status && aid.status === "abierta" && showAid ? `<span class="badge status-${escapeHtml(aid.status)}">${escapeHtml(status)}</span>` : ""}
          ${readBadge(read)}
          ${typeRow(item)}
        </div>
        <div class="top-right">${daysBadge(aid)}${topActions(item, { trash: !options.inFavorites })}</div>
      </div>
      <h3>${escapeHtml(item.title || "Sin título")}</h3>
      ${ghost}
      ${showAid ? fourBlocks : `<p class="summary">${escapeHtml(item.summary || "")}</p><div class="origin src-line"><span>Fuente oficial:</span> ${sourceLink}${published}</div>`}
      <div class="card-actions">
        ${archive}
        ${tramite}
        <button type="button" class="text-btn mark-unread" data-unread="${escapeHtml(item.id)}">Desmarcar</button>
      </div>
      ${options.inFavorites ? favoriteActions(item) : ""}
    </article>`;
}

function sortedItems(list) {
  const today = madridTodayKey();
  return [...(list || [])].sort((a, b) => compareItems(a, b, prefs, today));
}

function inTab(item, tab) {
  // v5.7: Ayudas reúne también lo de PAC (líneas y avisos): la pestaña PAC ya no existe.
  if (tab === "ayudas") return item.category === "ayudas_subvenciones" || (item.infoTypes || []).includes("ayudas") || item.kind === "ayuda" || isPacAid(item);
  if (tab === "pac") return isPacAid(item);
  // v5.7: exclusivo: una ayuda o convocatoria nunca está en Normativa.
  if (tab === "normativa") return item.category === "normativa_convocatorias" && !isAidItem(item);
  return true;
}

/** Piezas del resumen de un día, SOLO de los tipos elegidos. Sin resumen guardado devuelve null. */
function digestData() {
  const today = madridDay(new Date());
  const digests = [...(state.digests || [])];
  const saved = digests.find((entry) => entry.date === today);
  if (!saved) {
    return { digests, current: { date: today, items: [], pending: true }, aids: [], aidIds: new Set(), sorted: [], groups: [], visible: [] };
  }
  const shown = (item) => hasSourceUrl(item) && inPlace(item) && !isClearedItem(item) && !isFavorite(item) && !isPescaItem(item) && inSector(item) && shownByStatus(item);
  const aids = (saved.items || []).filter(hasSourceUrl);
  const aidIds = new Set(aids.map((item) => item.id));
  const others = unseen(state.items || [], "alerta_ocultas")
    .filter((item) => !aidIds.has(item.id) && hasSourceUrl(item) && madridDay(item.publishedAt) === today);
  const sorted = [...aids, ...others].filter(shown).sort((a, b) => compareItems(a, b, prefs, today));
  const groups = digestSelection(sorted, prefs).filter((group) => group.items.length);
  return { digests, current: saved, aids, aidIds, sorted, groups, visible: groups.flatMap((group) => group.items) };
}

/** Número para el botón «Resumen» de la cabecera: lo que trae el último resumen en los tipos elegidos. */
function digestBadgeCount() {
  const data = digestData();
  return data && !data.current?.pending ? data.visible.length : 0;
}

function paintDigestBtn() {
  if (!digestBtn) return;
  const badge = digestBtn.querySelector(".head-badge");
  const count = digestBadgeCount();
  digestBtn.classList.toggle("on", active === "resumen");
  if (badge) {
    badge.hidden = !count;
    badge.textContent = `(${count > 99 ? "99+" : count})`;
    // v5.8: el mismo número en el botón «Resumen» de la barra de abajo (móvil).
    const dockBadge = document.querySelector(".dock .dock-badge");
    if (dockBadge) { dockBadge.hidden = badge.hidden; dockBadge.textContent = badge.textContent; }
  }
  digestBtn.setAttribute("aria-label", count ? `Resumen del día: ${count} ${count === 1 ? "novedad" : "novedades"}` : "Resumen del día");
}


function favCount() {
  return Object.values(favorites).filter((fav) => fav && fav.title && /^https?:/i.test(String(fav.url || ""))).length;
}
function paintFavBtn() {
  const n = favCount();
  for (const root of [favBtn, ...document.querySelectorAll('[data-dock-proxy="favBtn"]')]) {
    if (!root) continue;
    root.classList?.toggle?.("on", active === "favoritas");
    const badge = root.querySelector(".head-badge, .dock-badge");
    if (badge) {
      badge.hidden = !n;
      badge.textContent = n ? `(${n})` : "";
    }
    root.setAttribute("aria-label", n ? `Favoritas (${n})` : "Favoritas");
  }
}
function digestCard(compact) {
  const data = digestData();
  const current = data?.current;
  const head = `<div class="digest-head"><span class="mark">${GLYPH.plazo}</span><div><p class="eyebrow">Novedades oficiales</p><h2>Resumen del día</h2></div></div>`;
  if (!current || current.pending) {
    return `<aside class="digest">${head}<p class="empty">Resumen no disponible todavía</p></aside>`;
  }
  // Ayudas nuevas del resumen (las guarda el servidor) + el resto de piezas oficiales publicadas ese día.
  // El resumen enseña SOLO los tipos de información elegidos en «Mis preferencias», en su orden, y solo el día de hoy.
  const { aids, groups, visible } = data;
  const chosen = prefsSummary(prefs).info;
  const wantsAids = prefs.info.includes("ayudas");
  const wantsDeadlines = wantsAids || prefs.info.includes("pac");
  const emptyText = visible.length ? "" : (!(current.items || []).length ? "Ese día no hubo novedades." : "No hay novedades que mostrar.");
  const emptyNote = emptyText ? `<p class="empty">${escapeHtml(emptyText)}</p>` : "";
  const notice = wantsAids && current.notice && aids.length ? `<p class="hint">${escapeHtml(current.notice)}</p>` : "";
  const label = (id) => INFO_TYPES.find((type) => type.id === id)?.label || id;
  let body;
  if (compact) {
    body = visible.slice(0, 4).map((item) => aidCard(item)).join("")
      + (visible.length > 4 ? `<p class="more">Hay ${visible.length} en este resumen. El resto está en la pestaña Resumen.</p>` : "");
  } else {
    body = groups
      .map((group) => `<h4 class="digest-group">${escapeHtml(label(group.id))} <span>(${group.items.length})</span></h4>${group.items.map((item) => aidCard(item)).join("")}`)
      .join("");
  }
  return `
    <aside class="digest">
      <div class="digest-head">
        <span class="mark">${GLYPH.plazo}</span>
        <div>
          <p class="eyebrow">Novedades oficiales</p>
          <h2>Resumen del día</h2>
        </div>
      </div>
      <p class="hint digest-showing">Mostrando: ${escapeHtml(chosen.join(", "))} · <button type="button" class="hint-link" data-open-prefs="1">Cambiar en Mis preferencias</button></p>
      ${compact ? "" : readTools()}
      ${notice}
      ${wantsDeadlines ? closingSoonSection(current.date) : ""}
      <h3 class="digest-sub">Novedades de este resumen</h3>
      ${emptyNote}
      ${body}
    </aside>`;
}

/** Bloque de inicio con lo que el agricultor ha puesto primero, en su orden. Solo títulos de las fuentes. */
// v5.9: «Alertas» solo enseña lo que no sale ya en otra sección (Ayudas PAC, Otras ayudas, Normativa…).
function inOtherSection(item) {
  const types = itemInfoTypes(item);
  if (types.includes("ayudas") || types.includes("pac") || types.includes("normativa")) return true;
  return ["ayudas", "normativa"].some((tab) => inTab(item, tab)) || isPacAid(item);
}
function alertOnly(items) {
  return items.filter((item) => itemInfoTypes(item).includes("alertas") && !inOtherSection(item));
}

// v5.9: avisos oficiales de riesgo (AEMET, ITACyL plagas, RASVE, incendios de la Junta), de /api/alertas.
let alertsData = null;
let alertsLoading = null;
function ensureAlerts() {
  if (alertsData || alertsLoading) return;
  alertsLoading = fetch("/api/alertas", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { alertsData = data || { ok: false, groups: [] }; })
    .catch(() => { alertsData = { ok: false, groups: [] }; })
    .finally(() => { alertsLoading = null; if (!QUIET.has(PATH)) render(); });
}
const normUrl = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
/** Avisos oficiales del sector elegido que no están ya en otra sección (mismo enlace o mismo título). */
// v5.9 · Alertas SOLO de tu zona (la de «Mis preferencias»). Reglas:
// - Tiempo (AEMET): el aviso nombra una zona de AEMET; se sabe su provincia. Salamanca / «Salamanca y CyL»: solo
//   zonas de Salamanca. «Castilla y León» o «España»: todas las de CyL (el canal leído es el de CyL).
// - Plagas (ITACyL) e Incendios (Junta CyL): valen para toda Castilla y León, así que SÍ salen a quien tenga
//   Salamanca (Salamanca está en CyL). Si un aviso de plagas nombra otra provincia de CyL y no Salamanca, no sale
//   a quien tiene solo Salamanca.
// - Sanidad animal (RASVE): por provincia / comunidad del foco. Salamanca: solo focos en SALAMANCA. «Salamanca y
//   CyL» y «Castilla y León»: focos en CASTILLA Y LEÓN. «España»: todos.
// - v5.9 (cascada): el lugar es prefs.place; por defecto España › Castilla y León › Salamanca. Solo «España» = todo.
const CYL_PROVINCES = ["avila", "burgos", "leon", "palencia", "salamanca", "segovia", "soria", "valladolid", "zamora"];
const AEMET_ZONE_PROVINCE = { sanabria: "zamora", bierzo: "leon", trevino: "burgos" };
// Nombre en el aviso (sin tildes, minúsculas) → el mismo texto que plainText(etiqueta de la provincia).
const PROVINCE_KEYS = [
  ["avila", "avila"], ["burgos", "burgos"], ["leon", "leon"], ["palencia", "palencia"], ["salamanca", "salamanca"],
  ["segovia", "segovia"], ["soria", "soria"], ["valladolid", "valladolid"], ["zamora", "zamora"],
  ["sevilla", "sevilla"], ["malaga", "malaga"], ["granada", "granada"], ["cordoba", "cordoba"], ["cadiz", "cadiz"],
  ["huelva", "huelva"], ["jaen", "jaen"], ["almeria", "almeria"], ["ciudad real", "ciudad real"],
  ["a coruna", "coruna, a"], ["coruna", "coruna, a"], ["lugo", "lugo"], ["ourense", "ourense"], ["orense", "ourense"],
  ["pontevedra", "pontevedra"], ["barcelona", "barcelona"], ["girona", "girona"], ["gerona", "girona"],
  ["lleida", "lleida"], ["lerida", "lleida"], ["tarragona", "tarragona"], ["zaragoza", "zaragoza"],
  ["huesca", "huesca"], ["teruel", "teruel"], ["badajoz", "badajoz"], ["caceres", "caceres"],
  ["alicante", "alicante/alacant"], ["alacant", "alicante/alacant"], ["valencia", "valencia/valencia"],
  ["las palmas", "palmas, las"], ["vizcaya", "bizkaia"], ["bizkaia", "bizkaia"],
];
function plainText(text) {
  return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function alertZone() {
  return normalizePlace(prefs?.place);
}
function provincesIn(text) {
  const plain = plainText(text).replace(/castilla y leon/g, " ");
  const found = [];
  const push = (name) => { if (name && !found.includes(name)) found.push(name); };
  for (const [key, label] of PROVINCE_KEYS) {
    if (new RegExp(`\\b${key}\\b`).test(plain)) push(label);
  }
  for (const [name, p] of Object.entries(AEMET_ZONE_PROVINCE)) if (plain.includes(name)) push(p);
  return found;
}
/**
 * v5.9: qué fuentes de avisos quedan ocultas por cómo publican (por provincia o solo Castilla y León) con la zona elegida,
 * y qué tiene que hacer el usuario. Vacío si no se oculta nada.
 */
function alertLimits(place = alertZone()) {
  const where = normalizePlace(place);
  const cyl = where.ccaa.includes("es-cl");
  const cylProvince = where.province.some((id) => provinceOf(id)?.ccaa === "es-cl");
  const anyProvince = where.province.length > 0;
  const hidden = {};
  const onlySpain = !where.ccaa.length;
  const needProvince = onlySpain ? "Marca tu comunidad y tu provincia" : "Marca tu provincia";
  const onlyCyl = "Por ahora solo para Castilla y León";
  if (!anyProvince) hidden.aemet = needProvince;
  if (!cyl) { hidden.plagas = onlySpain ? needProvince : onlyCyl; hidden.incendios = onlySpain ? needProvince : onlyCyl; }
  if (!anyProvince) hidden.rasve = needProvince;
  const partial = cyl && !cylProvince ? ["plagas"] : [];
  const ids = Object.keys(hidden);
  if (!ids.length && !partial.length) return { hidden, partial, message: "", level: "" };
  const names = (list) => list.map((id) => ALERT_TYPE_BUTTONS.find((entry) => entry.id === id)?.label).filter(Boolean);
  const join = (list) => list.length > 1 ? `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}` : list[0] || "";
  let message;
  if (onlySpain) {
    message = `Solo tienes marcado «España». Los avisos de ${join(names(ids))} se publican por comunidad autónoma o por provincia, así que no podemos enseñarte ninguno. Marca tu comunidad autónoma y tu provincia en Mis preferencias para verlos.`;
  } else {
    const byProvince = ids.filter((id) => hidden[id] === needProvince);
    const byRegion = ids.filter((id) => hidden[id] === onlyCyl);
    message = [
      byProvince.length ? `Los avisos de ${join(names(byProvince))} se publican por provincia. Marca tu provincia en Mis preferencias para verlos.` : "",
      partial.length ? `De ${join(names(partial))} solo ves los avisos de toda la comunidad; los de cada provincia salen al marcar la tuya.` : "",
      byRegion.length ? `Los avisos de ${join(names(byRegion))} que podemos leer son solo de Castilla y León; para tu comunidad no hay una fuente oficial legible.` : "",
    ].filter(Boolean).join(" ");
  }
  return { hidden, partial, message, level: onlySpain ? "ccaa" : "province" };
}
function alertGuide(limits = alertLimits()) {
  if (!limits.message) return "";
  return `<section class="alert-guide" role="note"><p><strong>Para ver todos tus avisos</strong> ${escapeHtml(limits.message)}</p>
    <button type="button" class="primary" data-open-prefs="zona" data-zone-level="${escapeHtml(limits.level)}">Elegir mi zona en Mis preferencias</button></section>`;
}

function alertInZone(alert, groupId, place = alertZone()) {
  // v5.9 de abajo arriba: un aviso sale si es de una zona elegida o de una zona que está por encima de una elegida.
  // Ninguna fuente de avisos da comarca: el aviso de una provincia sale a quien eligió esa provincia (o una comarca suya).
  const where = normalizePlace(place);
  const text = `${alert.title || ""} ${alert.summary || ""}`;
  const cyl = where.ccaa.includes("es-cl");
  const chosenProvinces = where.province.map((id) => plainText(provinceOf(id)?.label || ""));
  if (groupId === "aemet") return provincesIn(alert.title).some((p) => chosenProvinces.includes(p));
  if (groupId === "plagas") { const provs = provincesIn(text); return cyl && (!provs.length || provs.some((p) => chosenProvinces.includes(p))); }
  if (groupId === "incendios") return cyl;
  if (groupId === "rasve") {
    const plain = plainText(alert.title);
    return chosenProvinces.some((label) => new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(plain));
  }
  return true;
}
function officialAlerts(groupId = null) {
  ensureAlerts();
  const elsewhere = (state.items || []).filter(inOtherSection);
  const urls = new Set(elsewhere.map((item) => normUrl(item.url)));
  const titles = new Set(elsewhere.map((item) => String(item.title || "").toLowerCase().slice(0, 80)));
  return (alertsData?.groups || [])
    .filter((group) => !groupId || group.id === groupId)
    .flatMap((group) => (group.items || []).filter((alert) => alertInZone(alert, group.id)))
    .filter((alert) => /^https?:/i.test(String(alert.url || "")) && inSector(alert))
    .filter((alert) => !urls.has(normUrl(alert.url)))
    .filter((alert) => !titles.has(String(alert.title || "").toLowerCase().slice(0, 80)))
    .map((alert) => ({ ...alert, publishedAt: alert.date }))
    .filter((alert) => !isFavorite(alert) && !isClearedItem(alert));
}
/** Lista única de Alertas: avisos oficiales + piezas con tema «alerta» que no salen en ninguna otra sección. */
function alertList(items = sortedItems(baseItems())) {
  return [...officialAlerts(), ...alertOnly(items)];
}

// v5.9: 4 botones grandes (como Abiertas / Cierran pronto / Próximas de Ayudas), uno por tipo de aviso.
// Por defecto no hay ninguno marcado y se ven TODAS (así el número de cabecera coincide con la pestaña y con
// Inicio). Tocar un botón enseña solo ese tipo; tocarlo otra vez vuelve a todas.
const ALERT_TYPE_BUTTONS = [
  { id: "aemet", label: "Tiempo", source: "AEMET" },
  { id: "plagas", label: "Plagas", source: "ITACyL" },
  { id: "rasve", label: "Sanidad animal", source: "RASVE" },
  { id: "incendios", label: "Incendios", source: "Junta CyL" },
];
let alertType = "";
function alertTypeButtons() {
  const limits = alertLimits();
  return `<div class="glance status-boxes alert-types" role="group" aria-label="Tipo de alerta">${ALERT_TYPE_BUTTONS.map((entry) => {
    const on = entry.id === alertType;
    return `<button type="button" class="stat status-box alert-type-${entry.id}${on ? " on" : ""}" data-alert-type="${entry.id}" aria-pressed="${on ? "true" : "false"}">${limits.hidden[entry.id]
      ? `<strong class="alert-hint-mark" aria-hidden="true">!</strong><span>${escapeHtml(entry.label)}</span><small class="alert-hint">${escapeHtml(limits.hidden[entry.id])}</small>`
      : `<strong>${officialAlerts(entry.id).length}</strong><span>${escapeHtml(entry.label)}</span><small>${escapeHtml(entry.source)}</small>`}</button>`;
  }).join("")}</div>`;
}

// v6.3 · Nueva PAC (reforma post-2027). Datos de /api/nueva-pac; solo fuentes oficiales.
let nuevaPacData = null;
let nuevaPacLoading = null;
function ensureNuevaPac() {
  if (nuevaPacData || nuevaPacLoading) return;
  nuevaPacLoading = fetch("/api/nueva-pac", { cache: "no-store" })
    .then((res) => res.json())
    .then((data) => { nuevaPacData = data; nuevaPacLoading = null; if (active === "nueva-pac") render(); else renderTabs(); })
    .catch(() => { nuevaPacData = { ok: false, news: [], stages: [], documents: [] }; nuevaPacLoading = null; if (active === "nueva-pac") render(); });
}

function visibleNuevaPacNews() {
  return (nuevaPacData?.news || []).filter((item) => item && !isFavorite(item) && !isClearedItem(item) && !isPescaItem(item));
}

function renderNuevaPac() {
  ensureNuevaPac();
  if (!nuevaPacData) return `<p class="empty">Cargando la información oficial de la nueva PAC…</p>`;
  const stages = nuevaPacData.stages || [];
  const news = visibleNuevaPacNews();
  const current = stages.find((s) => s.status === "actual");
  const stageHtml = stages.map((stage) => {
    const cls = stage.status === "actual" ? "on" : stage.status === "hecho" ? "done" : "";
    const mark = stage.status === "actual" ? "Actual" : stage.status === "hecho" ? "Hecho" : "Pendiente";
    return `<li class="np-stage ${cls}"><div class="np-stage-top"><strong>${escapeHtml(stage.name)}</strong><span class="np-mark">${mark}</span></div><p>${escapeHtml(stage.blurb)}</p><p class="links"><a href="${escapeHtml(stage.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(stage.sourceLabel)}${stage.date ? ` · ${escapeHtml(stage.date)}` : ""} ↗</a></p></li>`;
  }).join("");
  const newsHtml = news.length
    ? `<ul class="np-news">${news.map((item) => {
        const type = item.type || "Otro";
        const read = isReadItem(item);
        const sourceLink = item.sourceUrl
          ? `<a class="np-source" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(item.sourceName || "Fuente oficial")} ↗</a>`
          : `<span class="np-source">${escapeHtml(item.sourceName || "Fuente oficial")}</span>`;
        const sum = item.summary ? `<p class="np-summary">${escapeHtml(item.summary)}</p>` : "";
        const related = (item.related || []).filter((rel) => rel?.url && rel.url !== item.url);
        const relatedHtml = related.length
          ? `<p class="np-related">Documento oficial: ${related.map((rel) => `<a href="${escapeHtml(rel.url)}" target="_blank" rel="noopener">${escapeHtml(rel.title)}</a>${rel.sourceLabel ? ` <small>(${escapeHtml(rel.sourceLabel)})</small>` : ""}`).join("<br>")}</p>`
          : "";
        return `<li class="np-news-item${read ? " read" : ""}" data-id="${escapeHtml(item.id)}">
          <div class="np-news-top">${readBadge(read)}<span class="np-type t-${escapeHtml(type.toLowerCase())}">${escapeHtml(type)}</span>${item.date ? `<time datetime="${escapeHtml(item.date)}">${escapeHtml(fmtDay(item.date))}</time>` : ""}</div>
          <button type="button" class="act mini fav" data-fav="${escapeHtml(item.id)}" aria-pressed="false">★ Favorita</button>
          <button type="button" class="act mini trash" data-trash="${escapeHtml(item.id)}" aria-label="Borrar">${TRASH_ICON}<span class="trash-text">Borrar</span></button>
          <a class="np-title" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a>
          ${sum}
          ${relatedHtml}
          <p class="np-meta">Fuente: ${sourceLink}</p>
          <button type="button" class="text-btn mark-unread" data-unread="${escapeHtml(item.id)}">Desmarcar</button>
        </li>`;
      }).join("")}</ul>`
    : `<p class="empty">Ahora mismo no hay noticias de la reforma en las fuentes que responden.</p>`;
  return `
    <section class="view-head"><p class="eyebrow">Reforma de la PAC después de 2027</p><h2>Nueva PAC</h2></section>
    <section class="np-block card">
      <h3>En qué punto está</h3>
      <p class="np-current">${current ? `Ahora mismo, según las fuentes oficiales: <strong>${escapeHtml(current.name)}</strong>.` : "Las fuentes oficiales no marcan una etapa actual con claridad."}</p>
      <ol class="np-stages">${stageHtml}</ol>
    </section>
    ${readTools()}
    <section class="np-block">
      <h3>Últimas noticias <span class="count">(${news.length})</span></h3>
      ${newsHtml}
    </section>
    <p class="orientativo">Solo fuentes oficiales. Las convocatorias y pagos de la PAC en vigor siguen en Ayudas y en Calendario PAC.</p>`;
}

function renderAlertas() {
  ensureAlerts();
  if (!alertsData) return filterRow() + `<p class="empty">Cargando los avisos oficiales…</p>`;
  const limits = alertLimits();
  const groups = (alertsData.groups || []).filter((group) => !alertType || group.id === alertType).map((group) => {
    const list = officialAlerts(group.id);
    const body = limits.hidden[group.id]
      ? `<p class="alert-hint-text">${escapeHtml(limits.hidden[group.id])} para ver estos avisos. <button type="button" class="hint-link" data-open-prefs="zona" data-zone-level="${escapeHtml(limits.level)}">Ir a Mis preferencias › Zona</button></p>`
      : !group.ok
      ? `<p class="empty">Ahora mismo no podemos leer esta fuente. Para no darte un dato equivocado, no enseñamos ninguno.</p>`
      : list.length
        ? `<ul class="alert-list">${list.map((alert) => `<li><button type="button" class="act mini fav" data-fav="${escapeHtml(alert.id)}" aria-pressed="false">★ Favorita</button><a href="${escapeHtml(alert.url)}" target="_blank" rel="noopener">${escapeHtml(alert.title)}</a><small>${escapeHtml(alert.summary || "")}${alert.date ? ` · ${escapeHtml(fmtDay(alert.date))}` : ""}</small></li>`).join("")}</ul>`
        : `<p class="empty">Ningún aviso ahora para tu zona y sectores.</p>`;
    return `<section class="alert-group" data-alert-group="${escapeHtml(group.id)}">
      <h2>${escapeHtml(group.name)}${limits.hidden[group.id] ? "" : ` <span class="count">(${list.length})</span>`}</h2>
      ${group.stale ? `<p class="note">No hemos podido actualizar ahora; es la última copia buena.</p>` : ""}
      ${body}
      <p class="links">Fuente oficial: <a href="${escapeHtml(group.url)}" target="_blank" rel="noopener">${escapeHtml(group.organism)} ↗</a></p>
    </section>`;
  }).join("");
  const other = alertOnly(sortedItems(baseItems()));
  const zone = alertZone();
  const zoneLabel = placeText(zone);
  return filterRow() +
    `<section class="view-head"><p class="eyebrow">Avisos oficiales de tu zona</p><h2 title="${escapeHtml(zoneLabel)}">Alertas (${alertList().length})</h2></section>` +
    alertGuide(limits) +
    alertTypeButtons() +
    (alertType ? `<p class="note">Solo ${escapeHtml(ALERT_TYPE_BUTTONS.find((entry) => entry.id === alertType)?.label || "")}. <button type="button" class="link-btn" data-alert-type="">Ver todas (${alertList().length})</button></p>` : "") +
    groups +
    (other.length && !alertType ? `<section class="alert-group"><h2>Otras alertas <span class="count">(${other.length})</span></h2><div class="list">${other.map((item) => aidCard(item)).join("")}</div></section>` : "");
}

function priorityStrip(items) {
  const TAB_OF = { ayudas: "ayudas", pac: "ayudas", normativa: "normativa", alertas: "alertas" };
  const AID_GROUP_OF = { ayudas: "otras", pac: "pac" };
  const rows = prefs.info
    .map((id, index) => {
      // v5.8: «Ayudas y subvenciones» = Ayudas › Otras ayudas; «PAC» = Ayudas › Ayudas PAC (mismo cálculo, sin repetir piezas).
      const list = id === "ayudas" ? aidPool("otras") : id === "pac" ? aidPool("pac") : id === "alertas" ? alertList(items) : items.filter((item) => itemInfoTypes(item).includes(id));
      const typeLabel = INFO_TYPES.find((type) => type.id === id)?.label || id;
      const top = list.slice(0, 3)
        .map((item) => `<li><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title || "Sin título")}</a><small>${escapeHtml(item.sourceName || "Fuente oficial")}${item.publishedAt ? ` · ${escapeHtml(fmtDay(item.publishedAt))}` : ""}</small></li>`)
        .join("");
      const total = id === "normativa" ? normativaCount(items) : list.length;
      const more = TAB_OF[id] ? `<button type="button" class="link-btn" data-goto="${TAB_OF[id]}"${AID_GROUP_OF[id] ? ` data-aid-group-goto="${AID_GROUP_OF[id]}"` : ""}>Ver (${total})</button>` : "";
      return `<div class="prio-row"><h3><span class="prio">${index + 1}</span>${escapeHtml(typeLabel)} <span class="count">(${total})</span></h3>${top ? `<ul>${top}</ul>` : `<p class="empty">Nada con los criterios de ahora.</p>`}${more}</div>`;
    })
    .join("");
  return `<section class="priorities" aria-label="Mis preferencias"><p class="eyebrow">Mis preferencias</p>${rows}</section>`;
}

function planStrip() {
  const text = state.plans?.upcoming || PRO_PLAN_COPY;
  // Aviso discreto: letra pequeña y gris, sin caja ni negrita.
  return `<p class="plan-soon">Plan Gratis. ${escapeHtml(text)} <a href="/planes">Ver los planes</a></p>`;
}

/**
 * v5.5 · Sector elegido (chips Agricultura / Ganadería / Pesca / Todos). Filtra de verdad: listas, cuadros, pestañas
 * y Resumen cuentan solo lo de ese sector. Se usa la clasificación que ya trae cada pieza (`sectors`, puesta por la
 * fuente oficial o por el texto); no se deduce nada nuevo. Lo que no tiene sector conocido solo sale en «Todos».
 */
function inSector(item, sectors = currentSectors()) {
  const list = (Array.isArray(sectors) ? sectors : [sectors]).filter((id) => CHIP_SECTORS.some((entry) => entry.id === id));
  if (!list.length) return true;
  return list.some((id) => (item?.sectors || []).includes(id));
}

function inPlace(item) {
  return placeAllows(item?.zone || "nacional", normalizePlace(prefs?.place));
}

function baseItems(options = {}) {
  const today = madridTodayKey();
  return unseen(state.items || [], "alerta_ocultas").filter((item) => {
    if (!hasSourceUrl(item)) return false;
    if (!inPlace(item)) return false;
    // v6.5: lo borrado sale de todas las pestañas. v6.6: una favorita solo se ve en Favoritas.
    if (isClearedItem(item) || isFavorite(item)) return false;
    if (isPescaItem(item)) return false;
    if (!inSector(item)) return false;
    if (!options.allStatus && !shownByStatus(item, today)) return false;
    if (onlyNewEl?.checked && isReadItem(item)) return false;
    if (onlyToday && madridDay(item.publishedAt) !== madridDay(new Date())) return false;
    const q = qEl?.value.trim().toLowerCase() || "";
    if (!q) return true;
    return `${item.title} ${item.summary} ${item.sourceName} ${item.aid?.who || ""} ${item.aid?.what || ""}`.toLowerCase().includes(q);
  });
}

function filterRow() {
  const sectors = CHIP_SECTORS.map((sector) => {
    const locked = !PESCA_ENABLED && sector.id === "pesca";
    const on = !locked && currentSectors().includes(sector.id);
    const soon = locked ? `<span class="soon-tag">Próximamente</span>` : "";
    return `<button type="button" class="chip ${on ? "on" : ""}${locked ? " soon" : ""}" data-sector-chip="${escapeHtml(sector.id)}" aria-pressed="${on ? "true" : "false"}"${locked ? ' disabled aria-disabled="true"' : ""}>${on ? "✓ " : ""}${GLYPH[sector.id] || ""}${escapeHtml(sector.label)}${soon}</button>`;
  }).join("");
  return `
    <div class="filter-row" role="group" aria-label="Sectores (puedes elegir varios; ninguno = todos)">
      ${sectors}
    </div>`;
}

let pacData = null;
let pricesData = null;
let toolsData = null;
let pacLoading = null;
let pricesLoading = null;
let toolsLoading = null;

function ensurePac() {
  if (pacData || pacLoading) return;
  pacLoading = fetch("/api/pac-calendario", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { pacData = data || { error: true }; })
    .catch(() => { pacData = { error: true }; })
    .finally(() => { pacLoading = null; if (!QUIET.has(PATH)) render(); });
}

function ensurePrices() {
  if (pricesData || pricesLoading) return;
  pricesLoading = fetch("/api/precios", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { pricesData = data || { ok: false }; })
    .catch(() => { pricesData = { ok: false }; })
    .finally(() => { pricesLoading = null; if (!QUIET.has(PATH)) render(); });
}

// v5.7: segunda fuente de precios, la Lonja de Salamanca. Se lee solo si se elige en el desplegable.
const PRICE_SOURCE_KEY = "alerta_precios_fuente";
// v5.9: cada fuente dice a qué zona se aplica. Se muestra la más concreta para tu zona y se sube de nivel si no hay:
// comarca › provincia › comunidad autónoma › España. Solo hay dos fuentes oficiales legibles: ninguna de comarca ni
// de comunidad autónoma (no se inventa ninguna).
const PRICE_SOURCES = [
  { id: "mapa", label: "Ministerio (MAPA)", level: "nacional", name: "precios medios nacionales del Ministerio (MAPA)" },
  { id: "lonja", label: "Lonja de Salamanca", level: "provincia", ccaa: "es-cl", province: "37", name: "Lonja de Salamanca" },
  { id: "lonja-leon", label: "Lonja de León", level: "provincia", ccaa: "es-cl", province: "24", name: "Lonja de León" },
];
const PRICE_LEVEL_RANK = { comarca: 3, provincia: 2, ccaa: 1, nacional: 0 };
const PRICE_LEVEL_TEXT = { comarca: "comarca", provincia: "provincia", ccaa: "comunidad autónoma", nacional: "España" };
function priceSourcesFor(place = prefs?.place) {
  const where = normalizePlace(place);
  return PRICE_SOURCES.filter((source) => source.level === "nacional"
    || (source.level === "ccaa" && where.ccaa.includes(source.ccaa))
    || (source.level === "provincia" && where.province.includes(source.province))
    || (source.level === "comarca" && where.comarca.includes(source.comarca)));
}
function priceSourceLabel(source) {
  return `${source.label} · ${source.level === "nacional" ? "España" : PRICE_LEVEL_TEXT[source.level]}`;
}
let priceSourceChoice = (() => {
  try { return localStorage.getItem(PRICE_SOURCE_KEY) || ""; } catch { return ""; }
})();
/** Fuente que se enseña: la elegida si vale para tu zona; si no, la más concreta que haya. */
function effectivePriceSource(place = prefs?.place) {
  const list = priceSourcesFor(place);
  if (list.some((source) => source.id === priceSourceChoice)) return priceSourceChoice;
  return [...list].sort((a, b) => PRICE_LEVEL_RANK[b.level] - PRICE_LEVEL_RANK[a.level])[0].id;
}
/** Frase con el nivel y la fuente de los precios, y qué zonas elegidas no tienen fuente propia. */
function priceLevelNote(place = prefs?.place) {
  const where = normalizePlace(place);
  const source = PRICE_SOURCES.find((entry) => entry.id === effectivePriceSource(place));
  const head = source.level === "nacional"
    ? "Precios medios nacionales del Ministerio (MAPA), para toda España"
    : `Precios de la ${source.name} (${PRICE_LEVEL_TEXT[source.level]})`;
  const has = (level, id) => PRICE_SOURCES.some((entry) => entry.level === level && entry[level === "provincia" ? "province" : level] === id);
  // Cada zona «hoja» elegida (comarca; provincia sin comarcas; comunidad sin provincias) busca su fuente de abajo arriba.
  const leaves = [
    ...where.comarca.map((id) => ({ name: `la comarca ${titleCase(comarcaOf(id)?.label || "")}`, chain: [["comarca", id], ["provincia", id.slice(0, 2)], ["ccaa", provinceOf(id.slice(0, 2))?.ccaa]] })),
    ...where.province.filter((id) => !where.comarca.some((c) => c.startsWith(id))).map((id) => ({ name: provinceOf(id)?.label, chain: [["provincia", id], ["ccaa", provinceOf(id)?.ccaa]] })),
    ...where.ccaa.filter((id) => !where.province.some((p) => provinceOf(p)?.ccaa === id)).map((id) => ({ name: ccaaOf(id)?.label, chain: [["ccaa", id]] })),
  ];
  const missing = [];
  const upward = [];
  for (const leaf of leaves) {
    const found = leaf.chain.findIndex(([level, id]) => has(level, id));
    if (found < 0) missing.push(leaf.name);
    else if (found > 0) upward.push(`${leaf.name}: se usan los de ${PRICE_SOURCES.find((e) => e.level === leaf.chain[found][0] && e[leaf.chain[found][0] === "provincia" ? "province" : leaf.chain[found][0]] === leaf.chain[found][1])?.name}`);
  }
  const others = priceSourcesFor(place).length > 1 ? " Hay más de una fuente para tu zona: elige en «Fuente»." : "";
  const fallback = (upward.length ? ` No hay precios propios de ${upward.join("; ")}.` : "")
    + (missing.length ? ` No hay precios oficiales propios que podamos leer de ${missing.join(", ")}; ahí valen los nacionales del MAPA.` : "");
  // v5.9: si falta algo, se dice qué hacer y se lleva a Mis preferencias › Zona.
  const action = fallback || !where.province.length
    ? ` <button type="button" class="hint-link" data-open-prefs="zona">Cambiar mi zona</button>` : "";
  const hint = !where.province.length ? " Para ver precios de una lonja provincial, marca tu provincia en Mis preferencias." : "";
  return `<p class="price-level"><strong>${escapeHtml(head)}.</strong>${escapeHtml(others + fallback + hint)}${action}</p>`;
}
let priceSource = effectivePriceSource();
let lonjaData = null;
let lonjaLoading = null;
let leonData = null;
let leonLoading = null;
function ensureLeon() {
  if (leonData || leonLoading) return;
  leonLoading = fetch("/api/precios/lonja-leon", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { leonData = data || { ok: false }; })
    .catch(() => { leonData = { ok: false }; })
    .finally(() => { leonLoading = null; if (!QUIET.has(PATH)) render(); });
}

function ensureLonja() {
  if (lonjaData || lonjaLoading) return;
  lonjaLoading = fetch("/api/precios/lonja", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { lonjaData = data || { ok: false }; })
    .catch(() => { lonjaData = { ok: false }; })
    .finally(() => { lonjaLoading = null; if (!QUIET.has(PATH)) render(); });
}

function ensureTools(after) {
  if (toolsData) return Promise.resolve(toolsData);
  if (!toolsLoading) {
    toolsLoading = fetch("/api/herramientas", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { toolsData = data || { grupos: [] }; return toolsData; })
      .catch(() => { toolsData = { grupos: [], error: true }; return toolsData; })
      .finally(() => { toolsLoading = null; if (after) after(); });
  }
  return toolsLoading;
}

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function shortDay(key) {
  const match = String(key || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${Number(match[3])} ${MONTHS_SHORT[Number(match[2]) - 1]}` : "";
}

function euro(value) {
  return value == null ? "" : new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/**
 * Semana tal como la escribe la cabecera de la hoja del MAPA. Se copia literal, sin corregir:
 * en la hoja de 2026 la semana 41 figura como «05/10-1/10» (así viene en el Excel oficial).
 */
function weekText(data) {
  if (!data?.week) return "";
  return `${data.weekHeader || `Semana ${data.week}`}${data.weekLabel ? ` · ${data.weekLabel}` : ""}`;
}

function sourceAnchor(url, text) {
  return /^https?:\/\//i.test(String(url || "")) ? `<a class="src" href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : "";
}

function fieldStrip() {
  ensurePac();
  ensurePrices();
  const next = pacData?.next;
  let pac = "";
  if (next && next.source?.url) {
    const days = next.state === "en_curso" ? next.daysToEnd : next.daysToStart;
    const big = days != null
      ? `<span class="count-big">${escapeHtml(String(days))}<small>${next.state === "en_curso" ? "días para que termine" : "días para empezar"}</small></span>`
      : "";
    pac = `<div class="strip-card pac-next">
        <span class="eyebrow">Calendario PAC</span>
        <strong>${escapeHtml(next.title)}</strong>
        ${big}
        <span>${escapeHtml(next.countdown)}</span>
        <span class="small">Fuente: ${sourceAnchor(next.source.url, next.source.nombre)}${pacData.updated ? ` · Revisado el ${escapeHtml(fmtDay(pacData.updated))}` : ""}</span>
        <button type="button" class="link-btn" data-goto="calendario">Ver el calendario con las citas</button>
      </div>`;
  } else if (!next) {
    pac = `<div class="strip-card pac-next"><span class="eyebrow">Calendario PAC</span><strong>${pacData?.error ? "Calendario no disponible" : "Cargando calendario…"}</strong></div>`;
  }
  const wanted = ["trigo_blando", "cebada_pienso", "maiz", "girasol"];
  const fileUrl = pricesData?.fileUrl || "";
  const prices = pricesData?.ok && /^https?:/i.test(fileUrl)
    ? `<div class="strip-card prices">
        <span class="eyebrow">Hoy en el campo · ${escapeHtml(weekText(pricesData))}</span>
        <ul>${(pricesData.items || []).filter((item) => wanted.includes(item.id)).map((item) => `<li><span>${escapeHtml(item.sheetLabel || item.name)}</span><strong>${item.value != null ? `${euro(item.value)} ${escapeHtml(item.unit)}` : "-"}</strong>${trend(item)}</li>`).join("")}</ul>
        <span class="small">Fuente: ${sourceAnchor(fileUrl, "MAPA · Precios medios nacionales (Excel)")}</span>
        <button type="button" class="link-btn" data-goto="campo">Ver todos los precios</button>
      </div>`
    : `<div class="strip-card prices"><span class="eyebrow">Hoy en el campo</span><strong>${pricesData ? "Precios no disponibles ahora" : "Cargando precios…"}</strong>${pricesData ? `<span class="small">${sourceAnchor(pricesData.pageUrl, "Ver la tabla oficial del MAPA")}</span>` : ""}</div>`;
  return `<section class="field-strip" aria-label="Hoy en el campo">${pac}${prices}</section>`;
}

function trend(item) {
  if (item.change == null) return `<em class="trend flat">—</em>`;
  if (item.change > 0) return `<em class="trend up" title="Sube respecto a la semana ${item.previousWeek}">▲ ${euro(item.change)}</em>`;
  if (item.change < 0) return `<em class="trend down" title="Baja respecto a la semana ${item.previousWeek}">▼ ${euro(Math.abs(item.change))}</em>`;
  return `<em class="trend flat">= 0,00</em>`;
}

// Cuadros de colores de Inicio (Abiertas, Cierran pronto, Líneas PAC). Son la ÚNICA vez que salen
// estos nombres en Inicio: al tocar uno se despliega debajo su lista (máx. 10) y «Ver todas» lleva a la lista completa.
const GLANCE = [
  { id: "abierta", label: "Abiertas", goto: "ayudas", status: "abierta" },
  { id: "cierra_pronto", label: "Cierran pronto", goto: "ayudas", status: "cierra_pronto" },
  { id: "pac", label: "Líneas PAC", goto: "ayudas", status: "pac" },
];
const GLANCE_LIMIT = 10;
const CHEVRON = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
let openStat = null;
// Filtro de estado de la lista de Ayudas cuando se llega desde «Ver todas» de un cuadro.
let listStatus = null;

function isPacLine(item) {
  return item.kind === "linea" && (item.sourceId === "pac_lineas" || item.category === "pac_pagos" || (item.themes || []).includes("pac"));
}

function glanceCards(lists) {
  const cards = GLANCE.map((card) => {
    const on = openStat === card.id;
    return `<button type="button" class="stat ${card.id}${on ? " open" : ""}" data-stat="${card.id}" aria-expanded="${on ? "true" : "false"}" aria-controls="statPanel"><strong>(${lists[card.id].length})</strong><span>${card.label}</span>${CHEVRON}</button>`;
  }).join("");
  const card = GLANCE.find((entry) => entry.id === openStat);
  let panel = "";
  if (card) {
    const list = lists[card.id];
    // Siempre con el número: es el mismo que el del cuadro y el de la lista que se abre.
    const more = list.length ? `<button type="button" class="link-btn" data-goto="${card.goto}" data-status="${card.status}">Ver todas (${list.length})</button>` : "";
    panel = list.length
      ? `${readTools()}<div class="list">${list.slice(0, GLANCE_LIMIT).map((item) => aidCard(item)).join("")}</div>${more}`
      : `<p class="empty">No hay ninguna ahora</p>`;
  }
  return `<section class="glance-wrap" aria-label="De un vistazo">
      <div class="glance">${cards}</div>
      <div id="statPanel" class="stat-panel" role="region" aria-label="${card ? escapeHtml(card.label) : "Detalle"}"${card ? "" : " hidden"}>${panel}</div>
    </section>`;
}


/** v6.3: Favoritas en Inicio (arriba, tras el bloque del campo). En cabecera/barra queda entre Resumen y Herramientas. */
function keptFavorite(fav) {
  return fav && fav.title && /^https?:/i.test(String(fav.url || "")) && !isPescaItem(fav);
}

function homeFavorites() {
  const entries = Object.values(favorites)
    .filter(keptFavorite)
    .sort((a, b) => String(a.aid?.closesAt || "9999").localeCompare(String(b.aid?.closesAt || "9999")));
  const n = entries.length;
  const list = entries.slice(0, 4).map((fav) => {
    const item = { ...fav, id: fav.id };
    return `<li><a href="${escapeHtml(fav.url)}" target="_blank" rel="noopener">${escapeHtml(fav.title)}</a><small>${escapeHtml(fav.sourceName || "Fuente oficial")}</small></li>`;
  }).join("");
  return `<section class="home-favs" aria-label="Favoritas">
    <div class="home-favs-head"><h2>Favoritas <span>(${n})</span></h2>
    <button type="button" class="link-btn" data-goto="favoritas">Ver todas (${n})</button></div>
    ${n ? `<ul class="home-favs-list">${list}</ul>` : `<p class="empty">Todavía no tienes favoritas. Marca una ficha con «★ Favorita».</p>`}
  </section>`;
}


function renderBoard() {
  const items = sortedItems(baseItems());
  // v5.9: los cuadros Abiertas / Cierran pronto / Líneas PAC salen solo dentro de Ayudas, no en Inicio.
  const loose = items
    .filter((item) => {
      if (isAidNotice(item) || item.aid?.status !== "sin_plazo") return false;
      if (item.kind === "linea") return /2026|2027/.test(`${item.title} ${item.summary}`);
      return (item.infoTypes || []).includes("ayudas");
    })
    .slice(0, 8);
  return `
    <div class="board">
      ${filterRow()}
      ${priorityStrip(items)}
      ${fieldStrip()}
      ${homeFavorites()}
      ${planStrip()}
      ${loose.length ? `<section class="loose"><h2>Sin plazo concreto</h2>${loose.map((item) => aidCard(item)).join("")}</section>` : ""}
    </div>`;
}

// Mismo criterio que los cuadros de Inicio, para que «Ver todas» enseñe exactamente lo que cuenta el cuadro.
const GLANCE_MATCH = {
  // Una ayuda que cierra pronto también está abierta (lib/preferences.js statusOf: ya abrió y no ha cerrado), así que
  // cuenta en el cuadro de abiertas. Lo que no tiene estado conocido (sin_plazo) no se cuenta como abierto.
  // v5.8: mismo estado que la pantalla Ayudas (aidStatusOf / matchesAidStatus).
  abierta: (item) => inTab(item, "ayudas") && !isPacAid(item) && matchesAidStatus(item, "abierta"),
  cierra_pronto: (item) => inTab(item, "ayudas") && !isPacAid(item) && matchesAidStatus(item, "cierra_pronto"),
  pac: (item) => inTab(item, "ayudas") && isPacAid(item) && matchesAidStatus(item, "abierta"),
};

// v5.7: grupo de la pestaña Ayudas («Ayudas PAC» | «Otras ayudas»), recordado en el dispositivo. Ya no hay pestaña PAC.
const AID_GROUPS = [
  { id: "pac", label: "Ayudas PAC" },
  { id: "otras", label: "Otras ayudas" },
];
const AID_GROUP_KEY = "alerta_ayudas_grupo_v1";
let aidGroup = null;
function currentAidGroup() {
  if (aidGroup) return aidGroup;
  try {
    const saved = localStorage.getItem(AID_GROUP_KEY);
    if (AID_GROUPS.some((group) => group.id === saved)) return (aidGroup = saved);
  } catch {}
  return (aidGroup = "pac");
}
function saveAidGroup(next) {
  aidGroup = AID_GROUPS.some((group) => group.id === next) ? next : "pac";
  try { localStorage.setItem(AID_GROUP_KEY, aidGroup); } catch { /* queda en esta visita */ }
  touchView();
}

/**
 * Lo que enseña la pestaña Ayudas, de UN solo sitio para que cuadros, lista y número de la pestaña coincidan:
 * ayudas (y avisos PAC) del sector elegido, sin lo cerrado, del grupo elegido.
 */
// v5.8: el MISMO conjunto para la pantalla Ayudas y los cuadros de Inicio (sectores elegidos, sin cerradas).
function aidPool(group, today = madridTodayKey()) {
  return sortedItems(baseItems({ allStatus: true }))
    .filter((item) => inTab(item, "ayudas"))
    .filter((item) => aidStatusOf(item, today) !== "cerrada")
    .filter((item) => (group === "pac" ? isPacAid(item) : !isPacAid(item)));
}

function ayudasView(today = madridTodayKey()) {
  const group = currentAidGroup();
  const chip = currentAidStatus();
  const pool = aidPool(group, today);
  const calls = pool.filter((item) => !isAidNotice(item));
  const notices = pool.filter((item) => isAidNotice(item));
  const counts = Object.fromEntries(AID_STATUS_CHIPS.map((entry) => [entry.id, calls.filter((item) => matchesAidStatus(item, entry.id, today)).length]));
  return { group, chip, pool, counts, items: [...calls.filter((item) => matchesAidStatus(item, chip, today)), ...notices] };
}

function renderAyudas() {
  const view = ayudasView();
  const groups = AID_GROUPS.map((group) => {
    const on = group.id === view.group;
    return `<button type="button" class="seg-btn ${on ? "on" : ""}" data-aid-group="${group.id}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(group.label)}</button>`;
  }).join("");
  const boxes = AID_STATUS_CHIPS.map((entry) => {
    const on = entry.id === view.chip;
    return `<button type="button" class="stat status-box ${entry.id}${on ? " on" : ""}" data-aid-status="${entry.id}" aria-pressed="${on ? "true" : "false"}"><strong>(${view.counts[entry.id]})</strong><span>${escapeHtml(entry.label)}</span></button>`;
  }).join("");
  const label = AID_STATUS_CHIPS.find((entry) => entry.id === view.chip)?.label || "";
  const body = view.items.length
    ? `<div class="list">${view.items.map((item) => aidCard(item)).join("")}</div>`
    : `<p class="empty">Nada en «${escapeHtml(label)}» ahora mismo.</p>`;
  return `<div class="seg" role="group" aria-label="Tipo de ayuda">${groups}</div>` +
    `<div class="glance status-boxes" role="group" aria-label="Estado">${boxes}</div>` +
    filterRow() + readTools() + body;
}

function byPublication(list) {
  return [...list].sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")));
}

// v5.7: Normativa = consulta de normas EN VIGOR (BOE, legislación consolidada) + lo último publicado en BOE y BOCyL.
// Sin estados abierta/cerrada. En vigor lo dice el BOE (`vigencia_agotada`); lo reciente no tiene ese dato y no se inventa.
let normativaData = null;
let normativaLoading = null;
function loadNormativa() {
  if (normativaData || normativaLoading) return;
  normativaLoading = fetch("/api/normativa/vigente", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : { ok: false }))
    .then((data) => { normativaData = data || { ok: false }; })
    .catch(() => { normativaData = { ok: false }; })
    .finally(() => { normativaLoading = null; if (!QUIET.has(PATH)) render(); });
}
function normaCard(norma) {
  const url = /^https:\/\/www\.boe\.es\//.test(String(norma.url || "")) ? norma.url : "https://www.boe.es/buscar/legislacion.php";
  return `<article class="card norma-card"><h3><a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(norma.title)}</a></h3>
    <p class="meta">${escapeHtml(norma.rango)} · ${escapeHtml(norma.departamento)} · BOE ${escapeHtml(fmtDayKey(norma.publishedAt || ""))}</p>
    <p class="hint">En vigor según el BOE (legislación consolidada).</p></article>`;
}
// v6.2 · Normas en vigor: por sector (el que pone el servidor según título y materias del BOE; común = varios),
// por zona (las de una comunidad, por su departamento oficial, solo si está elegida) y agrupadas por tipo de norma.
function normaCcaa(norma) {
  const dep = plainText(norma?.departamento || "");
  if (!/^(comunidad|comunitat|ciudad de|junta|gobierno de|xunta|generalitat)/.test(dep)) return null;
  return CCAA.find((c) => dep.includes(plainText(c.label)))?.id || "otra";
}
function normaInZone(norma, place = prefs?.place) {
  const ccaa = normaCcaa(norma);
  return !ccaa || normalizePlace(place).ccaa.includes(ccaa);
}
const NORMA_TYPES = [
  ["reglamento-ue", "Reglamentos UE", /^Reglamento (de Ejecución |Delegado )?\((UE|CE|CEE)\)/i],
  ["directiva-ue", "Directivas UE", /^Directiva\b/i],
  ["ley", "Leyes", /^Ley (Orgánica |Foral )?\d/i],
  ["rdl", "Reales Decretos-leyes", /^Real Decreto-ley\b/i],
  ["rd", "Reales Decretos", /^Real Decreto( Legislativo)? \d/i],
  ["orden", "Órdenes", /^Orden\b/i],
  ["decreto", "Decretos", /^Decreto( Legislativo| Foral)? \d/i],
  ["resolucion", "Resoluciones", /^Resolución\b/i],
];
function normaType(norma) {
  const title = String(norma?.title || "").trim();
  return NORMA_TYPES.find(([, , re]) => re.test(title))?.[0] || "otras";
}
function normaGroups(list) {
  const byDate = (a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""));
  return [...NORMA_TYPES.map(([id, label]) => [id, label]), ["otras", "Otras"]]
    .map(([id, label]) => ({ id, label, items: list.filter((n) => normaType(n) === id).sort(byDate) }))
    .filter((group) => group.items.length);
}
function vigentesFiltered(q = qEl?.value.trim().toLowerCase() || "") {
  return (normativaData?.items || []).filter((norma) => !isPescaItem(norma) && inSector(norma) && normaInZone(norma) && (!q || norma.title.toLowerCase().includes(q)));
}
/** Recuento de Normativa (chip e Inicio): lo publicado últimamente + las normas en vigor, con los mismos filtros. */
function normativaCount(items) {
  loadNormativa();
  return items.filter((item) => inTab(item, "normativa")).length + vigentesFiltered().length;
}

// v6.2 · Normas en vigor: una banda de color por tipo de norma (icono + recuento), plegable al tocarla.
const NORMA_ICON = {
  "reglamento-ue": `<circle cx="12" cy="12" r="8"/><path d="M12 6.5v.01M15.5 8v.01M17.5 12v.01M15.5 16v.01M12 17.5v.01M8.5 16v.01M6.5 12v.01M8.5 8v.01"/>`,
  "directiva-ue": `<circle cx="12" cy="12" r="8"/><path d="M9 12l2 2 4-4"/>`,
  ley: `<path d="M12 4v16M6 20h12M5 8h14M5 8l-2 6a3 3 0 0 0 4 0zM19 8l-2 6a3 3 0 0 0 4 0z"/>`,
  rdl: `<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>`,
  rd: `<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>`,
  orden: `<path d="M9 5h10M9 12h10M9 19h10"/><circle cx="5" cy="5" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="19" r="1"/>`,
  decreto: `<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>`,
  resolucion: `<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>`,
  otras: `<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>`,
};
const normaIcon = (id) => `<svg class="norma-ico" viewBox="0 0 24 24" aria-hidden="true">${NORMA_ICON[id] || NORMA_ICON.otras}</svg>`;
function normaGroupsHtml(groups) {
  return `<div class="norma-groups">${groups.map((group, index) => `<details class="norma-fold t-${group.id}"${index === 0 ? " open" : ""}>
      <summary class="norma-band">${normaIcon(group.id)}<span class="norma-band-name">${escapeHtml(group.label)}</span> <span class="count">(${group.items.length})</span><span class="norma-chev" aria-hidden="true"></span></summary>
      <div class="list">${group.items.map(normaCard).join("")}</div></details>`).join("")}</div>`;
}

function renderNormativa(recent) {
  loadNormativa();
  const q = qEl?.value.trim().toLowerCase() || "";
  const vigentes = vigentesFiltered(q);
  const recentHtml = recent.length
    ? `<div class="list">${recent.map((item) => aidCard(item)).join("")}</div>`
    : `<p class="empty">No hay normas nuevas de BOE o BOCyL en los últimos días.</p>`;
  const vigorHtml = !normativaData
    ? `<p class="empty">Cargando las normas en vigor del BOE…</p>`
    : !normativaData.ok && !vigentes.length
      ? `<p class="empty">Ahora mismo no podemos leer la legislación consolidada del BOE. Consúltala en <a href="https://www.boe.es/buscar/legislacion.php" target="_blank" rel="noopener">boe.es</a>.</p>`
      : vigentes.length
        ? normaGroupsHtml(normaGroups(vigentes))
        : `<p class="empty">Nada para este sector.</p>`;
  return filterRow() + readTools() +
    `<section class="norma-block"><h2>Publicado últimamente (BOE y BOCyL) <span class="count">(${recent.length})</span></h2>${recentHtml}</section>` +
    `<section class="norma-block"><h2>Normas en vigor (BOE) <span class="count">(${vigentes.length})</span></h2>
      <p class="hint">Leyes, reales decretos y órdenes que el BOE da como vigentes (legislación consolidada), de tus sectores y tu zona, agrupadas por tipo. Sin ayudas: esas están en Ayudas.</p>${vigorHtml}</section>`;
}

// v6.4 · Varios: una sola pestaña. Al abrirla, dos tarjetas (Normativa o Alertas). Dentro, un control
// segmentado para cambiar sin perder filtros, grupos, sectores ni recuentos de cada pantalla.
let variosPane = null;
function variosCount(items = baseItems()) {
  return normativaCount(items) + alertList(items).length;
}
function variosOptions() {
  const items = baseItems();
  return [
    ["normativa", "Normativa", normativaCount(items), "Lo último del BOE y BOCyL y las normas en vigor, agrupadas por tipo."],
    ["alertas", "Alertas", alertList(items).length, "Avisos oficiales de tu zona: tiempo, plagas, sanidad animal e incendios."],
  ];
}
function variosChooser() {
  const cards = variosOptions().map(([id, label, count, note]) => `<button type="button" class="varios-card" data-varios="${id}">
      <span class="varios-card-top">${TAB_ICONS[id] || ""}<span class="varios-card-name">${label} <span class="count">(${count})</span></span></span>
      <span class="varios-card-note">${note}</span>
    </button>`).join("");
  return `<div class="varios-chooser" role="group" aria-label="Elige Normativa o Alertas">${cards}</div>`;
}
function variosSwitch() {
  const buttons = variosOptions().map(([id, label, count]) => {
    const on = variosPane === id;
    return `<button type="button" class="seg-btn${on ? " on" : ""}" data-varios="${id}" aria-pressed="${on ? "true" : "false"}">${label} <span class="count">(${count})</span></button>`;
  }).join("");
  return `<div class="seg varios-seg" role="group" aria-label="Normativa o Alertas">${buttons}</div>`;
}
function renderVarios() {
  const items = baseItems();
  if (variosPane === "alertas") return variosSwitch() + renderAlertas();
  if (variosPane === "normativa") {
    const recent = byPublication(items.filter((item) => inTab(item, "normativa")));
    return variosSwitch() + renderNormativa(recent);
  }
  return filterRow() +
    `<section class="view-head"><p class="eyebrow">Normativa y avisos oficiales</p><h2>Varios (${variosCount(items)})</h2></section>` +
    variosChooser();
}

function renderList(tab) {
  if (tab === "ayudas") return renderAyudas();
  const card = listStatus ? GLANCE.find((entry) => entry.status === listStatus && entry.goto === tab) : null;
  const match = card ? GLANCE_MATCH[card.id] : null;
  const filtered = baseItems().filter((item) => (match ? match(item) : inTab(item, tab)));
  // v5.7: Normativa va por fecha de publicación (no tiene plazo de «abierta»).
  const items = tab === "normativa" ? byPublication(filtered) : sortedItems(filtered);
  if (tab === "normativa" && !card) return renderNormativa(items);
  const head = card
    ? `<p class="hint list-status">Mostrando solo: ${escapeHtml(card.label)} · <button type="button" class="hint-link" data-goto="${card.goto}">Ver todo el apartado</button></p>`
    : "";
  const body = items.length
    ? `<div class="list">${items.map((item) => aidCard(item)).join("")}</div>`
    : `<p class="empty">No hay nada en este apartado con los criterios de ahora.</p>`;
  return filterRow() + head + readTools() + body;
}

function closingSoonList(dateKey) {
  const today = madridTodayKey();
  const seen = new Set();
  const pool = [...(state.items || []), ...((state.digests || []).find((entry) => entry.date === dateKey)?.items || [])];
  const list = [];
  for (const item of pool) {
    const key = itemKey(item);
    if (seen.has(key) || isClearedItem(item) || isFavorite(item) || !inPlace(item) || !inSector(item) || !hasSourceUrl(item)) continue;
    seen.add(key);
    if (isLiveAid(item.aid, today) && closesWithin(item.aid, today, 15)) list.push(item);
  }
  return list.sort((a, b) => String(a.aid.closesAt).localeCompare(String(b.aid.closesAt)));
}

function closingSoonSection(dateKey) {
  const list = closingSoonList(dateKey);
  const rows = list.length
    ? `<ul class="closing">${list.map((item) => {
        const info = deadlineInfo(item.aid, madridTodayKey());
        const ics = icsHref(item);
        return `<li>
          <span class="badge deadline dl-${escapeHtml(info.kind)}">${escapeHtml(info.label)}</span>
          <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a>
          <small>Cierra el ${escapeHtml(fmtDay(item.aid.closesAt))}${ics ? ` · <a href="${escapeHtml(ics)}" download>Añadir al calendario</a>` : ""}</small>
        </li>`;
      }).join("")}</ul>`
    : `<p class="empty">Ninguna ayuda de la lista cierra en menos de 15 días.</p>`;
  return `<section class="closing-soon"><h3>Plazos que cierran en menos de 15 días <span>(${list.length})</span></h3>${rows}</section>`;
}

/** En Favoritas: quitar (vuelve a su pestaña), borrar (también del resto) y compartir. */
function favoriteActions(item) {
  const today = madridTodayKey();
  const appUrl = location.origin && /^https?:/.test(location.origin) ? `${location.origin}/` : "";
  return `
    <div class="fav-actions" role="group" aria-label="Acciones de la favorita">
      <button type="button" class="act fav-off" data-fav="${escapeHtml(item.id)}">Quitar de favoritas</button>
      <button type="button" class="act fav-delete" data-fav-delete="${escapeHtml(item.id)}">${CLEAR_ICON}<span>Borrar</span></button>
      <button type="button" class="act share" data-share="${escapeHtml(item.id)}" data-wa="${escapeHtml(whatsappUrl(item, today, appUrl))}">${SHARE_ICON}<span class="act-label">Compartir</span></button>
    </div>`;
}

function renderFavorites() {
  const today = madridTodayKey();
  const live = new Map((state.items || []).map((item) => [itemKey(item), item]));
  // v5.9: una favorita se guarda sin fecha de caducidad (no le afectan los 15 días de leídas/borradas, ni que la
  // pieza desaparezca de la fuente, ni que la ayuda cierre). Solo se quita con «Quitar de favoritas».
  // v6.5: «Borrar marcadas» en otra pestaña no la quita de aquí ni borra el favorito.
  // v6.6: «Borrar» en esta ficha sí la quita de Favoritas y del resto. Si ya no está en la lista de hoy, se enseña la copia.
  const entries = Object.values(favorites)
    .filter(keptFavorite)
    .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
  const catalog = [
    ...(nuevaPacData?.news || []),
    ...((alertsData?.groups || []).flatMap((group) => group.items || [])),
  ];
  const cards = entries.map((fav) => {
    const current = live.get(fav.key)
      || (state.items || []).find((item) => item.id === fav.id)
      || catalog.find((item) => item.id === fav.id || itemKey(item) === fav.key);
    const aid = (current || fav).aid;
    const closed = Boolean(aid) && (aid.status === "cerrada" || deadlineInfo(aid, today).kind === "closed");
    const label = closed ? `<p class="fav-closed"><span class="badge deadline dl-closed">Cerrada</span> Esta ayuda ya ha cerrado. La guardas hasta que la quites de favoritas.</p>` : "";
    const card = current ? aidCard(current, { inFavorites: true }) : aidCard(fav, { snapshot: true, inFavorites: true });
    return `<div class="fav-entry${closed ? " is-closed" : ""}">${label}${card}</div>`;
  });
  return `
    <section class="view-head">
      <p class="eyebrow">Solo en este móvil u ordenador</p>
      <h2>Favoritas <span>(${entries.length})</span></h2>
      <p class="account-note">Se guarda solo en este navegador: no hay cuenta ni se envía nada.</p>
    </section>
    ${cards.length ? `<div class="list">${cards.join("")}</div>` : `<p class="empty">Aún no tienes favoritas.</p>`}
`;
}

function milestoneRow(item) {
  const date = item.state === "en_curso" ? item.to : item.fromMonthOnly ? null : item.from;
  const ics = date && item.state !== "pasado" && !(item.state !== "en_curso" && item.fromApprox) ? icsLink({ title: item.title, date, url: item.source?.url, kind: "pac" }) : "";
  const quotes = (item.quotes || [])
    .map((quote) => `<li><q>${escapeHtml(quote.text)}</q> <small>— ${sourceAnchor(quote.source.url, quote.source.nombre)}</small></li>`)
    .join("");
  return `
    <li class="milestone ${escapeHtml(item.state)}">
      <div class="when">
        <strong>${escapeHtml(item.fromMonthOnly ? item.fromText : shortDay(item.from))}</strong>
        <small>${item.to ? `al ${escapeHtml(shortDay(item.to))} ${escapeHtml(item.to.slice(0, 4))}` : ""}</small>
        ${item.fromApprox ? `<small class="orientativo">Inicio: ${escapeHtml(item.fromText)} (orientativa)</small>` : ""}
      </div>
      <div class="what">
        <h3>${escapeHtml(item.title)} <span class="badge ms-${escapeHtml(item.state)}">${item.state === "en_curso" ? "Ahora" : item.state === "pasado" ? "Terminado" : "Próximo"}</span></h3>
        <p class="countdown">${escapeHtml(item.countdown)}</p>
        <ul class="quotes">${quotes}</ul>
        ${item.note ? `<p class="note">${escapeHtml(item.note)}</p>` : ""}
        <p class="links">${sourceAnchor(item.source.url, `Fuente: ${item.source.nombre}`)}${ics ? ` · <a href="${escapeHtml(ics)}" download>Añadir al calendario</a>` : ""}</p>
      </div>
    </li>`;
}

function renderPacCalendar() {
  ensurePac();
  if (!pacData) return `<p class="empty">Cargando el calendario de la PAC…</p>`;
  if (pacData.error) return `<p class="empty">No se ha podido cargar el calendario. Consulta el <a href="https://www.fega.gob.es/es/pepac-2023-2027/ayudas-directas/informacion-campanas-pac" target="_blank" rel="noopener">FEGA</a>.</p>`;
  // v6.0: dos tarjetas (AHORA en naranja, PRÓXIMAS en verde) y la lista partida en Ahora / Próximas / Terminados.
  const list = pacData.milestones || [];
  const now = list.filter((item) => item.state === "en_curso");
  const upcoming = list.filter((item) => item.state === "proximo");
  const past = list.filter((item) => item.state === "pasado");
  const brief = (item) => {
    const text = String(item.quotes?.[0]?.text || "").trim();
    return text.length > 110 ? `${text.slice(0, 107).replace(/\s+\S*$/, "")}…` : text;
  };
  const when = (item) => item.state === "en_curso"
    ? (item.to ? `Hasta el ${shortDay(item.to)} ${item.to.slice(0, 4)}` : "")
    : item.fromMonthOnly || item.fromApprox ? `${item.fromText} (orientativa)` : `Desde el ${shortDay(item.from)} ${item.from.slice(0, 4)}`;
  const cardRow = (item) => `<li><strong>${escapeHtml(item.title)}</strong><span class="pac-when">${escapeHtml(item.state === "proximo" && !item.fromApprox && !item.fromMonthOnly ? `${when(item)} · ${item.countdown}` : item.countdown)}</span>${brief(item) ? `<q>${escapeHtml(brief(item))}</q>` : ""}</li>`;
  const cards = `<div class="pac-cards">
      <section class="pac-card pac-now"><p class="eyebrow">Ahora</p>${now.length ? `<ul>${now.map(cardRow).join("")}</ul>` : `<p>Ningún plazo en curso ahora mismo.</p>`}</section>
      <section class="pac-card pac-next-card"><p class="eyebrow">Próximas</p>${upcoming.length ? `<ul>${upcoming.slice(0, 3).map(cardRow).join("")}</ul>` : `<p>No hay fechas próximas en el calendario.</p>`}</section>
    </div>`;
  const part = (title, items, cls) => items.length ? `<h3 class="pac-part ${cls}">${title}</h3><ol class="timeline">${items.map(milestoneRow).join("")}</ol>` : "";
  return `
    <section class="pac-calendar">
      <div class="view-head">
        <h2>${escapeHtml(pacData.title)}</h2>
      </div>
      ${cards}
      ${part("Ahora", now, "now")}
      ${part("Próximas", upcoming, "next")}
      ${past.length ? `<details class="pac-past"><summary>Terminados (${past.length})</summary><ol class="timeline">${past.map(milestoneRow).join("")}</ol></details>` : ""}
      <p class="note">Cada fecha lleva la cita literal de su fuente. «Orientativa»: la fuente no da el día exacto. Revisado el ${escapeHtml(fmtDay(pacData.updated))} en estas fuentes oficiales:</p>
      <ul class="sources-list">${(pacData.sources || []).map((source) => `<li>${sourceAnchor(source.url, source.nombre)}${source.pdf ? ` · ${sourceAnchor(source.pdf, "PDF")}` : ""}</li>`).join("")}</ul>
    </section>`;
}

function priceSourcePicker() {
  return `<label class="price-source">Fuente:
      <select id="priceSource" aria-label="Fuente de los precios">${priceSourcesFor().map((source) => `<option value="${source.id}"${priceSource === source.id ? " selected" : ""}>${escapeHtml(priceSourceLabel(source))}</option>`).join("")}</select>
    </label>`;
}

// v5.9: sector en Precios (mismos chips que en las demás pantallas; ninguno = todos).
const LONJA_AGRI_GROUPS = new Set(["cereales", "leguminosas", "oleaginosas", "forrajes"]);
function priceSectorOf(item, source = priceSource) {
  if (source === "lonja") return LONJA_AGRI_GROUPS.has(String(item.group || "").toLowerCase()) ? "agricultura" : "ganaderia";
  return item.sector || "agricultura";
}
function priceSectorOn(id) {
  const list = currentSectors();
  return !list.length || list.includes(id);
}

/** Pesca: no hay precio oficial semanal legible. Mensaje honesto y enlaces oficiales; nunca un precio inventado. */
function pescaPrices() {
  if (!PESCA_ENABLED) {
    return `<section class="price-group pesca-prices soon" aria-disabled="true"><h3>Pesca <span class="soon-tag">Próximamente</span></h3></section>`;
  }
  const info = pricesData?.pesca || {};
  const links = (info.enlaces || []).filter((link) => /^https?:/i.test(String(link.url || "")));
  return `
    <section class="price-group pesca-prices">
      <h3>Pesca</h3>
      <p>${escapeHtml(info.explicacion || "Ahora mismo no podemos leer precios oficiales de pesca. Para no darte un dato equivocado, no enseñamos ninguno.")}</p>
      ${links.length ? `<p class="links pesca-links">${links.map((link) => `<a class="official" href="${escapeHtml(link.url)}" target="_blank" rel="noopener">${escapeHtml(link.nombre)}</a>`).join("")}</p>` : ""}
    </section>`;
}

function renderField() {
  ensurePrices();
  priceSource = effectivePriceSource();
  const onlyPesca = currentSectors().length && currentSectors().every((id) => id === "pesca");
  const body = onlyPesca ? "" : priceSource === "lonja" ? renderLonja() : priceSource === "lonja-leon" ? renderLeonPrices() : renderMapaPrices();
  const pescaBlock = !PESCA_ENABLED || priceSectorOn("pesca") ? pescaPrices() : "";
  return `<div class="price-bar">${priceSourcePicker()}${filterRow()}</div>` + (onlyPesca ? "" : priceLevelNote()) + body + pescaBlock;
}

/** v5.9: Lonja de León. Solo productos con precio; la variación es actual − anterior, tal como vienen en la tabla. */
function renderLeonPrices() {
  ensureLeon();
  const page = "https://www.lonjadeleon.es/category/cotizaciones/";
  if (!leonData) return `<p class="empty">Cargando los precios de la Lonja de León…</p>`;
  if (!leonData.ok) {
    return `
      <section class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Lonja de León</h2>
        <p>${escapeHtml(leonData.explanation || "Ahora mismo no podemos leer los precios de la Lonja de León. Para no darte un dato equivocado, no enseñamos ninguno.")}</p>
        <p><a class="official" href="${page}" target="_blank" rel="noopener">Ver cotizaciones de la Lonja de León</a></p>
      </section>`;
  }
  const items = (leonData.items || []).filter((item) => priceSectorOn(item.sector === "ganaderia" ? "ganaderia" : "agricultura"));
  const mesas = [...new Set(items.map((item) => item.mesa))];
  const links = (leonData.links || []).filter((link) => /^https:\/\/www\.lonjadeleon\.es\//.test(String(link.url || "")));
  const tables = mesas.map((mesa) => {
    const rows = items.filter((item) => item.mesa === mesa);
    const groups = [...new Set(rows.map((item) => item.group))];
    const link = links.find((entry) => entry.mesa === mesa);
    return `
    <section class="price-group">
      <h3>${escapeHtml(mesa)}${rows[0]?.date ? ` <small>· ${escapeHtml(fmtDay(rows[0].date))}</small>` : ""}</h3>
      <table class="prices-table">
        <thead><tr><th>Producto</th><th>Precio</th><th>Variación</th></tr></thead>
        <tbody>${groups.map((group) => {
          const list = rows.filter((item) => item.group === group);
          const head = group.toLowerCase() !== String(mesa).toLowerCase() ? `<tr class="price-sub"><th colspan="3" scope="rowgroup">${escapeHtml(group)}</th></tr>` : "";
          return head + list.map((item) => `
          <tr>
            <th scope="row">${escapeHtml(item.name)}</th>
            <td><strong>${escapeHtml(item.last)}</strong> ${escapeHtml(item.unit)}</td>
            <td>${lonjaTrend(item)}</td>
          </tr>`).join("");
        }).join("")}</tbody>
      </table>
      ${link ? `<p class="links"><a href="${escapeHtml(link.url)}" target="_blank" rel="noopener">Tabla oficial de ${escapeHtml(mesa.toLowerCase())}</a></p>` : ""}
    </section>`;
  }).join("");
  return `
    <section class="field-view">
      <div class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Lonja de León</h2>
        <p><strong>Sesión del ${escapeHtml(fmtDay(leonData.session || ""))}</strong></p>
        ${leonData.stale ? `<p class="note">No hemos podido actualizar ahora mismo. Te enseñamos la última copia buena, del ${escapeHtml(fmtStamp(leonData.fetchedAt))}.</p>` : ""}
      </div>
      ${tables || `<p class="empty">No hay precios de la Lonja de León para los sectores elegidos.</p>`}
      <p class="links"><a href="${page}" target="_blank" rel="noopener">Cotizaciones de la Lonja de León</a></p>
    </section>`;
}

/** «▲ 50,00» / «▼ 2,00» / «=»: la columna «Diferencia» de la tabla oficial, sin recalcular nada. */
function lonjaTrend(item) {
  if (!item.quoted || item.change == null) return `<em class="trend flat">—</em>`;
  if (item.change > 0) return `<em class="trend up" title="Respecto a la sesión anterior">▲ ${escapeHtml(item.diff)}</em>`;
  if (item.change < 0) return `<em class="trend down" title="Respecto a la sesión anterior">▼ ${escapeHtml(item.diff.replace(/^-/, ""))}</em>`;
  return `<em class="trend flat">=</em>`;
}

function renderLonja() {
  ensureLonja();
  if (!lonjaData) return `<p class="empty">Cargando los precios de la Lonja de Salamanca…</p>`;
  const table = /^https?:/i.test(String(lonjaData.tableUrl || "")) ? lonjaData.tableUrl : "https://www.lasalina.es/Aplicaciones/lonja/Cotizaciones.jsp";
  if (!lonjaData.ok) {
    return `
      <section class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Lonja de Salamanca</h2>
        <p>${escapeHtml(lonjaData.explanation || "Ahora mismo no podemos leer la tabla de la Lonja de Salamanca. Para no darte un dato equivocado, no enseñamos ninguno.")}</p>
        <p><a class="official" href="${escapeHtml(table)}" target="_blank" rel="noopener">Ver cotizaciones de la Lonja (Diputación de Salamanca)</a></p>
      </section>`;
  }
  const items = (lonjaData.items || []).filter((item) => priceSectorOn(priceSectorOf(item, "lonja")));
  const mesas = [...new Set(items.map((item) => item.mesa))];
  const tables = mesas.map((mesa) => {
    const rows = items.filter((item) => item.mesa === mesa);
    const groups = [...new Set(rows.map((item) => item.group))];
    return `
    <section class="price-group">
      <h3>${escapeHtml(mesa)}</h3>
      <table class="prices-table">
        <thead><tr><th>Producto</th><th>Precio</th><th>Variación</th></tr></thead>
        <tbody>${groups.map((group) => {
          const list = rows.filter((item) => item.group === group);
          const head = groups.length > 1 || group.toLowerCase() !== String(mesa).toLowerCase() ? `<tr class="price-sub"><th colspan="3" scope="rowgroup">${escapeHtml(group)}</th></tr>` : "";
          return head + list.map((item) => `
          <tr>
            <th scope="row">${escapeHtml(item.name)}</th>
            <td>${item.quoted ? `<strong>${escapeHtml(item.last)}</strong> ${escapeHtml(item.unit)}` : `<span class="muted">Sin cotización</span>`}</td>
            <td>${lonjaTrend(item)}</td>
          </tr>`).join("");
        }).join("")}</tbody>
      </table>
    </section>`;
  }).join("");
  return `
    <section class="field-view">
      <div class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Lonja de Salamanca</h2>
        <p><strong>Sesión del ${escapeHtml(lonjaData.session || "")}</strong></p>
        ${lonjaData.stale ? `<p class="note">No hemos podido actualizar ahora mismo. Te enseñamos la última copia buena, del ${escapeHtml(fmtStamp(lonjaData.fetchedAt))}.</p>` : ""}
      </div>
      ${tables}
      <p class="links"><a href="${escapeHtml(table)}" target="_blank" rel="noopener">Tabla oficial de cotizaciones</a>${/^https?:/i.test(String(lonjaData.pageUrl || "")) ? ` · <a href="${escapeHtml(lonjaData.pageUrl)}" target="_blank" rel="noopener">Página de la Lonja</a>` : ""}</p>
    </section>`;
}

function renderMapaPrices() {
  ensurePrices();
  if (!pricesData) return `<p class="empty">Cargando los precios del Ministerio…</p>`;
  const page = pricesData.pageUrl || "https://www.mapa.gob.es/es/estadistica/temas/estadisticas-agrarias/economia/precios-medios-nacionales/";
  if (!pricesData.ok || !/^https?:/i.test(String(pricesData.fileUrl || ""))) {
    return `
      <section class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Precios de la semana</h2>
        <p>${escapeHtml(pricesData.explanation || "Ahora mismo no podemos leer los precios del Ministerio. Para no darte un dato equivocado, no enseñamos ninguno.")}</p>
        <p><a class="official" href="${escapeHtml(page)}" target="_blank" rel="noopener">Ver precios medios nacionales (MAPA)</a></p>
      </section>`;
  }
  const shown = (pricesData.items || []).filter((item) => priceSectorOn(priceSectorOf(item, "mapa")));
  const groups = [...new Set(shown.map((item) => item.group))];
  const tables = groups.map((group) => `
    <section class="price-group">
      <h3>${escapeHtml(group)}</h3>
      <table class="prices-table">
        <thead><tr><th>Producto</th><th>Precio</th><th>Variación</th></tr></thead>
        <tbody>${shown.filter((item) => item.group === group).map((item) => `
          <tr>
            <th scope="row">${escapeHtml(item.sheetLabel || item.name)}</th>
            <td>${item.value != null ? `<strong>${euro(item.value)}</strong> ${escapeHtml(item.unit)}` : `<span class="muted">«-» en la tabla esta semana${item.lastValue != null ? ` (semana ${item.lastWeek}: ${euro(item.lastValue)} ${escapeHtml(item.unit)})` : ""}</span>`}</td>
            <td>${trend(item)}</td>
          </tr>`).join("")}</tbody>
      </table>
    </section>`).join("");
  return `
    <section class="field-view">
      <div class="view-head">
        <p class="eyebrow">Hoy en el campo</p>
        <h2>Precios medios nacionales</h2>
        <p><strong>${escapeHtml(weekText(pricesData))}</strong></p>
        ${pricesData.stale ? `<p class="note">No hemos podido actualizar ahora mismo. Te enseñamos la última copia buena, del ${escapeHtml(fmtStamp(pricesData.fetchedAt))}.</p>` : ""}
      </div>
      ${tables}
      <p class="links"><a href="${escapeHtml(page)}" target="_blank" rel="noopener">Página oficial del MAPA</a> · <a href="${escapeHtml(pricesData.fileUrl)}" target="_blank" rel="noopener">Tabla oficial (Excel)</a></p>
    </section>`;
}

// v6.1: Herramientas en cuadrícula de iconos. Tocar el icono abre el enlace oficial; «i» enseña organismo y cita.
const TOOL_ICONS = {
  mapa: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  movil: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  oficina: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  planta: '<path d="M12 21V10"/><path d="M12 13c-4 0-6-3-6-7 4 0 6 3 6 7Z"/><path d="M12 10c0-4 2-6 6-6 0 4-2 6-6 6Z"/>',
  lupa: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/>',
  campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  boletin: '<path d="M5 3.5h10l4 4v13H5z"/><path d="M15 3.5v4h4M8 11h8M8 14.5h8M8 18h5"/>',
  correo: '<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="m3.5 6.5 8.5 7 8.5-7"/>',
};
function toolIcon(name) {
  return `<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${TOOL_ICONS[name] || TOOL_ICONS.oficina}</svg>`;
}
// v6.1 · Herramientas por zona, de abajo arriba como el resto: las nacionales siempre; las de una comunidad o
// provincia solo si está elegida (o una zona suya por debajo). Solo «España» = solo las nacionales.
function toolInZone(link, where) {
  const amb = link.ambito || "nacional";
  if (amb === "nacional") return true;
  if (amb === "ccaa") return where.ccaa.includes(link.ccaa);
  if (amb === "provincia") return where.province.includes(link.provincia);
  if (amb === "comarca") return where.comarca.includes(link.comarca);
  return false;
}
function toolsGuide(hidden, shown, where) {
  const onlySpain = !where.ccaa.length;
  const state = !hidden
    ? `Con tu zona ves todas las herramientas que te corresponden (${shown}).`
    : onlySpain
      ? `Solo tienes marcado «España»: ves las nacionales; las de comunidad o provincia (${hidden}) quedan ocultas. Marca tu comunidad autónoma y tu provincia para verlas.`
      : `Las herramientas de otras zonas (${hidden}) no se muestran. Marca su comunidad o provincia si quieres verlas.`;
  return `<span class="tool-tile tools-zone">
      <button type="button" class="tool-i" data-tool-info="tool-pop-zona" aria-expanded="false" aria-controls="tool-pop-zona" aria-label="Qué herramientas se muestran según tu zona">i</button>
      <div class="tool-pop" id="tool-pop-zona" role="dialog" aria-label="Herramientas según tu zona" hidden>
        <button type="button" class="tool-pop-close" data-tool-close aria-label="Cerrar">✕</button>
        <h4>Herramientas según tu zona</h4>
        <p>Las nacionales salen siempre. Las de una comunidad autónoma o provincia salen según la zona de Mis preferencias.</p>
        <p>${escapeHtml(state)}</p>
        <p><button type="button" class="primary" data-open-prefs="zona" data-zone-level="${onlySpain ? "ccaa" : "province"}">Elegir mi zona en Mis preferencias</button></p>
      </div>
    </span>`;
}
function toolsHtml(data, place) {
  let n = 0;
  let hidden = 0;
  const where = normalizePlace(place);
  const groups = (data?.grupos || []).map((group) => {
    const valid = (group.enlaces || []).filter((link) => /^https?:\/\//i.test(String(link.url || "")));
    const links = valid.filter((link) => toolInZone(link, where));
    hidden += valid.length - links.length;
    if (!links.length) return "";
    return `
    <section class="tool-group">
      <h3>${escapeHtml(group.titulo)}</h3>
      <div class="tool-grid">${links.map((link) => {
        const id = `tool-pop-${n++}`;
        const quote = link.cita ? `<p><q>${link.citaRecortada ? "…" : ""}${escapeHtml(link.cita)}</q></p>` : "";
        return `
        <div class="tool-tile">
          <a class="tool-link" href="${escapeHtml(link.url)}" target="_blank" rel="noopener" aria-label="${escapeHtml(link.nombre)} (abre la web oficial)">${toolIcon(link.icono)}<span>${escapeHtml(link.corto || link.nombre)}</span></a>
          <button type="button" class="tool-i" data-tool-info="${id}" aria-expanded="false" aria-controls="${id}" aria-label="Información de ${escapeHtml(link.nombre)}">i</button>
          <div class="tool-pop" id="${id}" role="dialog" aria-label="${escapeHtml(link.nombre)}" hidden>
            <button type="button" class="tool-pop-close" data-tool-close aria-label="Cerrar">✕</button>
            <h4>${escapeHtml(link.nombre)}</h4>
            <p class="organism">${escapeHtml(link.organismo || "")}</p>
            ${quote}
            <p><a class="official" href="${escapeHtml(link.url)}" target="_blank" rel="noopener">Abrir</a></p>
          </div>
        </div>`;
      }).join("")}</div>
    </section>`;
  }).join("");
  return `
    <article class="prose tools-head">
      <h2 class="tools-title">Herramientas oficiales ${toolsGuide(hidden, n, where)}</h2>
      <p>Enlaces a webs y apps oficiales.</p>
    </article>
    ${groups || `<p class="empty">No se ha podido cargar la lista. ${data?.error ? "Prueba más tarde." : ""}</p>`}`;
}
function closeToolPops(except = null) {
  document.querySelectorAll(".tool-pop:not([hidden])").forEach((pop) => {
    if (pop === except) return;
    pop.hidden = true;
    document.querySelector(`[data-tool-info="${pop.id}"]`)?.setAttribute("aria-expanded", "false");
  });
}
document.addEventListener("click", (event) => {
  const info = event.target.closest("[data-tool-info]");
  if (info) {
    const pop = document.getElementById(info.dataset.toolInfo);
    if (!pop) return;
    closeToolPops(pop);
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { // que no se salga por la derecha
      pop.style.left = "0"; pop.style.right = "auto";
      if (pop.getBoundingClientRect().right > document.documentElement.clientWidth - 8) { pop.style.left = "auto"; pop.style.right = "0"; }
      const r = pop.getBoundingClientRect();
      if (r.left < 8) { pop.style.left = `${8 - pop.parentElement.getBoundingClientRect().left}px`; pop.style.right = "auto"; }
    }
    info.setAttribute("aria-expanded", pop.hidden ? "false" : "true");
    return;
  }
  if (event.target.closest("[data-tool-close]") || !event.target.closest(".tool-pop")) closeToolPops();
});
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeToolPops(); });

function renderToolsTab() {
  if (!toolsData) {
    ensureTools(() => { if (!QUIET.has(PATH)) render(); });
    return `<p class="empty">Cargando herramientas…</p>`;
  }
  return toolsHtml(toolsData, prefs?.place);
}

function renderArchive() {
  const q = qEl?.value.trim().toLowerCase() || "";
  const items = unseen(state.archive || [], "alerta_borradas", { keepArchived: true }).filter((item) => {
    if (!q) return true;
    return `${item.title} ${item.url} ${item.sourceName}`.toLowerCase().includes(q);
  });
  if (!items.length) return `<p class="empty">No hay nada archivado. El recuadro Archivar guarda el título y el enlace.</p>`;
  return items
    .map((item) => `
      <article class="card">
        <h3>${escapeHtml(item.title)}</h3>
        <p class="origin">Fuente oficial: ${escapeHtml(item.sourceName || "No disponible")} · Archivado: ${escapeHtml(fmtDay(item.archivedAt))}</p>
        <div class="card-actions">
          ${item.url ? `<a class="official" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">Abrir fuente oficial</a>` : ""}
          <button type="button" class="danger delete-archived" data-id="${escapeHtml(item.id)}">Eliminar</button>
        </div>
      </article>`)
    .join("");
}

function renderDigestTab() {
  return `<div class="digest-page">${digestCard(false)}</div>`;
}

function renderTabs() {
  const items = baseItems();
  // v5.8: sin chip «Inicio» (se vuelve con el logo). Favoritas está en cabecera y barra.
  // v6.4: Normativa y Alertas se unen en un solo chip «Varios» (dentro se elige una u otra).
  const buttons = [
    ["ayudas", "Ayudas"],
    ["calendario", "Calendario PAC"],
    ["nueva-pac", "Nueva PAC"], // v6.3: colocación provisional; fácil de mover en este array
    ["campo", "Precios"],
    ["varios", "Varios"],
    ["archivadas", "Archivadas"],
  ].filter(([id]) => id !== "archivadas" || isAdmin());
  const noCount = new Set(["calendario", "campo", "herramientas"]);
  tabsEl.innerHTML = buttons
    .map(([id, title]) => {
      const count = id === "inicio"
        ? items.length
        : id === "archivadas"
          ? (state.archive || []).length
            : id === "favoritas"
              ? Object.values(favorites).filter(keptFavorite).length // v5.9: todas, también cerradas; v7.5.7 sin pesca
            : id === "varios"
              ? variosCount(items) // v6.4: Normativa (recientes + en vigor) + Alertas, mismos filtros
            : id === "ayudas"
              ? ayudasView().items.length // v5.7: el mismo número que la lista y el cuadro elegido
                : id === "nueva-pac"
                  ? visibleNuevaPacNews().length // v6.3: noticias de la reforma; v6.6 sin las guardadas en Favoritas
                : items.filter((item) => inTab(item, id)).length;
      // v5.8: la misma fila en móvil y en pantallas anchas (ninguna se oculta en el móvil).
      const main = "tab-extra";
      return `<button class="tab ${main} ${active === id ? "active" : ""}" data-id="${id}" type="button" aria-label="${title}" title="${title}"${active === id ? ' aria-current="page"' : ""}>${TAB_ICONS[id] || ""}<span class="tab-label">${title}</span><span class="tab-short" aria-hidden="true">${TAB_SHORT[id] || title}</span>${noCount.has(id) ? "" : `<span class="count">(${count})</span>`}</button>`;
    })
    .join("");
}

// v6.4: la fila de categorías (Ayudas, Calendario, Nueva PAC, Varios, Precios…) no sale
// dentro de Resumen, Favoritas, Herramientas ni Ajustes. Sí en Inicio y en esas categorías.
const NO_CATEGORY_TABS = new Set(["resumen", "favoritas", "herramientas"]);
function paintCategoryTabs() {
  if (!tabsEl) return;
  const sheetOpen = Boolean(prefSheet && !prefSheet.hidden);
  tabsEl.hidden = NO_CATEGORY_TABS.has(active) || sheetOpen;
}

function render() {
  if (QUIET.has(PATH) || PATH === "/admin") return;
  // v6.4: un enlace antiguo a Normativa o Alertas abre Varios en esa pantalla.
  if (active === "normativa" || active === "alertas") {
    variosPane = active;
    active = "varios";
  }
  stampEl.textContent = state.collecting
    ? "Consultando fuentes oficiales…"
    : state.lastCollectAt
      ? ""
      : "Todavía no hay consulta";
  // v6.0: «Última consulta» y la fecha en dos líneas, centradas.
  if (!state.collecting && state.lastCollectAt) stampEl.innerHTML = `<span>Última consulta</span><span>${escapeHtml(fmtStamp(state.lastCollectAt))}</span>`;
  refreshBtn.disabled = Boolean(state.collecting);
  if (clearReadBtn) clearReadBtn.hidden = active === "archivadas";
  renderChoices();
  ensureNuevaPac();
  renderTabs();
  paintDigestBtn();
  paintFavBtn();
  paintBrand();
  toolsBtn?.classList.toggle("on", active === "herramientas");
  favBtn?.classList.toggle("on", active === "favoritas");
  if (location.hash === "#resumen" && active !== "resumen") history.replaceState(null, "", location.pathname + location.search);
  paintPrefsNote();
  document.querySelectorAll("[data-dock-on]").forEach((button) => {
    button.classList.toggle("on", button.dataset.dockOn === active);
    button.setAttribute("aria-current", button.dataset.dockOn === active ? "page" : "false");
  });
  document.querySelectorAll("[data-dock]").forEach((button) => {
    const on = button.dataset.dock === active;
    button.classList.toggle("on", on);
    button.setAttribute("aria-current", button.dataset.dock === active ? "page" : "false");
  });
  let html;
  // v5.7: pestañas quitadas (o un valor antiguo) → Inicio.
  if (active === "jovenes" || active === "noticias") active = "inicio";
  // v5.7: la pestaña PAC pasa a Ayudas > Ayudas PAC.
  if (active === "pac") { active = "ayudas"; saveAidGroup("pac"); }
  paintCategoryTabs();
  if (active === "inicio") html = renderBoard();
  else if (active === "resumen") html = renderDigestTab();
  else if (active === "favoritas") html = renderFavorites();
  else if (active === "calendario") html = renderPacCalendar();
  else if (active === "campo") html = renderField();
  else if (active === "varios") html = renderVarios();
  else if (active === "nueva-pac") html = renderNuevaPac();
  else if (active === "herramientas") html = renderToolsTab();
  else if (active === "archivadas") html = renderArchive();
  else html = renderList(active);
  appEl.innerHTML = html;
}

function showGate(message) {
  document.body.classList.add("locked");
  document.body.classList.remove("public-page");
  const err = document.getElementById("loginError");
  const text = message || (new URLSearchParams(location.search).get("aviso") === "clave" ? "Clave incorrecta. Tiene que verse el símbolo #." : "");
  if (text) {
    err.hidden = false;
    err.textContent = text;
  } else err.hidden = true;
}

function hideGate() {
  document.body.classList.remove("locked");
}

// Pasos cortos: un título y, como mucho, una pista de pocas palabras. Lo elegido se ve en la propia tarjeta.
const WIZARD = [
  {
    title: "¿Qué te interesa?",
    lead: "Lo elegido sale primero",
    body: () => `<div class="choice-block"><p>Sector</p><div class="tiles">${choiceButtons(CHIP_SECTORS, currentSectors(), "sector")}</div></div>
      <div class="choice-block"><p>Información <span class="hint">Toca en orden de prioridad</span></p><div class="tiles">${choiceButtons(INFO_TYPES, prefs.info, "info", { numbered: true })}</div></div>`,
  },
  {
    // El segundo bloque cambia con el sector del paso 1.
    title: () => PLACE_TITLE[prefs.sector] || "¿Dónde está tu explotación?",
    lead: "",
    body: () => `<div class="choice-block"><p>Zona</p><div data-wizard-place>${placeSelectsHtml(prefs.place)}</div></div>
      ${sectorBlocksHtml(prefs)}`,
  },
  {
    // Solo lo del sector elegido: cultivos, ganado o pesca.
    title: () => (CROPS_TITLE[prefs.sector] || CROPS_TITLE.todos)[0],
    lead: "Opcional",
    body: () => cropTilesHtml(prefs),
  },
];

function renderWizard() {
  const step = WIZARD[wizardIndex];
  const scroller = wizardBody;
  wizardStep.textContent = `${wizardIndex + 1} de ${WIZARD.length}`;
  document.querySelectorAll("#wizardProgress span").forEach((dot, index) => dot.classList.toggle("on", index <= wizardIndex));
  wizardTitle.textContent = typeof step.title === "function" ? step.title() : step.title;
  wizardLead.textContent = step.lead || "";
  wizardLead.hidden = !step.lead;
  const keep = scroller.scrollTop;
  const sameStep = scroller.dataset.step === String(wizardIndex);
  wizardBody.innerHTML = step.body();
  scroller.dataset.step = String(wizardIndex);
  scroller.scrollTop = sameStep ? keep : 0;
  wizardBack.hidden = wizardIndex === 0;
  wizardNext.textContent = wizardIndex === WIZARD.length - 1 ? (wizardFirstRun ? "Ver el panel" : "Guardar") : "Siguiente";
  // La primera vez se puede empezar con la configuración de partida; después, salir deja todo como estaba.
  wizardDefault.textContent = wizardFirstRun ? "Empezar con lo recomendado" : "Cancelar y dejar como estaba";
}

function openWizard(options = {}) {
  wizardFirstRun = Boolean(options.firstRun);
  wizardBefore = wizardFirstRun ? null : JSON.parse(JSON.stringify(prefs));
  wizardIndex = 0;
  setSheet(false);
  wizard.hidden = false;
  renderWizard();
}

function closeWizard() {
  wizard.hidden = true;
}

document.getElementById("openPrefs")?.addEventListener("click", () => openWizard());
wizardBack?.addEventListener("click", () => {
  wizardIndex = Math.max(0, wizardIndex - 1);
  renderWizard();
});
wizardNext?.addEventListener("click", () => {
  if (wizardIndex < WIZARD.length - 1) {
    wizardIndex += 1;
    renderWizard();
    return;
  }
  savePrefs(prefs);
  closeWizard();
  render();
});
wizardDefault?.addEventListener("click", () => {
  savePrefs(wizardFirstRun || !wizardBefore ? DEFAULT_PREFS : wizardBefore);
  closeWizard();
  render();
});
wizardForm?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-group]");
  if (!button) return;
  togglePref(button.dataset.group, button.dataset.id);
  renderWizard();
});
wizardForm?.addEventListener("submit", (event) => event.preventDefault());

document.body.addEventListener("click", (event) => {
  const button = event.target.closest("#filters [data-group], #cropsBox [data-group]");
  if (!button) return;
  togglePref(button.dataset.group, button.dataset.id);
});

function showGateError(message) {
  const err = document.getElementById("loginError");
  err.hidden = !message;
  err.textContent = message || "";
}

document.getElementById("loginForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.getElementById("keyInput");
  const key = cleanKey(input.value);
  showGateError("");
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    showGateError(data.error || "Clave incorrecta. Tiene que verse entera, con el símbolo #.");
    return;
  }
  token = data.token;
  storageSet("alerta_token", token);
  location.href = "/";
});

let loading = false;

/** El servidor ya pinta el cartel «En revisión»; aquí solo se mantiene en sincronía con /api/state. */
function syncReviewBanner(on) {
  const banner = document.getElementById("reviewBanner");
  if (on && !banner) {
    const div = document.createElement("div");
    div.className = "review-banner";
    div.id = "reviewBanner";
    div.setAttribute("role", "status");
    div.innerHTML = '<span class="review-dot" aria-hidden="true"></span><strong>Versión en revisión.</strong> <span>Estamos comprobando los datos; consulta siempre la publicación oficial.</span>';
    document.body.prepend(div);
  } else if (on === false && banner) banner.remove();
  document.body.dataset.review = on ? "on" : "off";
  measureReviewBanner();
}

/** v6.2 estilo: la cabecera fija se queda justo debajo del cartel «En revisión» (su alto cambia con el ancho).
 *  v6.5: --chrome-h es el borde inferior de esa cabecera, para que Ajustes empiece debajo. */
function measureReviewBanner() {
  const banner = document.getElementById("reviewBanner");
  const bannerH = banner && banner.offsetParent ? banner.offsetHeight : 0;
  document.documentElement.style.setProperty("--rb-h", bannerH + "px");
  const top = document.querySelector(".top");
  const chrome = top ? Math.ceil(top.getBoundingClientRect().bottom) : bannerH;
  document.documentElement.style.setProperty("--chrome-h", Math.max(chrome, bannerH) + "px");
}
addEventListener("resize", measureReviewBanner);
measureReviewBanner();

function stateStamp(data) {
  const digests = (data?.digests || []).map((entry) => `${entry.date}:${(entry.items || []).length}`).join(",");
  return `${data?.lastCollectAt || ""}|${data?.collecting ? 1 : 0}|${(data?.items || []).length}|${digests}`;
}

async function load(options = {}) {
  if (loading) return;
  loading = true;
  const y = options.keepScroll ? window.scrollY : 0;
  try {
    if (isAdmin()) await pushSuppressed();
    const res = await api("/api/state");
    if (!res.ok) throw new Error("No se pudo leer el panel");
    const next = await res.json();
    const stamp = stateStamp(next);
    const same = Boolean(loadedStamp) && stamp === loadedStamp;
    loadedStamp = stamp;
    state = next;
    state.items = applyVisitorRead(state.items);
    if (!isAdmin()) for (const entry of state.digests || []) entry.items = applyVisitorRead(entry.items);
    if (typeof state.reviewMode === "boolean") syncReviewBanner(state.reviewMode);
    if (isAdmin()) absorbHidden(state.hidden);
    if (!same) render();
    if (options.keepScroll) window.scrollTo(0, y);
  } finally {
    loading = false;
  }
}

function applyVisitorRead(items) {
  if (isAdmin()) return items || [];
  // Para el público lo leído vive solo en este dispositivo (isReadItem / alerta_leidas_v1).
  return (items || []).map((item) => ({ ...item, read: false }));
}

async function refresh() {
  if (!isAdmin()) return;
  refreshBtn.disabled = true;
  stampEl.textContent = "Consultando fuentes oficiales…";
  const res = await api("/api/refresh", { method: "POST" });
  if (res.status === 401) {
    token = "";
    document.body.classList.remove("admin");
    try {
      localStorage.removeItem("alerta_token");
      sessionStorage.removeItem("alerta_token");
    } catch { /* sigue la consulta pública */ }
    stampEl.textContent = "La clave de administración ha caducado.";
    refreshBtn.disabled = false;
    render();
    return;
  }
  const data = await res.json();
  if (data.ok === false) {
    stampEl.textContent = `Error: ${data.error}`;
    refreshBtn.disabled = false;
    return;
  }
  state = { ...state, ...data };
  absorbHidden(data.hidden);
  render();
}

tabsEl.addEventListener("click", (event) => {
  const button = event.target.closest(".tab");
  if (!button) return;
  if (button.dataset.id === "varios") variosPane = null;
  active = button.dataset.id;
  listStatus = null;
  setSheet(false);
  render();
});

// v5.8 · Ajustes: un panel con tres desplegables (Mis preferencias, Tema, Leídas y borradas).
// Sin botón «Preferencias» en la cabecera: los enlaces a «Mis preferencias» abren Ajustes con ese desplegable abierto.
function setAccordion(key, open) {
  prefSheet?.querySelectorAll("[data-acc]").forEach((button) => {
    const on = button.dataset.acc === key ? open : false;
    button.setAttribute("aria-expanded", on ? "true" : "false");
    const panel = document.getElementById(button.getAttribute("aria-controls"));
    if (panel) panel.hidden = !on;
  });
}
function setSheet(open, focusPrefs = false) {
  if (!prefSheet) return;
  prefSheet.hidden = !open;
  settingsBtn?.setAttribute("aria-expanded", open ? "true" : "false");
  paintCategoryTabs();
  if (open) measureReviewBanner();
  if (open) {
    paintThemeChoice();
    paintReadSettings();
    setAccordion("prefs", Boolean(focusPrefs && !document.body.classList.contains("public-page")));
    prefSheet.querySelector(".sheet-card")?.scrollTo(0, 0);
  }
}

settingsBtn?.addEventListener("click", () => setSheet(Boolean(prefSheet?.hidden)));
prefSheet?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-acc]");
  if (!button) return;
  event.preventDefault();
  setAccordion(button.dataset.acc, button.getAttribute("aria-expanded") !== "true");
});
if (location.hash === "#preferencias" && !QUIET.has(PATH) && PATH !== "/admin") {
  history.replaceState(null, "", location.pathname + location.search);
  setSheet(true, true);
}
// Botón «Resumen» de la cabecera: abre la vista completa del Resumen del día.
// v5.6: «Herramientas» en la cabecera (v5.8: entre «Resumen» y «Ajustes»); ya no está en la barra de pestañas.
toolsBtn?.addEventListener("click", (event) => {
  event.preventDefault();
  if (QUIET.has(PATH) || PATH === "/admin" || document.body.classList.contains("public-page")) {
    location.href = "/herramientas";
    return;
  }
  active = "herramientas";
  listStatus = null;
  setSheet(false);
  render();
  window.scrollTo(0, 0);
});
digestBtn?.addEventListener("click", (event) => {
  event.preventDefault();
  if (QUIET.has(PATH) || PATH === "/admin" || document.body.classList.contains("public-page")) {
    location.href = "/#resumen";
    return;
  }
  active = "resumen";
  setSheet(false);
  render();
  window.scrollTo(0, 0);
});
// v6.3: Favoritas entre Resumen y Herramientas (cabecera y barra de abajo).
favBtn?.addEventListener("click", (event) => {
  event.preventDefault();
  if (QUIET.has(PATH) || PATH === "/admin" || document.body.classList.contains("public-page")) {
    location.href = "/";
    return;
  }
  active = "favoritas";
  listStatus = null;
  setSheet(false);
  render();
  window.scrollTo(0, 0);
});
document.getElementById("closeSheet")?.addEventListener("click", () => setSheet(false));
document.getElementById("reviewDeleted")?.addEventListener("click", () => {
  const list = document.getElementById("deletedList");
  const button = document.getElementById("reviewDeleted");
  if (!list || !button) return;
  const open = list.hidden;
  list.hidden = !open;
  button.setAttribute("aria-expanded", open ? "true" : "false");
});
document.getElementById("restoreDeleted")?.addEventListener("click", () => {
  const n = restoreAllDeleted();
  paintReadSettings();
  render();
  if (n) showToast(n === 1 ? "Recuperada 1 noticia" : `Recuperadas ${n} noticias`);
});
document.getElementById("acc-leidas")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-restore-index]");
  if (!button) return;
  event.preventDefault();
  const row = listedDeleted[Number(button.dataset.restoreIndex)];
  if (!row) return;
  undeleteKeys(row.keys || [row.key]);
  render();
  showToast("Recuperada");
});
prefSheet?.addEventListener("click", (event) => {
  if (event.target === prefSheet) setSheet(false);
});
// v5.6: el título «Alerta Agraria» de la cabecera es la vuelta a Inicio (ya no hay botón de volver).
// En la consulta cambia a Inicio sin recargar; en las páginas sueltas (/fuentes, /aviso-legal…) el enlace href="/" lleva a Inicio.
// v6.3: en el móvil tampoco hay botón Inicio en la barra; el logo y el título siguen siendo el acceso.
function paintBrand() {
  const brand = document.querySelector(".top .brand");
  if (!brand) return;
  if (active === "inicio") brand.setAttribute("aria-current", "page");
  else brand.removeAttribute("aria-current");
}
document.querySelector(".top .brand")?.addEventListener("click", (event) => {
  if (QUIET.has(PATH) || PATH === "/admin" || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  active = "inicio";
  listStatus = null;
  setSheet(false);
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  render();
  window.scrollTo(0, 0);
});
// v5.8: Resumen, Favoritas, Herramientas y Ajustes de la barra de abajo hacen lo mismo que sus botones de la cabecera.
document.querySelector(".dock")?.addEventListener("click", (event) => {
  const proxy = event.target.closest("[data-dock-proxy]");
  if (proxy) document.getElementById(proxy.dataset.dockProxy)?.click();
});
document.querySelector(".dock")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-dock]");
  if (!button) return;
  active = button.dataset.dock;
  listStatus = null;
  setSheet(false);
  render();
  window.scrollTo(0, 0);
});

function effectiveTheme() {
  if (document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.theme === "light") {
    return document.documentElement.dataset.theme;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// El tema se guarda igual que antes (localStorage «alerta_theme»: light/dark).
// «Automático» borra lo guardado y sigue el modo del sistema.
function savedTheme() {
  try {
    const saved = localStorage.getItem("alerta_theme");
    if (saved === "light" || saved === "dark" || saved === "auto") return saved;
  } catch { /* sin almacén: claro */ }
  return "light";
}

function paintThemeChoice(choice = savedTheme()) {
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    const on = button.dataset.themeChoice === choice;
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", on ? "true" : "false");
  });
}

function systemDark() {
  try { return window.matchMedia("(prefers-color-scheme: dark)").matches; }
  catch { return false; }
}

function paintTheme(theme, options = {}) {
  if (theme !== "light" && theme !== "dark" && theme !== "auto") theme = "light";
  const root = document.documentElement;
  if (theme === "auto") delete root.dataset.theme;
  else root.dataset.theme = theme;
  const dark = theme === "dark" || (theme === "auto" && systemDark());
  root.classList.toggle("theme-dark", dark);
  try { localStorage.setItem("alerta_theme", theme); } catch { /* el tema queda en esta visita */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#0e1012" : "#1b4332";
  const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (bar) bar.content = dark ? "black" : "default";
  paintThemeChoice(theme);
  if (!options.silent) touchView();
}

try {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (savedTheme() === "auto") paintTheme("auto", { silent: true });
  });
} catch { /* sin aviso del sistema */ }

document.querySelector(".settings-theme")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-theme-choice]");
  if (button) paintTheme(button.dataset.themeChoice);
});
paintTheme(savedTheme(), { silent: true });

async function archiveById(id) {
  if (!isAdmin()) return;
  const item = (state.items || []).find((it) => it.id === id);
  if (item) remember(item, "alerta_ocultas");
  const res = await api(`/api/items/${encodeURIComponent(id)}/archive`, { method: "POST" });
  const data = await res.json();
  if (!data.ok) return;
  state.items = (state.items || []).filter((it) => it.id !== id);
  if (Array.isArray(data.archive)) state.archive = data.archive;
  render();
}

/** Borra esa tarjeta ya. Si era favorita, la baja también se sincroniza y no vuelve desde el otro aparato. */
function trashCard(id) {
  const item = findItem(id);
  if (!item) return;
  const snaps = matchingFavoriteKeys(id, item).map((key) => favorites[key]).filter(Boolean);
  if (snaps.length) forgetFavorite(id, item);
  const keys = buryItem(item);
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  if (!keys.length && !snaps.length) return;
  showToast("Borrada", () => {
    undeleteKeys(keys);
    for (const snap of snaps) restoreFavorite(snap);
    const back = window.scrollY;
    render();
    window.scrollTo(0, back);
  });
}

async function markCardRead(id, card, force = null) {
  const item = findItem(id);
  if (!item) return;
  const read = force === null ? !isReadItem(item) : force;
  if (read === isReadItem(item) && force !== null) return;
  setRead(item, read);
  for (const entry of readPool()) if (markKeys(entry).some((key) => markKeys(item).includes(key)) && !read) entry.read = false;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  paintReadTools();
  if (!isAdmin()) return;
  // Panel del titular: además se avisa al servidor como antes.
  if (Boolean(item.read) !== read) {
    item.read = read;
    if (read) { rememberMark(item, "r:"); forgetMark(item, "p:"); } else { forgetMark(item, "r:"); rememberMark(item, "p:"); }
    await api(`/api/items/${encodeURIComponent(id)}/read`, { method: "POST" }).catch(() => {});
  }
}

appEl.addEventListener("change", async (event) => {
  const box = event.target.closest(".mark-archive");
  if (!box) return;
  box.disabled = true;
  event.stopPropagation();
  await archiveById(box.dataset.id);
});

appEl.addEventListener("change", (event) => {
  if (event.target.id !== "priceSource") return;
  priceSourceChoice = PRICE_SOURCES.some((source) => source.id === event.target.value) ? event.target.value : "mapa";
  priceSource = effectivePriceSource();
  try { localStorage.setItem(PRICE_SOURCE_KEY, priceSourceChoice); } catch { /* queda en esta visita */ }
  touchView();
  render();
});

async function deleteArchivedById(id) {
  if (!isAdmin()) return;
  const item = (state.archive || []).find((it) => it.id === id);
  if (item) {
    remember(item, "alerta_ocultas");
    remember(item, "alerta_borradas");
    suppress(item);
    rememberMark(item, "x:");
  }
  const res = await api(`/api/archive/${encodeURIComponent(id)}/delete`, { method: "POST" });
  const data = await res.json();
  if (!data.ok) return;
  if (data.hidden) absorbHidden(data.hidden);
  state.archive = Array.isArray(data.archive) ? data.archive : (state.archive || []).filter((it) => it.id !== id);
  render();
}

appEl.addEventListener("click", (event) => {
  const stat = event.target.closest("[data-stat]");
  if (stat) {
    event.preventDefault();
    openStat = openStat === stat.dataset.stat ? null : stat.dataset.stat;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    appEl.querySelector(`[data-stat="${stat.dataset.stat}"]`)?.focus({ preventScroll: true });
    return;
  }
  const fav = event.target.closest("[data-fav]");
  if (fav) {
    event.preventDefault();
    const id = fav.dataset.fav;
    const item = findItem(id) || { id };
    const was = isFavorite(item);
    const existing = Object.keys(favorites).find((key) => key === id || favorites[key]?.key === itemKey(item));
    const snap = existing ? { ...favorites[existing] } : null;
    toggleFavorite(id);
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    showToast(was ? "Quitada de Favoritas" : "Guardada en Favoritas", () => {
      if (was && snap?.id && !findItem(snap.id)) restoreFavorite(snap);
      else toggleFavorite(id);
      paintFavBtn();
      const back = window.scrollY;
      render();
      window.scrollTo(0, back);
    });
    return;
  }
  const favDelete = event.target.closest("[data-fav-delete]");
  if (favDelete) {
    event.preventDefault();
    const id = favDelete.dataset.favDelete;
    const item = findItem(id);
    const existing = Object.keys(favorites).find((key) => key === id || (item && favorites[key]?.key === itemKey(item)));
    const snap = existing ? { ...favorites[existing] } : null;
    const snaps = existing ? [favorites[existing]].filter(Boolean) : [];
    if (snaps.length || (item && isFavorite(item))) forgetFavorite(id, item);
    const keys = buryItem(item || snap);
    paintFavBtn();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    showToast("Borrada", () => {
      for (const saved of snaps) restoreFavorite(saved);
      undeleteKeys(keys);
      paintFavBtn();
      const back = window.scrollY;
      render();
      window.scrollTo(0, back);
    });
    return;
  }
  const share = event.target.closest("[data-share]");
  if (share) {
    event.preventDefault();
    shareItem(share);
    return;
  }
  const groupBtn = event.target.closest("[data-aid-group]");
  if (groupBtn) {
    event.preventDefault();
    saveAidGroup(groupBtn.dataset.aidGroup);
    render();
    return;
  }
  const alertTypeBtn = event.target.closest("[data-alert-type]");
  if (alertTypeBtn) {
    event.preventDefault();
    const next = alertTypeBtn.dataset.alertType;
    alertType = next && next !== alertType ? next : "";
    render();
    revealBelowBanner(".alert-types");
    return;
  }
  const aidChip = event.target.closest("[data-aid-status]");
  if (aidChip) {
    event.preventDefault();
    saveAidStatus(aidChip.dataset.aidStatus);
    render();
    revealBelowBanner(".status-boxes");
    return;
  }
  const sectorChip = event.target.closest("[data-sector-chip]");
  if (sectorChip) {
    const id = sectorChip.dataset.sectorChip;
    if (!PESCA_ENABLED && id === "pesca") return;
    const now = currentSectors();
    saveChosenSectors(now.includes(id) ? now.filter((entry) => entry !== id) : [...now, id]);
    render();
    return;
  }
  const openPrefs = event.target.closest("[data-open-prefs]");
  if (openPrefs) {
    event.preventDefault();
    // v5.9: «zona» lleva a Ajustes › Mis preferencias › Zona y abre el desplegable que falta (comunidad o provincia).
    const level = openPrefs.dataset.openPrefs === "zona" ? (openPrefs.dataset.zoneLevel || (normalizePlace(prefs.place).ccaa.length ? "province" : "ccaa")) : "";
    if (level) openPlaceBoxes.add(level);
    setSheet(true, true);
    render();
    if (level) requestAnimationFrame(() => document.querySelector(`[data-place-box="${level}"]`)?.scrollIntoView({ block: "center" }));
    return;
  }
  const variosBtn = event.target.closest("[data-varios]");
  if (variosBtn) {
    event.preventDefault();
    const next = variosBtn.dataset.varios;
    if (next === "normativa" || next === "alertas") {
      active = "varios";
      variosPane = next;
      listStatus = null;
      render();
      window.scrollTo(0, 0);
    }
    return;
  }
  const go = event.target.closest("[data-goto]");
  if (go) {
    event.preventDefault();
    active = go.dataset.goto;
    listStatus = go.dataset.status || null;
    // v5.7: desde Inicio, los cuadros abren Ayudas con su estado; el cuadro de líneas PAC abre «Ayudas PAC».
    if (active === "pac") { active = "ayudas"; saveAidGroup("pac"); }
    if (active === "ayudas" && (listStatus === "abierta" || listStatus === "cierra_pronto")) { saveAidGroup("otras"); saveAidStatus(listStatus); }
    if (active === "ayudas" && listStatus === "pac") { saveAidGroup("pac"); saveAidStatus("abierta"); }
    if (active === "ayudas" && go.dataset.aidGroupGoto) saveAidGroup(go.dataset.aidGroupGoto);
    if (active === "ayudas") listStatus = null;
    render();
    window.scrollTo(0, 0);
  }
});

appEl.addEventListener("click", async (event) => {
  const trash = event.target.closest("[data-trash]");
  if (trash) {
    event.preventDefault();
    event.stopPropagation();
    trashCard(trash.dataset.trash);
    return;
  }
  const unread = event.target.closest("[data-unread]");
  if (unread) {
    event.preventDefault();
    event.stopPropagation();
    await markCardRead(unread.dataset.unread, null, false);
    return;
  }
  if (event.target.closest("[data-clear-read]")) {
    event.preventDefault();
    clearRead();
    return;
  }
  // Abrir el enlace oficial también la marca (sin parar el enlace).
  const npLink = event.target.closest(".np-news-item a[href]");
  if (npLink) {
    const row = npLink.closest(".np-news-item");
    if (row?.dataset.id) markCardRead(row.dataset.id, row, true);
    return;
  }
  const link = event.target.closest(".card a[href]");
  if (link && !link.matches(".whatsapp, [download]")) {
    const card = link.closest(".card");
    if (card?.dataset.id && active !== "archivadas") markCardRead(card.dataset.id, card, true);
    return;
  }
  if (event.target.closest("a, button, input, label, select, summary")) {
    const del = event.target.closest(".delete-archived");
    if (del) {
      event.preventDefault();
      del.disabled = true;
      await deleteArchivedById(del.dataset.id);
    }
    return;
  }
  const news = event.target.closest(".np-news-item");
  if (news?.dataset.id) {
    await markCardRead(news.dataset.id, news);
    return;
  }
  const card = event.target.closest(".card");
  if (!card?.dataset.id || active === "archivadas") return;
  await markCardRead(card.dataset.id, card);
});

function purgeReadOnClose() {
  if (!token) return;
  for (const item of state.items || []) {
    if (item.read) {
      remember(item, "alerta_ocultas");
      suppress(item);
    }
  }
  api("/api/purge-read", {
    method: "POST",
    body: "{}",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
  }).catch(() => {});
}

window.addEventListener("pagehide", purgeReadOnClose);

onlyTodayBtn?.addEventListener("click", () => {
  onlyToday = !onlyToday;
  onlyTodayBtn.classList.toggle("active", onlyToday);
  onlyTodayBtn.setAttribute("aria-pressed", onlyToday ? "true" : "false");
  render();
});
qEl?.addEventListener("input", render);
onlyNewEl?.addEventListener("change", render);
refreshBtn?.addEventListener("click", refresh);
clearReadBtn?.addEventListener("click", async () => {
  if (!isAdmin()) return;
  for (const item of (state.items || []).filter((entry) => entry.read)) {
    remember(item, "alerta_ocultas");
    suppress(item);
  }
  const res = await api("/api/purge-read", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const data = await res.json();
  if (data.hidden) absorbHidden(data.hidden);
  if (data.items) state.items = data.items;
  render();
});
readAllBtn?.addEventListener("click", async () => {
  if (!isAdmin()) return;
  const target = active === "archivadas" ? "archive" : "items";
  const batch = target === "archive" ? state.archive : state.items;
  for (const item of batch || []) {
    remember(item, "alerta_ocultas");
    suppress(item);
    if (target === "archive") {
      remember(item, "alerta_borradas");
      rememberMark(item, "x:");
    }
  }
  const res = await api("/api/delete-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target }),
  });
  const data = await res.json();
  if (data.hidden) absorbHidden(data.hidden);
  if (data.items) state.items = data.items;
  if (data.archive) state.archive = data.archive;
  render();
});

async function showAccess() {
  try {
    const res = await api("/api/access");
    const data = await res.json();
    const box = document.getElementById("mobileAccess");
    if (!box) return;
    if (data.internet) {
      box.innerHTML = `Enlace para el móvil, con Wi‑Fi o datos: <a href="${escapeHtml(data.internet)}">${escapeHtml(data.internet)}</a>. El ordenador tiene que estar encendido.`;
      return;
    }
    const urls = data.lan || [];
    box.textContent = urls.length
      ? `En la misma Wi‑Fi: ${urls.join(" · ")}`
      : "Se está preparando el enlace para usarla fuera de casa.";
  } catch { /* el acceso local no es imprescindible */ }
}

function freshCollect(iso) {
  const when = Date.parse(iso || "");
  return Number.isFinite(when) && Date.now() - when < 120000;
}

function watchCollect() {
  if (!state.collecting) return;
  setTimeout(() => {
    load().catch(() => {}).finally(() => watchCollect());
  }, 30000);
}

async function boot() {
  const stored = loadPrefs();
  prefs = stored.prefs;
  await loadSession();
  await load();
  if (isAdmin()) showAccess();
  // El asistente solo sale la primera vez en este dispositivo. Después se cambia en «Mis preferencias».
  if (!stored.saved) openWizard({ firstRun: true });
  watchCollect();
  if (isAdmin() && !state.collecting && !freshCollect(state.lastCollectAt)) await refresh();
  await startSync();
}

const STATUS_TEXT = {
  ok: "Última consulta correcta",
  error: "La última consulta falló",
  pendiente: "Activada, pendiente de la primera consulta",
  preparada: "Preparada, aún no se consulta",
  sin_canal: "Sin canal automático",
  precios: "Precios en «Hoy en el campo» (Fuente: Lonja de Salamanca)",
};

/**
 * v5.6 · Estado de las fuentes, discreto: una línea por fuente (nombre · N piezas · última lectura), letra pequeña
 * y gris, separadores finos; el error en rojo pequeño. Las preparadas, en un desplegable cerrado con su número.
 */
function sourceStatusList(sources) {
  const live = sources.filter((source) => source.status === "ok" || source.status === "error" || source.status === "pendiente");
  const prepared = sources.filter((source) => source.status === "preparada");
  const rows = live.map((source) => {
    const when = source.lastOkAt ? `Última lectura correcta: ${fmtStamp(source.lastOkAt)}` : "Sin lectura correcta guardada";
    const count = source.count != null ? `${source.count} ${source.count === 1 ? "pieza" : "piezas"} · ` : "";
    const err = source.status === "error" ? `<span class="src-err">${escapeHtml(source.error || "La última consulta falló")}</span> · ` : "";
    const note = source.note ? `<small class="src-note">${escapeHtml(source.note)}</small>` : "";
    return `<li><span class="src-name">${escapeHtml(source.name)}</span> <span class="src-meta">${err}${escapeHtml(count)}${escapeHtml(when)}</span>${note}</li>`;
  }).join("");
  const later = prepared.length
    ? `<details class="src-prepared"><summary>Preparadas, aún no consultadas (${prepared.length})</summary><ul>${prepared.map((source) => `<li>${escapeHtml(source.name)}</li>`).join("")}</ul></details>`
    : "";
  if (!rows && !later) return "";
  return `<section class="src-status" aria-label="Estado de las fuentes"><h3>Estado de las fuentes</h3>${rows ? `<ul>${rows}</ul>` : ""}${later}</section>`;
}

async function renderPlans() {
  document.title = "Planes · Alerta Agraria";
  const res = await fetch("/api/planes", { cache: "no-store" });
  const plans = await res.json().catch(() => ({}));
  appEl.innerHTML = `
    <article class="prose">
      <p class="eyebrow">Planes</p>
      <h2>Plan Gratis</h2>
      <p>La consulta de ayudas, PAC, resumen del día y fuentes es abierta.</p>
      <h2>Plan Pro</h2>
      <p>${escapeHtml(plans.upcoming || PRO_PLAN_COPY)}</p>
      <p class="account-note">Todavía no se contrata ni se cobra.</p>
    </article>`;
}

async function renderLegal() {
  const id = PATH.slice(1);
  appEl.innerHTML = `<p class="empty">Cargando…</p>`;
  const res = await fetch("/api/legal", { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  const page = data.pages && data.pages[id];
  if (!res.ok || !page) {
    appEl.innerHTML = `<p class="empty">Esta página no está.</p>`;
    return;
  }
  document.title = `${page.title} · Alerta Agraria`;
  const blocks = (page.blocks || [])
    .map((block) => {
      if (block.type === "ul") {
        return `<ul class="legal-list">${(block.items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
      }
      return `<p>${escapeHtml(block.text || "")}</p>`;
    })
    .join("");
  appEl.innerHTML = `<article class="prose"><p class="eyebrow">Información legal</p><h2>${escapeHtml(page.title)}</h2>${blocks}</article>`;
}

async function renderPublic() {
  document.body.classList.add("public-page");
  document.body.classList.remove("locked");
  const stored = loadPrefs();
  prefs = stored.prefs;
  await loadSession();
  if (PATH === "/quienes-somos") {
    document.title = "Quiénes somos · Alerta Agraria";
    appEl.innerHTML = `
      <article class="prose">
        <p class="eyebrow">Quiénes somos</p>
        <h2>Hecha por agricultores, para agricultores</h2>
        <p>Alerta Agraria está hecha por agricultores, para agricultores.</p>
        <p>Sirve para consultar en un mismo sitio las ayudas, la PAC y las novedades oficiales del campo, la ganadería y la pesca.</p>
      </article>`;
    return;
  }
  if (PATH === "/aviso-legal" || PATH === "/privacidad" || PATH === "/cookies") {
    await renderLegal();
    return;
  }
  if (PATH === "/planes") {
    await renderPlans();
    return;
  }
  if (PATH === "/herramientas") {
    document.title = "Herramientas oficiales · Alerta Agraria";
    appEl.innerHTML = `<p class="empty">Cargando herramientas…</p>`;
    appEl.innerHTML = toolsHtml(await ensureTools(), prefs?.place);
    return;
  }
  document.title = "Fuentes oficiales · Alerta Agraria";
  appEl.innerHTML = `<p class="empty">Cargando el listado de fuentes…</p>`;
  try {
    const res = await fetch("/api/fuentes", { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo leer el listado");
    const data = await res.json();
    const groups = (data.groups || [])
      .map((group) => {
        // v5.6: las preparadas (aún sin consultar) van solo en el desplegable de abajo.
        const sources = (data.sources || []).filter((source) => source.group === group.id && source.status !== "preparada");
        if (!sources.length) return "";
        const cards = sources
          .map((source) => {
            const when = source.lastOkAt ? fmtStamp(source.lastOkAt) : "Sin una consulta correcta registrada";
            const extra = source.note ? `<p>${escapeHtml(source.note)}</p>` : "";
            const fail = source.error ? `<p class="note">${escapeHtml(source.error)}</p>` : "";
            const reuse = source.reuse ? `<p class="reuse">${escapeHtml(source.reuse)}</p>` : "";
            return `
              <article class="source-card">
                <h3>${escapeHtml(source.name)}</h3>
                <p class="organism">${escapeHtml(source.organism || "")}</p>
                <p>${escapeHtml(source.covers || "")}</p>
                <p><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">Sitio oficial</a></p>
                <p class="status ${escapeHtml(source.status)}">${escapeHtml(STATUS_TEXT[source.status] || source.status)}${source.status === "ok" || source.lastOkAt ? `: ${escapeHtml(when)}` : ""}</p>
                ${extra}${fail}${reuse}
              </article>`;
          })
          .join("");
        return `<section class="source-group"><h2>${escapeHtml(group.title)}</h2><div class="source-cards">${cards}</div></section>`;
      })
      .join("");
    const refs = (data.references || []).filter((ref) => /^https?:\/\//i.test(String(ref.url || "")));
    const refCards = refs
      .map((ref) => `
              <article class="source-card">
                <h3>${escapeHtml(ref.name)}</h3>
                <p class="organism">${escapeHtml(ref.organism || "")}</p>
                <p>Se usa en: ${escapeHtml(ref.usedIn || "")}</p>
                <p><a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">Sitio oficial</a></p>
                <p class="status sin_canal">Fuente citada en la app</p>
              </article>`)
      .join("");
    const refGroup = refCards ? `<section class="source-group"><h2>Calendario PAC, precios y herramientas</h2><div class="source-cards">${refCards}</div></section>` : "";
    appEl.innerHTML = `
      <article class="prose">
        <p class="eyebrow">Fuentes consultadas</p>
        <h2>Fuentes oficiales</h2>
        <p>${escapeHtml(data.methodology || "")}</p>
        <p>Si un dato no viene en la publicación, no se enseña. Esta pantalla sale de la misma lista que usa la recogida automática y de los archivos del calendario PAC, los precios y las herramientas.</p>
      </article>
      ${sourceStatusList(data.sources || [])}
      ${groups || `<p class="empty">No hay fuentes en la configuración.</p>`}
      ${refGroup}`;
  } catch (error) {
    appEl.innerHTML = `<p class="empty">No se ha podido cargar el listado de fuentes. ${escapeHtml(error.message || "")}</p>`;
  }
}

const SYNC_CODE_KEY = "alerta_sync_codigo_v1";

function currentSyncCode() {
  try { return normalizeSyncCode(localStorage.getItem(SYNC_CODE_KEY) || ""); } catch { return ""; }
}
function rememberSyncCode(code) {
  try {
    if (code) localStorage.setItem(SYNC_CODE_KEY, code);
    else localStorage.removeItem(SYNC_CODE_KEY);
  } catch { /* sigue en memoria */ }
}
let archiveHints = null;
function ensureArchiveHints() {
  if (archiveHints || archiveHints === false) return;
  archiveHints = false;
  fetch("/api/archive", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      archiveHints = data ? (data.archive || data.items || []) : [];
      if (archiveHints.length) paintReadSettings();
    })
    .catch(() => { archiveHints = []; });
}

function knownSyncItems() {
  return catalogItems();
}

function earliestDeleted(marks) {
  let best = "";
  for (const key of marks) {
    const via = readStore.aliases?.[key];
    for (const candidate of [readStore.deleted?.[key], via && readStore.deleted?.[via]]) {
      if (candidate && Number.isFinite(Date.parse(candidate)) && (!best || String(candidate) < best)) best = candidate;
    }
  }
  return best;
}

/** Mete en el borrado sincronizado las bajas de todas las pestañas, también las guardadas con la clave antigua. */
function migrateLocalHides() {
  const keys = [];
  for (const name of ["alerta_ocultas", "alerta_suprimidas"]) {
    for (const key of readSet(name)) {
      if (readStore.restored?.[key] || readStore.gone?.[key]) continue;
      keys.push(key);
    }
  }
  for (const item of knownSyncItems()) {
    const marks = deletionKeys(item);
    const hidden = marks.some((key) => !readStore.restored?.[key] && !readStore.gone?.[key] && (readStore.deleted[key]
      || (readStore.aliases?.[key] && readStore.deleted[readStore.aliases[key]])
      || readSet("alerta_ocultas").has(key)
      || readSet("alerta_suprimidas").has(key)));
    if (hidden) {
      const at = earliestDeleted(marks);
      for (const key of marks) {
        if (readStore.restored?.[key] || readStore.gone?.[key]) continue;
        keys.push(at ? { key, at } : key);
      }
    }
  }
  const next = absorbHideKeys(readStore.deleted, keys);
  if (JSON.stringify(next) !== JSON.stringify(readStore.deleted)) {
    readStore.deleted = next;
    writeJson(READ_KEY, readStore, { silent: true });
  }
}

const VIEW_KEY = "alerta_vista_v1";
let viewStamp = "";
try { viewStamp = localStorage.getItem(VIEW_KEY) || ""; } catch { /* sin almacén */ }

function touchView() {
  viewStamp = new Date().toISOString();
  try { localStorage.setItem(VIEW_KEY, viewStamp); } catch { /* queda en esta visita */ }
  scheduleSync();
}

function localView() {
  return {
    sectors: currentSectors(),
    aidGroup: currentAidGroup(),
    aidStatus: currentAidStatus(),
    priceSource: priceSourceChoice || "",
    theme: savedTheme(),
    updatedAt: viewStamp || "",
  };
}

function applyView(view) {
  if (!view || typeof view !== "object") return;
  if (Array.isArray(view.sectors)) {
    chosenSectors = view.sectors.filter((id) => CHIP_SECTORS.some((sector) => sector.id === id) && (PESCA_ENABLED || id !== "pesca"));
    try { localStorage.setItem(SECTOR_CHIPS_KEY, JSON.stringify(chosenSectors)); } catch { /* sigue en memoria */ }
  }
  if (view.aidGroup === "pac" || view.aidGroup === "otras") {
    aidGroup = view.aidGroup;
    try { localStorage.setItem(AID_GROUP_KEY, aidGroup); } catch { /* sigue en memoria */ }
  }
  if (AID_STATUS_CHIPS.some((chip) => chip.id === view.aidStatus)) {
    aidStatusChip = view.aidStatus;
    try { localStorage.setItem(AID_STATUS_KEY, aidStatusChip); } catch { /* sigue en memoria */ }
  }
  if (typeof view.priceSource === "string") {
    priceSourceChoice = view.priceSource;
    try { localStorage.setItem(PRICE_SOURCE_KEY, priceSourceChoice); } catch { /* sigue en memoria */ }
    if (typeof priceSource !== "undefined") priceSource = effectivePriceSource();
  }
  if (view.theme === "light" || view.theme === "dark" || view.theme === "auto") paintTheme(view.theme, { silent: true });
  viewStamp = view.updatedAt || viewStamp;
  try { localStorage.setItem(VIEW_KEY, viewStamp); } catch { /* sigue en memoria */ }
}

function localSyncDoc() {
  readStore = pruneReadStore(readStore);
  migrateLocalHides();
  return {
    v: 1,
    read: readStore.read,
    unread: readStore.unread,
    deleted: readStore.deleted,
    deletedInfo: readStore.deletedInfo,
    gone: readStore.gone,
    restored: readStore.restored,
    aliases: readStore.aliases,
    favorites,
    favoriteRemoved,
    prefs,
    view: localView(),
  };
}
function applySyncDoc(doc) {
  const silent = { silent: true };
  readStore.read = doc.read || {};
  readStore.unread = doc.unread && typeof doc.unread === "object" ? doc.unread : {};
  readStore.deleted = doc.deleted || {};
  readStore.deletedInfo = doc.deletedInfo && typeof doc.deletedInfo === "object" ? doc.deletedInfo : {};
  readStore.gone = doc.gone && typeof doc.gone === "object" ? doc.gone : {};
  readStore.restored = doc.restored && typeof doc.restored === "object" ? doc.restored : {};
  readStore.aliases = doc.aliases && typeof doc.aliases === "object" ? doc.aliases : {};
  readStore = pruneReadStore(readStore);
  writeJson(READ_KEY, readStore, silent);
  favorites = doc.favorites && typeof doc.favorites === "object" ? doc.favorites : {};
  favoriteRemoved = doc.favoriteRemoved && typeof doc.favoriteRemoved === "object" ? doc.favoriteRemoved : {};
  writeJson(FAV_KEY, favorites, silent);
  writeJson(FAV_REMOVED_KEY, favoriteRemoved, silent);
  if (doc.prefs && Date.parse(doc.prefs.updatedAt) > Date.parse(prefs?.updatedAt || 0)) {
    savePrefs(doc.prefs, { keepTime: true, silent: true });
  }
  if (doc.view && Date.parse(doc.view.updatedAt) > Date.parse(viewStamp || 0)) applyView(doc.view);
  paintFavBtn();
  paintReadSettings();
  if (!QUIET.has(PATH)) render();
}
let syncState = "";
let syncLastOk = 0;
let syncArmed = false;
let syncWakeTimer = null;
let syncQueued = false;

function scheduleSync() {
  if (!syncReady || !currentSyncCode()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { pullPushSync().catch(() => {}); }, 1200);
}
function syncFetch(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  const method = String(options.method || "GET").toUpperCase();
  const target = method === "GET" ? `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}` : url;
  return fetch(target, { ...options, cache: "no-store", signal: ctrl.signal }).finally(() => clearTimeout(timer));
}
async function refreshSyncStatus() {
  try {
    const res = await syncFetch("/api/sync/status");
    if (res.status === 503) { syncAvailable = false; return; }
    if (!res.ok) { syncState = "error"; return; }
    syncAvailable = true;
  } catch {
    // Un corte no apaga la sección: solo un 503 real la deja en «no disponible».
    syncState = "error";
  }
}
function armSyncWake() {
  if (syncArmed) return;
  syncArmed = true;
  const wake = () => {
    clearTimeout(syncWakeTimer);
    syncWakeTimer = setTimeout(() => { wakeSync().catch(() => {}); }, 400);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake();
  });
  // Safari y la PWA del iPhone/iPad no disparan visibilitychange al volver a la app.
  window.addEventListener("pageshow", wake);
  window.addEventListener("focus", wake);
  document.addEventListener("resume", wake);
  setInterval(() => { wakeSync().catch(() => {}); }, 45000);
  setInterval(() => paintSyncPanel(), 30000);
}
async function wakeSync() {
  if (syncAvailable !== true) await refreshSyncStatus();
  if (syncAvailable === false) { paintSyncPanel(); return; }
  await pullPushSync();
}
async function pullPushSync() {
  const code = currentSyncCode();
  if (!syncReady || !code || syncAvailable === false) return;
  if (syncing) { syncQueued = true; return; }
  syncing = true;
  syncState = "busy";
  paintSyncPanel();
  try {
    const res = await syncFetch(`/api/sync/${encodeURIComponent(code)}`);
    if (res.status === 503) { syncAvailable = false; syncState = ""; return; }
    if (!res.ok) { syncState = "error"; return; }
    const data = await res.json();
    const remote = data.payload;
    let merged = mergeSync(localSyncDoc(), remote || {});
    // Un borrado durante la petición tiene que entrar en lo que se guarda.
    merged = mergeSync(localSyncDoc(), merged);
    applySyncDoc(merged);
    const put = await syncFetch(`/api/sync/${encodeURIComponent(code)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: merged, baseUpdatedAt: remote?.updatedAt || "" }),
    });
    if (put.status === 409) {
      const again = await put.json().catch(() => ({}));
      merged = mergeSync(localSyncDoc(), again.payload || {});
      applySyncDoc(merged);
      const retry = await syncFetch(`/api/sync/${encodeURIComponent(code)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: merged, baseUpdatedAt: again.payload?.updatedAt || "" }),
      });
      if (!retry.ok) { syncState = "error"; return; }
    } else if (put.status === 503) {
      syncAvailable = false;
      syncState = "";
      return;
    } else if (!put.ok) {
      syncState = "error";
      return;
    }
    syncAvailable = true;
    syncState = "ok";
    syncLastOk = Date.now();
  } catch {
    syncState = "error";
  } finally {
    syncing = false;
    paintSyncPanel();
    if (syncQueued) {
      syncQueued = false;
      pullPushSync().catch(() => {});
    }
  }
}
async function paintQr(text) {
  const box = document.getElementById("syncQr");
  if (!box) return;
  box.innerHTML = text ? await QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : "";
}
function syncStateLabel() {
  if (syncState === "error") return "Error al sincronizar";
  if (syncState === "busy") return "Sincronizando…";
  if (syncLastOk) return syncAgeText(syncLastOk, Date.now());
  if (currentSyncCode()) return "Aún no se ha sincronizado";
  return "";
}
function paintSyncPanel() {
  const off = document.querySelectorAll("[data-sync-off]");
  const on = document.querySelector("[data-sync-on]");
  if (!off.length || !on) return;
  const unavailable = syncAvailable === false;
  off.forEach((el) => { el.hidden = !unavailable; });
  on.hidden = unavailable;
  const code = currentSyncCode();
  const shown = document.querySelector("[data-sync-code]");
  if (shown) shown.textContent = code;
  const copy = document.querySelector("[data-sync-copy]");
  const stop = document.querySelector("[data-sync-stop]");
  if (copy) copy.hidden = !code;
  if (stop) stop.hidden = !code;
  const stateEl = document.getElementById("syncState");
  if (stateEl) stateEl.textContent = syncStateLabel();
  paintQr(unavailable ? "" : code).catch(() => {});
}
function syncMessage(text) {
  const el = document.getElementById("syncMsg");
  if (el) el.textContent = text || "";
}
async function syncNow() {
  await refreshSyncStatus();
  paintSyncPanel();
  if (syncAvailable === false) return;
  if (!currentSyncCode()) { syncMessage("Crea o introduce un código."); return; }
  await pullPushSync();
}
async function startSync() {
  syncReady = true;
  armSyncWake();
  await refreshSyncStatus();
  paintSyncPanel();
  if (currentSyncCode() && syncAvailable !== false) await pullPushSync();
}
document.getElementById("syncCreate")?.addEventListener("click", async () => {
  if (syncAvailable === false) { await refreshSyncStatus(); paintSyncPanel(); if (syncAvailable === false) return; }
  rememberSyncCode(createSyncCode());
  syncMessage("Código creado en este dispositivo. Escríbelo o escanéalo en los demás.");
  paintSyncPanel();
  await pullPushSync();
});
document.getElementById("syncCopy")?.addEventListener("click", async () => {
  const code = currentSyncCode();
  if (!code) return;
  try { await navigator.clipboard.writeText(code); syncMessage("Código copiado."); }
  catch { syncMessage(code); }
});
document.getElementById("syncStop")?.addEventListener("click", () => {
  rememberSyncCode("");
  syncMessage("Este dispositivo ya no se sincroniza. Los demás siguen con el código.");
  paintSyncPanel();
});
document.getElementById("syncJoin")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = normalizeSyncCode(document.getElementById("syncCodeInput")?.value || "");
  if (!code) { syncMessage("El código no es válido."); return; }
  rememberSyncCode(code);
  syncMessage("Uniendo este dispositivo…");
  paintSyncPanel();
  await pullPushSync();
  if (syncState === "error") syncMessage("Error al sincronizar");
  else if (syncAvailable !== false) syncMessage("Listo. Lo marcado, lo borrado y las favoritas quedan unidos.");
});
for (const id of ["syncNow", "syncRetry"]) {
  document.getElementById(id)?.addEventListener("click", () => { syncNow().catch(() => {}); });
}

if (PATH === "/admin") {
  const aviso = new URLSearchParams(location.search).get("aviso");
  if (aviso === "clave") showGateError("Clave incorrecta. Tiene que verse el símbolo #.");
} else if (QUIET.has(PATH)) {
  renderPublic().catch((error) => {
    appEl.innerHTML = `<p class="empty">No se pudo abrir la página. ${escapeHtml(error.message || "")}</p>`;
  });
} else {
  boot().catch((error) => {
    stampEl.textContent = `No se pudo cargar el panel: ${error.message}`;
  });
  setInterval(() => {
    if (document.body.classList.contains("locked")) return;
    load({ keepScroll: true }).catch(() => {});
  }, 30000);
}
