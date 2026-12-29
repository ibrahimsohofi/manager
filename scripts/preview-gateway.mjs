// Same preview gateway: one preview port, three apps, one switch.
//
// The Same preview exposes a single port (5173), while products_manager, sales_manager and
// finance_manager are three separate Vite apps. This small reverse proxy listens on the preview
// port, forwards every request (HTTP + the Vite HMR websocket) to the selected app, and adds a
// "Produits / Ventes / Finances" pill to its pages so the preview can switch between the three.
// The choice is kept in a cookie (`same_preview_app`).
//
// Started by the root `bun run dev` next to the three UIs (5183 products, 5184 sales, 5185 finance)
// and the three APIs (5000 products, 3001 sales, 3002 finance). The apps themselves are unchanged:
// on the shop network they keep their own ports (launcher, `bun run dev:all`).

import http from "node:http";
import net from "node:net";

// Same sets PORT to the port its preview forwards (3000 in the current sandbox); on a shop
// machine neither variable is set and the gateway keeps its documented 5173.
const PORT = Number(process.env.PREVIEW_GATEWAY_PORT || process.env.PORT) || 5173;
const UPSTREAM_HOST = "127.0.0.1";

const APPS = {
  // Launcher first: the preview opens on the entry page (admin login -> the three apps).
  launcher: {
    port: Number(process.env.LAUNCHER_UI_PORT) || 5186,
    label: "Accueil",
    title: "launcher",
  },
  products: {
    port: Number(process.env.PRODUCTS_UI_PORT) || 5183,
    label: "Produits",
    title: "products_manager",
  },
  sales: {
    port: Number(process.env.SALES_UI_PORT) || 5184,
    label: "Ventes",
    title: "sales_manager",
  },
  finance: {
    port: Number(process.env.FINANCE_UI_PORT) || 5185,
    label: "Finances",
    title: "finance_manager",
  },
};
const DEFAULT_APP = "launcher";
const COOKIE = "same_preview_app";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

// Dev servers can take a few seconds to boot: retry the connect instead of failing at once.
const RETRY_DELAY_MS = 250;
const RETRY_WINDOW_MS = 20000;

const isApp = (value) => Object.prototype.hasOwnProperty.call(APPS, value);

const readCookie = (header, name) => {
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
};

const appFromRequest = (req) => {
  const value = readCookie(req.headers.cookie, COOKIE);
  return isApp(value) ? value : DEFAULT_APP;
};

/* ---------------------------------------------------------------- switcher pill -- */

// Shown on every page of the three apps. Plain links: switching sets the cookie and reloads the
// selected app at its home page (the apps have different routes).
const switcherHtml = (active) => {
  const links = Object.entries(APPS)
    .map(
      ([id, app]) =>
        `<a href="/__switch/${id}"${id === active ? ' aria-current="page"' : ""}>${app.label}</a>`,
    )
    .join("");
  return `<div id="same-preview-switch" data-app="${active}"><span class="same-preview-label">Aperçu</span>${links}</div>
<style>
  #same-preview-switch {
    position: fixed; inset-inline-end: 16px; inset-block-end: 16px; z-index: 2147483000;
    display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 999px;
    background: #07294d; color: #fff;
    font: 600 12px/1 "Schibsted Grotesk", system-ui, -apple-system, "Segoe UI", sans-serif;
    box-shadow: 0 12px 30px -10px rgba(3, 20, 42, 0.65), 0 2px 6px rgba(3, 20, 42, 0.35);
  }
  #same-preview-switch .same-preview-label {
    padding: 0 8px 0 10px; color: #9db4cf; font-weight: 500; font-size: 10px;
    letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap;
  }
  #same-preview-switch a {
    display: inline-flex; align-items: center; padding: 7px 12px; border-radius: 999px;
    color: #dbe6f3; text-decoration: none; white-space: nowrap;
    transition: background-color 0.15s ease, color 0.15s ease;
  }
  #same-preview-switch a:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
  #same-preview-switch a[aria-current="page"] { background: #f76b03; color: #fff; }
  #same-preview-switch a:focus-visible { outline: 2px solid #f76b03; outline-offset: 2px; }
  @media print { #same-preview-switch { display: none !important; } }
</style>`;
};

const injectSwitcher = (html, active) => {
  const markup = switcherHtml(active);
  const closing = html.search(/<\/body\s*>/i);
  if (closing === -1) return html + markup;
  return `${html.slice(0, closing)}${markup}${html.slice(closing)}`;
};

/* ------------------------------------------------------------------- proxying -- */

