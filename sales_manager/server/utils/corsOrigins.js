// CORS from the environment (ROADMAP Phase 5 "Restrict CORS").
// CORS_ORIGINS = comma-separated origins, e.g.
//   CORS_ORIGINS=http://localhost:5174,http://192.168.1.20:5174
// Unset, empty or "*" = every origin allowed (previous behaviour: tills on the LAN keep working).
// Requests without an Origin header (same-origin GET, curl, server-to-server calls such as
// finance API -> sales API) are never blocked; CORS only matters to browsers.

// -> { any: boolean, origins: string[], invalid: string[] }
export const parseCorsOrigins = (raw) => {
  const text = String(raw ?? '').trim();
  const origins = [];
  const invalid = [];
  if (!text || text === '*') return { any: true, origins, invalid };
  for (const part of text.split(',')) {
    const value = part.trim();
    if (!value) continue;
    if (value === '*') return { any: true, origins: [], invalid: [] };
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
      if (!origins.includes(url.origin)) origins.push(url.origin);
    } catch {
      invalid.push(value);
    }
  }
  // Only typos: behave as unset rather than locking every till out (a warning is logged).
  return { any: origins.length === 0, origins, invalid };
};

// Options for the `cors` middleware. `extra` = methods, allowedHeaders, ...
export const buildCorsOptions = (raw, { logger = console, label = 'API', ...extra } = {}) => {
  const { any, origins, invalid } = parseCorsOrigins(raw);
  for (const value of invalid) {
    logger.warn(`[${label}] CORS_ORIGINS: "${value}" ignored (expected an origin like http://localhost:5174)`);
  }
  if (any) {
    logger.log(`[${label}] CORS: all origins allowed (set CORS_ORIGINS to restrict)`);
    return { ...extra, origin: '*' };
  }
  logger.log(`[${label}] CORS: ${origins.join(', ')}`);
  const warned = new Set();
  return {
    ...extra,
    origin(origin, callback) {
      if (!origin || origins.includes(origin)) return callback(null, true);
      if (!warned.has(origin)) {
        warned.add(origin);
        logger.warn(`[${label}] CORS: blocked ${origin} - add it to CORS_ORIGINS if this page is yours`);
      }
      return callback(null, false);
    },
  };
};
