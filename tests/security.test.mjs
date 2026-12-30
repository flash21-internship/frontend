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

test("nginx.conf active directives pin ARTEX Defense Playbook edge protections with valid PCRE2 escaping", () => {
  const nginxRaw = fs.readFileSync(path.join(ROOT, "nginx.conf"), "utf8");
  const nginx = nginxRaw
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");

  assert.match(nginx, /server_tokens\s+off;/, "must suppress Nginx version banner");
  assert.match(nginx, /http2_max_concurrent_streams\s+16;/, "must cap HTTP/2 concurrent streams");
  assert.match(nginx, /log_format\s+artex_combined/, "must define structured access log format");
  assert.match(nginx, /\[\$time_local\]/, "access log must use $time_local for artex_log_hunter.py Combined format compatibility");
  assert.match(nginx, /x_p="\$http_x_p"/, "access log must capture X-P header");
  assert.match(nginx, /proxy_hide_header\s+X-Powered-By;/, "must strip upstream X-Powered-By");
  assert.match(nginx, /proxy_hide_header\s+Server;/, "must strip upstream Server header");

  // PCRE2 double-quoted backslash escaping guard (\\\\) instead of broken \\)
  assert.match(
    nginx,
    /%255c\|\\\\\\\\\)/,
    "traversal regex in double-quoted Nginx string must escape backslash as \\\\\\\\"
  );

  // Content-Length, CL+TE dual smuggling, and obfuscated Transfer-Encoding guards
  assert.match(nginx, /\$http_content_length\s*!~\s*"\^\[0-9\]\*\$"/, "must reject non-numeric Content-Length");
  assert.match(nginx, /if\s*\(\$cl_te\s*=\s*"CT"\)/, "must reject dual CL+TE requests with 400");
  assert.match(nginx, /if\s*\(\$bad_te\s*=\s*1\)/, "must reject obfuscated Transfer-Encoding");

  // Negative pagination query guard
  assert.match(nginx, /\(limit\|offset\|days\)=-/i, "must reject negative limit/offset/days queries");

  // Strict Content-Type charset allowlist & unexpected/duplicate parameter rejection
  assert.match(
    nginx,
    /charset\\s\*=\\s\*\(\?!\(utf-\?8\|us-ascii\|ascii\)/,
    "must enforce strict UTF-8/ASCII charset allowlist"
  );
  assert.match(
    nginx,
    /;\\s\*\(\?!\(charset\|boundary\|version\)\\s\*=\)/,
    "must reject unexpected Content-Type parameters (content_type_extra_param)"
  );

  // ARTEX markers, webshell markers, NemesIIS X-P header, and token-bounded leet-folded UA guard
  assert.match(nginx, /\$http_x_p\s*!=\s*""/, "must block NemesIIS X-P header");
  assert.match(nginx, /artex_test_/, "must block ARTEX string markers");
  assert.match(nginx, /inject_memshell\\\.aspx/, "must block inject_memshell.aspx marker");
  assert.match(nginx, /\/w\[0-9a-f\]\{8\}\\\.aspx/, "must block /w[0-9a-f]{8}.aspx webshell marker");
  assert.match(nginx, /\[a4\]\\\.\?r\\\.\?t\\\.\?\[e3\]\\\.\?x/, "must block leet/dot-obfuscated ARTEX UAs with token boundary");
  assert.match(nginx, /cyb\[e3\]rstr\[i1\]k\[e3\]\[a4\]\[i1\]/, "must block leet-folded CyberStrikeAI UAs");
  assert.match(nginx, /artexeatlasbot/i, "must suppress benign ArtexeAtlasBot UA");
  assert.match(nginx, /artexNullAction9191/, "must trap ARTEX decoy probe paths");
  assert.match(nginx, /config\\\.json/, "must trap /config.json secret probe");

  // Public API docs, source maps, non-SPA probe extensions, metrics & debug blocking
  assert.match(nginx, /\\\.\(map\|php\|asp\|aspx\|jsp\|cgi\|sql\|bak/, "must block .map and non-SPA scanner probe extensions with 404");
  assert.match(nginx, /openapi\\\.json/, "must block public OpenAPI discovery at edge");
  assert.match(nginx, /api\/docs/, "must block FastAPI /api/docs at public edge");
  assert.match(nginx, /metrics/, "must block /metrics discovery at public edge");

  // SSE /events proxy hygiene & Cache-Control deduplication
  assert.match(nginx, /location\s+~\s+\^\/\(api\/\)\?events\(\/\|\$\)/, "must protect both /events and /api/events");
  assert.match(nginx, /proxy_http_version\s+1\.1;/, "SSE proxy must use HTTP/1.1");
  assert.match(nginx, /proxy_hide_header\s+Cache-Control;/, "must deduplicate upstream Cache-Control on no-store routes");

  // Deterministic JSON errors & Retry-After >= 120s on both 403 and 429
  assert.match(nginx, /location\s+@artex_bad_request/, "must return deterministic JSON for 400");
  assert.match(nginx, /location\s+@artex_forbidden[\s\S]*?Retry-After\s+3600/, "403 must include Retry-After 3600");
  assert.match(nginx, /location\s+@artex_unsupported_media/, "must return deterministic JSON for 415");
  assert.match(nginx, /location\s+@artex_rate_limited[\s\S]*?Retry-After\s+3600/, "429 must include Retry-After 3600");
  assert.match(nginx, /Cache-Control\s+"no-store"/, "auth/admin routes must set Cache-Control: no-store");
  assert.match(nginx, /X-Content-Type-Options\s+"nosniff"/, "must set nosniff");
  assert.match(nginx, /X-Frame-Options\s+"DENY"/, "must set X-Frame-Options DENY");

  const cspMatch = nginx.match(/Content-Security-Policy\s+"([^"]+)"/);
  assert.ok(cspMatch, "must define production Content-Security-Policy");
  assert.match(cspMatch[1], /object-src\s+'none'/, "CSP must disallow object-src");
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

test("SPA source avoids unsafe sinks, enforces safe external links, and keeps CSRF out of Web Storage", () => {
  const srcFiles = walkFiles(path.join(ROOT, "src")).filter((f) => /\.(js|jsx)$/.test(f));
  assert.ok(srcFiles.length > 0, "src/ should contain JS/JSX files");

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.doesNotMatch(content, /dangerouslySetInnerHTML/, `${rel} must not use dangerouslySetInnerHTML`);
    assert.doesNotMatch(content, /\beval\s*\(/, `${rel} must not use eval()`);
    assert.doesNotMatch(content, /localStorage\.setItem/, `${rel} must not persist sensitive tokens in localStorage`);
    assert.doesNotMatch(content, /sessionStorage\.setItem/, `${rel} must not persist sensitive tokens in sessionStorage`);

    const blankLinks = content.match(/<a\b[^>]*target=["']_blank["'][^>]*>/g) || [];
    for (const tag of blankLinks) {
      assert.match(tag, /rel=["'][^"']*noopener[^"']*noreferrer[^"']*["']/, `${rel} target=_blank must include rel="noopener noreferrer"`);
    }
  }
});
