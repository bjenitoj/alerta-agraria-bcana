import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

function lin(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
function contrast(a, b) {
  const hi = Math.max(lum(a), lum(b));
  const lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}
function block(marker, next) {
  const start = css.indexOf(marker);
  const end = next ? css.indexOf(next) : css.length;
  assert.ok(start > 0 && end > start, marker);
  return css.slice(start, end);
}
function pick(source, name) {
  const found = source.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(found, name);
  return found[1];
}

test("las tres variantes de oscuro superan 4.5:1 y la marcada es otra pieza", () => {
  const variants = [
    ["A Verde nítido", "variante-a", "variante-b"],
    ["B Alto contraste", "variante-b", "variante-c"],
    ["C Suave cálido", "variante-c", "html.theme-var-a.theme-dark .card.read,"],
  ];
  for (const [name, marker, next] of variants) {
    const source = block(marker, next);
    const pair = (ink, bg, label) => {
      const ratio = contrast(pick(source, ink), pick(source, bg));
      assert.ok(ratio >= 4.5, `${name} ${label}: ${ratio.toFixed(2)}`);
    };
    pair("--ink", "--bg", "texto sobre el fondo");
    pair("--ink", "--card", "texto sobre la tarjeta");
    pair("--muted", "--card", "secundario");
    pair("--green", "--card", "verde");
    pair("--link", "--card", "enlace");
    pair("--btn-ink", "--btn", "botón");
    pair("--ink", "--chip", "chip");
    pair("--green-2", "--bg-2", "acento sobre la cabecera");
    pair("--read-ink", "--read-bg", "texto de la marcada");
    pair("--read-ink", "--read-block", "texto en el bloque marcado");
    pair("--read-btn-ink", "--read-btn", "botón de la marcada");
    pair("--label-ink", "--label-bg", "etiqueta Leída/Marcada");
    assert.notEqual(pick(source, "--read-bg"), pick(source, "--card"), `${name}: la marcada no puede usar el fondo de la normal`);
  }
  assert.match(css, /content: "Leída\/Marcada"/);
  assert.match(css, /border-left: 8px solid var\(--stripe\)/);
});

test("?tema=a|b|c enseña la variante sin guardar ni cambiar el claro", () => {
  assert.match(html, /preview === "a" \|\| preview === "b" \|\| preview === "c"/);
  assert.match(html, /theme-var-" \+ preview/);
  const paint = appJs.slice(appJs.indexOf("function paintTheme"), appJs.indexOf("async function archiveById"));
  const previewAt = paint.indexOf("if (preview)");
  const saveAt = paint.indexOf('localStorage.setItem("alerta_theme", theme)');
  assert.ok(previewAt > 0 && saveAt > previewAt);
  assert.match(paint.slice(0, saveAt), /return;/);
  assert.match(css, /:root:root:root \{ color-scheme: light/);
  assert.match(css, /html\.theme-dark:root:root \{[^}]*--bg: #101812/);
});
