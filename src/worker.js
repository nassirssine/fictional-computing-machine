const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const entities = {
  departments: { table:"departments", fields:["name","description","image_url"] },
  clinics: { table:"clinics", fields:["department_id","name","clinic_number","floor","route_description","route_image_url"] },
  doctors: { table:"doctors", fields:["clinic_id","name","specialty","schedule","days_off","image_url"] }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (request.method === "OPTIONS") return new Response(null,{headers:corsHeaders()});
    try {
      if (url.pathname === "/api/health") return json({ok:true,service:"hospital-smart-assistant"});
      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN)
          return json({error:"رمز الإدارة غير صحيح."},401);
        return json({ok:true});
      }
      if (!env.DB) return json({error:"قاعدة البيانات غير مربوطة بعد."},503);
      const route = url.pathname.split("/").filter(Boolean);
      if (route[1] === "qr" && request.method === "GET" && url.searchParams.has("code")) {
        const code=url.searchParams.get("code");
        const point=await env.DB.prepare("SELECT code,label,floor,description FROM qr_locations WHERE code=? AND is_active=1").bind(code).first();
        return point?json(point):json({error:"نقطة QR غير معروفة."},404);
      }
      if (route[1] === "qr") {
        if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN)
          return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
        if(request.method==="GET"){
          const {results}=await env.DB.prepare("SELECT id,code,label,floor,description,is_active FROM qr_locations WHERE is_active=1 ORDER BY floor,label").all();
          return json(results);
        }
        if(request.method==="POST"){
          const body=await request.json();
          if(!body.code || !body.label) return json({error:"رمز QR واسم الموقع مطلوبان."},400);
          const result=await env.DB.prepare("INSERT INTO qr_locations (code,label,floor,description) VALUES (?,?,?,?)")
            .bind(String(body.code).trim(),String(body.label).trim(),body.floor||"",body.description||"").run();
          return json({ok:true,id:result.meta.last_row_id},201);
        }
        const qrId=Number(route[2]);
        if(!Number.isInteger(qrId)||qrId<1)return json({error:"معرّف نقطة QR غير صالح."},400);
        if(request.method==="PUT"){
          const body=await request.json(), allowed=["code","label","floor","description"].filter(k=>body[k]!==undefined);
          if(!allowed.length)return json({error:"لا توجد حقول للتحديث."},400);
          if(body.code!==undefined&&!body.code || body.label!==undefined&&!body.label)return json({error:"رمز QR واسم الموقع لا يمكن أن يكونا فارغين."},400);
          const result=await env.DB.prepare("UPDATE qr_locations SET "+allowed.map(k=>k+"=?").join(",")+" WHERE id=?")
            .bind(...allowed.map(k=>body[k]),qrId).run();
          return json({ok:true,changes:result.meta.changes});
        }
        if(request.method==="DELETE"){
          const result=await env.DB.prepare("UPDATE qr_locations SET is_active=0 WHERE id=?").bind(qrId).run();
          return json({ok:true,changes:result.meta.changes});
        }
        return json({error:"الطريقة غير مدعومة."},405);
      }
      const key=route[1], cfg=entities[key]; if(!cfg)return json({error:"المسار غير موجود."},404);
      const joins = {
        departments:"SELECT id,name,description,image_url,is_active FROM departments WHERE is_active=1 ORDER BY name",
        clinics:"SELECT c.id,c.department_id,c.name,c.clinic_number,c.floor,c.route_description,c.route_image_url,c.is_active,d.name AS department_name FROM clinics c LEFT JOIN departments d ON d.id=c.department_id WHERE c.is_active=1 ORDER BY c.name",
        doctors:"SELECT x.id,x.clinic_id,x.name,x.specialty,x.schedule,x.days_off,x.image_url,x.is_active,c.name AS clinic_name,c.clinic_number,c.floor,c.route_description,c.department_id,d.name AS department_name FROM doctors x LEFT JOIN clinics c ON c.id=x.clinic_id LEFT JOIN departments d ON d.id=c.department_id WHERE x.is_active=1 ORDER BY x.name"
      };
      if(request.method==="GET"){
        const {results}=await env.DB.prepare(joins[key]).all(); return json(results);
      }
      if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer "+env.ADMIN_TOKEN)
        return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
      if(request.method==="POST"){
        const body=await request.json(), fields=cfg.fields.filter(f=>body[f]!==undefined);
        if(!body.name || !fields.includes("name"))return json({error:"الاسم مطلوب."},400);
        const vals=fields.map(f=>body[f]);
        const result=await env.DB.prepare("INSERT INTO "+cfg.table+" ("+fields.join(",")+") VALUES ("+fields.map(()=>"?").join(",")+")").bind(...vals).run();
        return json({ok:true,id:result.meta.last_row_id},201);
      }
      const id=Number(route[2]); if(!Number.isInteger(id)||id<1)return json({error:"معرّف غير صالح."},400);
      if(request.method==="PUT"){
        const body=await request.json(), fields=cfg.fields.filter(f=>body[f]!==undefined);
        if(!fields.length)return json({error:"لا توجد حقول للتحديث."},400);
        const result=await env.DB.prepare("UPDATE "+cfg.table+" SET "+fields.map(f=>f+"=?").join(",")+" WHERE id=?").bind(...fields.map(f=>body[f]),id).run();
        return json({ok:true,changes:result.meta.changes});
      }
      if(request.method==="DELETE"){
        const result=await env.DB.prepare("UPDATE "+cfg.table+" SET is_active=0 WHERE id=?").bind(id).run();
        return json({ok:true,changes:result.meta.changes});
      }
      return json({error:"الطريقة غير مدعومة."},405);
    }catch(error){return json({error:"حدث خطأ في الخادم.",detail:error.message},500);}
  }
};
function corsHeaders(){return {"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PUT,DELETE,OPTIONS","access-control-allow-headers":"content-type,authorization"};}
