import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const dark = css.slice(css.indexOf("html.theme-dark:root:root {"));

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
function mix(fg, bg, alpha) {
  const left = parseInt(fg.slice(1), 16);
  const right = parseInt(bg.slice(1), 16);
  const channel = (shift) => Math.round(((left >> shift) & 255) * alpha + ((right >> shift) & 255) * (1 - alpha));
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, "0")).join("")}`;
}
function pick(name) {
  const found = dark.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(found, name);
  return found[1];
}

test("v7.5.4 el oscuro Verde nítido supera 4.5:1 y la marcada se distingue", () => {
  const pair = (ink, bg, label) => {
    const ratio = contrast(pick(ink), pick(bg));
    assert.ok(ratio >= 4.5, `${label}: ${ratio.toFixed(2)}`);
  };
  pair("--ink", "--bg", "texto sobre el fondo");
  pair("--ink", "--card", "texto sobre la tarjeta");
  pair("--muted", "--card", "secundario");
  pair("--green", "--card", "verde");
  pair("--link", "--card", "enlace");
  pair("--btn-ink", "--btn", "botón");
  pair("--ink", "--chip", "chip");
  pair("--read-ink", "--read-bg", "texto de la marcada");
  pair("--read-ink", "--read-block", "texto en el bloque marcado");
  pair("--read-btn-ink", "--read-btn", "botón de la marcada");
  pair("--label-ink", "--label-bg", "etiqueta Leída/Marcada");
  pair("--green-2", "--bg-2", "acento sobre la cabecera");
  assert.notEqual(pick("--read-bg"), pick("--card"));
  assert.equal(pick("--bg"), "#0e1012");
  assert.match(css, /content: "Leída\/Marcada"/);
  assert.match(css, /border: 2px solid var\(--stripe\)/);
  assert.match(css, /\.card\.read > \* \{ opacity: 0\.75; \}/);
  const faded = mix(pick("--read-ink"), pick("--read-bg"), 0.75);
  assert.ok(contrast(faded, pick("--read-bg")) >= 4.5, "texto atenuado");
  const color = css.slice(css.indexOf("html.theme-dark.marcada-color:root:root"));
  const colorOf = (name) => {
    const found = color.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(found, name);
    return found[1];
  };
  for (const [ink, bg, label] of [
    ["--read-ink", "--read-bg", "color texto"],
    ["--read-btn-ink", "--read-btn", "color botón"],
    ["--label-ink", "--label-bg", "color etiqueta"],
  ]) {
    const ratio = contrast(colorOf(ink), colorOf(bg));
    assert.ok(ratio >= 4.5, `${label}: ${ratio.toFixed(2)}`);
  }
  assert.notEqual(colorOf("--read-bg"), pick("--card"));
  assert.match(css, /border-left: 6px solid var\(--stripe\)/);
  assert.match(html, /get\("marcada"\) === "color"/);
  assert.doesNotMatch(css, /theme-var-|variante-b|variante-c/);
  assert.doesNotMatch(appJs, /previewVariant|theme-var-/);
  assert.doesNotMatch(html, /URLSearchParams\(location\.search\)\.get\("tema"\)/);
  assert.match(html, /app\.js\?v=86/);
  assert.match(css, /:root:root:root \{ color-scheme: light/);
});
