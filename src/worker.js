const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders() });
      try {
        if (url.pathname === "/api/health") return json({ ok: true, service: "hospital-smart-assistant" });
        if (!env.DB) return json({ error: "قاعدة البيانات غير مربوطة بعد." }, 503);

        if (url.pathname === "/api/departments" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            "SELECT id, name, description, image_url FROM departments WHERE is_active=1 ORDER BY name"
          ).all();
          return json(results);
        }
        if (url.pathname === "/api/clinics" && request.method === "GET") {
          const { results } = await env.DB.prepare(`
            SELECT c.id, c.name, c.room_number, c.clinic_number, c.route_description,
                   c.route_image_url, d.name AS department_name
            FROM clinics c LEFT JOIN departments d ON d.id=c.department_id
            WHERE c.is_active=1 ORDER BY d.name, c.name
          `).all();
          return json(results);
        }
        if (url.pathname === "/api/doctors" && request.method === "GET") {
          const { results } = await env.DB.prepare(`
            SELECT x.id, x.name, x.specialty, x.schedule, x.days_off,
                   c.name AS clinic_name, d.name AS department_name
            FROM doctors x JOIN clinics c ON c.id=x.clinic_id
            LEFT JOIN departments d ON d.id=c.department_id
            WHERE x.is_active=1 ORDER BY x.name
          `).all();
          return json(results);
        }
        if (url.pathname === "/api/qr" && request.method === "GET") {
          const code = url.searchParams.get("code");
          if (!code) return json({ error: "رمز QR مطلوب." }, 400);
          const point = await env.DB.prepare(
            "SELECT code, label, floor, description FROM qr_locations WHERE code=? AND is_active=1"
          ).bind(code).first();
          return point ? json(point) : json({ error: "نقطة QR غير معروفة." }, 404);
        }
        return json({ error: "المسار غير موجود." }, 404);
      } catch (error) {
        return json({ error: "حدث خطأ في الخادم.", detail: error.message }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};

function corsHeaders() {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type"
  };
}
