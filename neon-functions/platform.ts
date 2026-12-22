import { attachDatabasePool } from "@neon/functions";
import crypto from "crypto";
import { Pool } from "pg";

// Module-scope pool reused across requests on the same Neon Function isolate.
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
  : null;

if (pool) {
  attachDatabasePool(pool);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function isAuthorizedBearer(request: Request, expectedSecret: string | undefined): boolean {
  if (!expectedSecret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) return false;
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedSecret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      if (!pool) {
        return jsonResponse(
          {
            ok: false,
            service: "learnsphere-neon-function",
            error: "DATABASE_URL is not injected on this branch",
          },
          503
        );
      }

      try {
        await pool.query("SELECT 1");
        return jsonResponse({
          ok: true,
          service: "learnsphere-neon-function",
          branch: process.env.NEON_BRANCH ?? null,
          dbConnected: true,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            service: "learnsphere-neon-function",
            dbConnected: false,
            error: err instanceof Error ? err.message : "Database ping failed",
          },
          503
        );
      }
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      if (!isAuthorizedBearer(request, process.env.NEON_FUNCTION_SHARED_SECRET)) {
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      if (!pool) {
        return jsonResponse({ error: "DATABASE_URL is not configured" }, 503);
      }

      const [tenantsRes, coursesRes, usersRes] = await Promise.all([
        pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM tenants"),
        pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM courses"),
        pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM users"),
      ]);

      return jsonResponse({
        ok: true,
        service: "learnsphere-neon-function",
        branch: process.env.NEON_BRANCH ?? null,
        counts: {
          tenants: Number(tenantsRes.rows[0]?.count ?? 0),
          courses: Number(coursesRes.rows[0]?.count ?? 0),
          users: Number(usersRes.rows[0]?.count ?? 0),
        },
        timestamp: new Date().toISOString(),
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};