const sendStartingPage = (res, app) => {
  if (res.headersSent) return res.destroy();
  const title = APPS[app].title;
  res.writeHead(503, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": "1",
  });
  res.end(`<!doctype html><html lang="fr"><meta charset="utf-8" />
<meta http-equiv="refresh" content="1" />
<title>${title} — démarrage…</title>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f9;color:#07294d;font:600 15px system-ui,sans-serif">
  Démarrage de ${title}…
</body>`);
};

const proxyHttp = (req, res, app, deadline) => {
  const upstream = http.request({
    host: UPSTREAM_HOST,
    port: APPS[app].port,
    method: req.method,
    path: req.url,
    headers: req.headers,
  });

  let retry;
  const retryLater = (error) => {
    // Only GET / HEAD are safe to retry: a request body cannot be replayed (streamed)
    const retryable =
      (req.method === "GET" || req.method === "HEAD") &&
      (error.code === "ECONNREFUSED" || error.code === "ECONNRESET" || error.code === "EPIPE") &&
      Date.now() < deadline;
    if (retryable) {
      retry = setTimeout(() => proxyHttp(req, res, app, deadline), RETRY_DELAY_MS);
      return true;
    }
    return false;
  };

  upstream.on("error", (error) => {
    if (retryLater(error)) return;
    console.error(`[preview] ${app} (${APPS[app].port}): ${error.message}`);
    sendStartingPage(res, app);
  });

  req.on("aborted", () => {
    clearTimeout(retry);
    upstream.destroy();
  });
  res.on("close", () => {
    if (!res.writableEnded) {
      clearTimeout(retry);
      upstream.destroy();
    }
  });

  upstream.on("response", (upstreamRes) => {
    const contentType = String(upstreamRes.headers["content-type"] || "");
    const isHtml = contentType.includes("text/html");
    const injectable =
      isHtml && req.method === "GET" && !upstreamRes.headers["content-encoding"];

    if (!injectable) {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
      return;
    }

    const chunks = [];
    upstreamRes.on("data", (chunk) => chunks.push(chunk));
    upstreamRes.on("end", () => {
      const html = injectSwitcher(Buffer.concat(chunks).toString("utf8"), app);
      const body = Buffer.from(html, "utf8");
      const headers = { ...upstreamRes.headers };
      delete headers["content-encoding"];
      delete headers["transfer-encoding"];
      headers["content-length"] = String(body.length);
      res.writeHead(upstreamRes.statusCode || 200, headers);
      res.end(body);
    });
    upstreamRes.on("error", () => {
      if (!res.headersSent) sendStartingPage(res, app);
      else res.destroy();
    });
  });

  req.pipe(upstream);
};

/* ------------------------------------------------------------------------ server -- */

const server = http.createServer((req, res) => {
  // /__switch/<app>: remember the choice, then open that app (home page, or ?to=/path for
  // a deep link, e.g. /__switch/sales?to=/customers/12)
  const switchMatch = /^\/__switch\/([a-z]+)(?:\?.*)?$/.exec(req.url || "");
  if (switchMatch) {
    const target = switchMatch[1];
    if (!isApp(target)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Unknown app");
      return;
    }
    const asked = new URL(req.url || "/", "http://localhost").searchParams.get("to") || "";
    // Only in-app paths (a single leading slash), never an external URL
    const location = asked.startsWith("/") && !asked.startsWith("//") ? asked : "/";
    const isHttps = String(req.headers?.["x-forwarded-proto"] || "").includes("https");
    const cookieAttrs = isHttps
      ? `Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=None; Secure`
      : `Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
    res.writeHead(302, {
      Location: location,
      "Set-Cookie": `${COOKIE}=${target}; ${cookieAttrs}`,
      "Cache-Control": "no-store",
    });
    res.end();
    return;
  }

  proxyHttp(req, res, appFromRequest(req), Date.now() + RETRY_WINDOW_MS);
});

// Vite HMR websocket (+ any other upgrade): forward the raw connection to the selected app
server.on("upgrade", (req, socket, head) => {
  const app = appFromRequest(req);
  const upstream = net.connect(APPS[app].port, UPSTREAM_HOST, () => {
    let raw = `${req.method} ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    }
    raw += "\r\n";
    upstream.write(raw);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on("error", close);
  socket.on("error", close);
});

server.on("clientError", (_error, socket) => socket.destroy());

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Preview gateway on http://localhost:${PORT}`);
  for (const [id, app] of Object.entries(APPS)) {
    console.log(`  /__switch/${id.padEnd(9)} -> ${app.title} (:${app.port})`);
  }
});
