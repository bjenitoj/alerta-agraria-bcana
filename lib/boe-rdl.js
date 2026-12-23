import * as cheerio from "cheerio";
import { fetchText } from "./net.js";

/** Real Decreto-ley: norma ómnibus cuyo título a menudo no nombra el campo. */
export function isRealDecretoLey(title) {
  return /^\s*Real Decreto-ley\b/i.test(String(title || ""));
}

export function boeDocumentId(url) {
  const match = String(url || "").match(/\b(BOE-A-\d{4}-\d+)\b/i);
  return match ? match[1].toUpperCase() : null;
}

export function boeXmlUrl(url) {
  const id = boeDocumentId(url);
  return id ? `https://www.boe.es/diario_boe/xml.php?id=${id}` : null;
}

function stripMinisterio(text) {
  return String(text || "")
    .replace(/ministerio de agricultura,?\s*pesca y alimentaci[oó]n/gi, "MAPA")
    .replace(/\s+/g, " ")
    .trim();
}

/** Medida de agricultura o ganadería en el encabezado oficial. La pesca sola no cuenta. */
const AGRI_HEADING =
  /productores agrarios|explotaciones agrarias|gas[oó]leo agr[ií]cola|gas[oó]leo empleado en la agricultura|agricultura y ganader|materia agraria|sector agrario|\bagricultura\b|\bganader[ií]a\b|\bagrarios?\b|\bagr[ií]colas?\b/i;

function headingsOf(xml) {
  const $ = cheerio.load(String(xml || ""), { xmlMode: true });
  const out = [];
  $("p.articulo, p.capitulo_tit").each((_, el) => {
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text) out.push(text);
  });
  return out;
}

/**
 * Si el XML oficial tiene un artículo o capítulo de agricultura o ganadería,
 * devuelve ese encabezado literal. Si solo hay pesca, o no hay medida agraria, null.
 */
export function agrarianMeasureFromBoeXml(xml) {
  const headings = headingsOf(xml);
  const agri = headings.filter((heading) => AGRI_HEADING.test(stripMinisterio(heading)));
  if (!agri.length) return null;
  const preferred = agri.find((heading) => /\bayudas?\b/i.test(heading) && /agrari|agricultura|ganader/i.test(stripMinisterio(heading)));
  const summary = preferred || agri[0];
  return { summary };
}

/** Descarga el XML oficial. Si el BOE no responde, no se incluye el decreto. */
export async function inspectBoeRdl(url, { timeout = 12000 } = {}) {
  const xmlUrl = boeXmlUrl(url);
  if (!xmlUrl) return null;
  try {
    const { text } = await fetchText(xmlUrl, { timeout });
    return agrarianMeasureFromBoeXml(text);
  } catch {
    return null;
  }
}
