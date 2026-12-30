import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

test("nginx.conf implements ARTEX Defense Playbook edge protections", () => {
  const nginx = fs.readFileSync(path.join(ROOT, "nginx.conf"), "utf8");

  assert.match(nginx, /server_tokens\s+off;/, "must suppress Nginx version banner");
  assert.match(nginx, /http2_max_concurrent_streams\s+16;/, "must cap HTTP/2 concurrent streams");
  assert.match(nginx, /%252e/, "must block double-encoded path traversal");
  assert.match(nginx, /ibm037/i, "must block WAF-evasion charset smuggling");
  assert.match(nginx, /\$http_x_p\s*!=\s*""/, "must block NemesIIS X-P header");
  assert.match(nginx, /artex_test_/, "must block ARTEX string markers");
  assert.match(nginx, /artexNullAction9191/, "must trap ARTEX decoy probe paths");
  assert.match(nginx, /\\\.map\$/, "must block public .map source maps");
  assert.match(nginx, /openapi\\\.json/, "must block public OpenAPI discovery at edge");
  assert.match(nginx, /Retry-After\s+3600/, "429 must include Retry-After >= 120s");
  assert.match(nginx, /Cache-Control\s+"no-store"/, "auth/admin routes must set Cache-Control: no-store");
  assert.match(nginx, /X-Content-Type-Options\s+"nosniff"/, "must set nosniff");
  assert.match(nginx, /X-Frame-Options\s+"DENY"/, "must set X-Frame-Options DENY");

  const cspMatch = nginx.match(/Content-Security-Policy\s+"([^"]+)"/);
  assert.ok(cspMatch, "must define production Content-Security-Policy");
  const scriptSrcMatch = cspMatch[1].match(/script-src\s+([^;]+)/);
  assert.ok(scriptSrcMatch, "CSP must include script-src");
  assert.doesNotMatch(scriptSrcMatch[1], /unsafe-inline/, "CSP script-src must omit unsafe-inline");
  assert.doesNotMatch(scriptSrcMatch[1], /unsafe-eval/, "CSP script-src must omit unsafe-eval");
});

test("vite.config.js disables production source maps and dist/ has no .map files", () => {
  const viteCfg = fs.readFileSync(path.join(ROOT, "vite.config.js"), "utf8");
  assert.match(viteCfg, /sourcemap\s*:\s*false/, "vite.config.js must disable sourcemaps");

  const distFiles = walkFiles(path.join(ROOT, "dist"));
  assert.ok(distFiles.length > 0, "dist/ should exist after npm run build");
  const mapFiles = distFiles.filter((f) => f.endsWith(".map"));
  assert.equal(mapFiles.length, 0, `unexpected source maps in dist/: ${mapFiles.join(", ")}`);
});

test("SPA source avoids unsafe sinks and never persists CSRF tokens in Web Storage", () => {
  const srcFiles = walkFiles(path.join(ROOT, "src")).filter((f) => /\.(js|jsx)$/.test(f));
  assert.ok(srcFiles.length > 0, "src/ should contain JS/JSX files");

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.doesNotMatch(content, /dangerouslySetInnerHTML/, `${rel} must not use dangerouslySetInnerHTML`);
    assert.doesNotMatch(content, /\beval\s*\(/, `${rel} must not use eval()`);
    assert.doesNotMatch(content, /localStorage\.setItem/, `${rel} must not persist sensitive tokens in localStorage`);
    assert.doesNotMatch(content, /sessionStorage\.setItem/, `${rel} must not persist sensitive tokens in sessionStorage`);
  }
});
