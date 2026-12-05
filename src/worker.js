const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const entities = {
  departments: { table:"departments", fields:["name","name_ar","name_en","floor","description_ar","description_en","image_url"] },
  clinics: { table:"clinics", fields:["department_id","name","name_ar","name_en","clinic_number","clinic_number_routes","route_description_ar","route_description_en","route_image_url"] },
  doctors: { table:"doctors", fields:["clinic_id","doctor_clinic_number","name","name_ar","name_en","specialty_ar","specialty_en","schedule","days_off","shift_key","morning_employee_id","evening_employee_id","morning_doctor_name_ar","morning_doctor_name_en","evening_doctor_name_ar","evening_doctor_name_en","image_url"] }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    // Same-origin proxy for the two pinned Nabra model assets. This avoids
    // browser cross-origin fetch failures against Hugging Face/Xet redirects.
    const nabraAsset = {
      "/api/nabra/model": {
        url: "https://huggingface.co/oddadmix/Nabra-7M-Distill-ONNX/resolve/6e3e547/onnx/model_fp16.onnx",
        type: "application/octet-stream"
      },
      "/api/nabra/voice": {
        url: "https://huggingface.co/oddadmix/Nabra-7M-Distill-ONNX/resolve/6e3e547/voices/af_msa.bin",
        type: "application/octet-stream"
      }
    }[url.pathname];
    if (nabraAsset) {
      if (request.method !== "GET" && request.method !== "HEAD")
        return json({error:"الطريقة غير مدعومة."},405);
      const upstream = await fetch(nabraAsset.url, { method: request.method, redirect: "follow" });
      const headers = new Headers();
      headers.set("content-type", upstream.headers.get("content-type") || nabraAsset.type);
      headers.set("cache-control", "public, max-age=3600");
      headers.set("x-rahma-upstream-status", String(upstream.status));
      const length = upstream.headers.get("content-length");
      if (length) headers.set("content-length", length);
      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status, headers
      });
    }
    if (request.method === "OPTIONS") return new Response(null,{headers:corsHeaders()});
    try {
      if (url.pathname === "/api/health") return json({ok:true,service:"hospital-smart-assistant"});
      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN)
          return json({error:"رمز الإدارة غير صحيح."},401);
        return json({ok:true});
      }
      if (!env.DB) return json({error:"قاعدة البيانات غير مربوطة بعد."},503);
      const assetMatch=url.pathname.match(/^\/api\/assets\/(rahma|logo)$/);
      if(assetMatch){const assetKey=assetMatch[1];if(request.method==="GET"){const asset=await env.DB.prepare("SELECT content_type,data FROM site_assets WHERE asset_key=?").bind(assetKey).first();if(!asset)return json({error:"الصورة غير مرفوعة بعد."},404);return new Response(asset.data,{headers:{"content-type":asset.content_type,"cache-control":"no-store, no-cache, must-revalidate, max-age=0","pragma":"no-cache","expires":"0","x-content-type-options":"nosniff","content-disposition":"inline"}})}if(request.method==="PUT"){if(!env.ADMIN_TOKEN||request.headers.get("authorization")!=="Bearer "+env.ADMIN_TOKEN)return json({error:"غير مصرح."},401);const type=request.headers.get("content-type")||"";if(!["image/webp","image/png","image/jpeg"].includes(type))return json({error:"الصيغ المدعومة WebP وPNG وJPG."},415);const data=await request.arrayBuffer();if(!data.byteLength||data.byteLength>1500000)return json({error:"حجم الصورة يجب ألا يتجاوز 1.5 ميجابايت."},413);await env.DB.prepare("INSERT INTO site_assets(asset_key,content_type,data,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(asset_key) DO UPDATE SET content_type=excluded.content_type,data=excluded.data,updated_at=CURRENT_TIMESTAMP").bind(assetKey,type,data).run();return json({ok:true,key:assetKey,size:data.byteLength})}return json({error:"الطريقة غير مدعومة."},405)}
      const route = url.pathname.split("/").filter(Boolean);
      if (route[1] === "rahma" && route[2] === "chat" && request.method === "POST") {
        if (!env.AI) return json({error:"خدمة المحادثة الذكية غير مفعّلة بعد. يلزم تفعيل Workers AI لهذا المشروع."},503);
        const body = await request.json();
        const question = String(body.message || "").trim().slice(0,1200);
        if (!question) return json({error:"اكتب سؤالك أولًا."},400);
        const history = Array.isArray(body.history) ? body.history.slice(-10).filter(item =>
          item && ["user","assistant"].includes(item.role) && typeof item.content === "string" && item.content.trim()
        ).map(item => ({role:item.role,content:item.content.trim().slice(0,1200)})) : [];
        const conversationContext = history.slice(-6).map(item=>item.content).join(" ");
        const retrievalQuestion = question + " " + conversationContext;
        const needsSchedule = /دوام|مناوب|مناوبه|مواعيد|موعد|يفتح|يعمل|ساعات|وقت|متى|متاح|متاحة|حاليا|الان|الآن|طبيب|دكتور/.test(retrievalQuestion.toLowerCase());
        const [deps, clinics, doctors, shifts] = await Promise.all([
          env.DB.prepare("SELECT id,name_ar,name_en,floor,description_ar,description_en FROM departments WHERE is_active=1 ORDER BY name_ar LIMIT 100").all(),
          env.DB.prepare("SELECT c.id,c.name_ar,c.name_en,c.clinic_number,c.route_description_ar,c.route_description_en,c.clinic_number_routes,d.name_ar AS department_name,d.floor FROM clinics c LEFT JOIN departments d ON d.id=c.department_id WHERE c.is_active=1 ORDER BY c.name_ar LIMIT 150").all(),
          env.DB.prepare("SELECT x.id,x.doctor_clinic_number,x.specialty_ar,x.specialty_en,COALESCE(me.name_ar,x.morning_doctor_name_ar) AS morning_name_ar,COALESCE(me.name_en,x.morning_doctor_name_en) AS morning_name_en,COALESCE(ee.name_ar,x.evening_doctor_name_ar) AS evening_name_ar,COALESCE(ee.name_en,x.evening_doctor_name_en) AS evening_name_en,c.name_ar AS clinic_name,d.name_ar AS department_name,d.floor,c.clinic_number_routes,c.route_description_ar FROM doctors x LEFT JOIN clinics c ON c.id=x.clinic_id LEFT JOIN departments d ON d.id=c.department_id LEFT JOIN employees me ON me.id=x.morning_employee_id LEFT JOIN employees ee ON ee.id=x.evening_employee_id WHERE x.is_active=1 ORDER BY d.name_ar LIMIT 200").all(),
          needsSchedule ? env.DB.prepare("SELECT shift_key,from_time,to_time,days,overrides FROM shift_settings ORDER BY shift_key").all() : Promise.resolve({results:[]})
        ]);
        const normalize = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[^\p{L}\p{N}]+/gu," ").trim();
        const stopWords = new Set(["من","في","على","الى","عن","هل","ما","متى","كيف","اريد","ابي","لو","سمحت","وين","ايش"]);
        const terms = normalize(retrievalQuestion).split(/\s+/).filter(word => word.length > 1 && !stopWords.has(word));
        const rankRows = (rows, limit) => rows.map(row => {
          const haystack = normalize(Object.values(row).join(" "));
          const score = terms.reduce((sum,term)=>sum+(haystack.includes(term)?1:0),0);
          return {row,score};
        }).filter(item => item.score > 0)
          .sort((a,b)=>b.score-a.score)
          .slice(0,limit)
          .map(item=>item.row);
        const now = new Date();
        const currentDay = new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Riyadh",weekday:"long"}).format(now).toLowerCase();
        const currentTime = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
        const hospitalData = {
          departments:rankRows(deps.results,12),
          clinics:rankRows(clinics.results,18),
          doctors:rankRows(doctors.results,18),
          shiftSettings:needsSchedule?shifts.results:[],
          currentLocalDay:needsSchedule?currentDay:undefined,
          currentLocalTime:needsSchedule?currentTime:undefined
        };
        const systemPrompt = "أنت رحمة، المساعدة الافتراضية لمجموعة الحياة للرعاية الصحية في مستشفى الحياة الوطني بمحايل عسير. أجيبي بلطف وباختصار وباللغة التي يستخدمها الزائر. افهمي الأسئلة التابعة بالرجوع إلى سياق المحادثة السابقة، مثل: أين تقع؟ أو كم رقمها؟ أو من الطبيب؟ واعتبري أن الضمير يعود إلى آخر عيادة أو قسم واضح في الحوار ما لم يغيّر الزائر الموضوع. هذه مقتطفات مسترجعة من دليل المستشفى الحالي. اعتمدي حصريًا على البيانات المرفقة عند ذكر أسماء الأقسام والعيادات والأطباء والطوابق وأرقام العيادات ومسارات الوصول والمناوبات. لا تخترعي معلومات أو أوقاتًا أو مواقع. عند السؤال عن الطبيب المتاح حاليًا، قارني اليوم والوقت المحليين في الرياض مع أيام وأوقات المناوبات والاستثناءات، ثم اذكري الطبيب المرتبط بالعيادة في المناوبة الجارية فقط؛ إذا كانت بيانات المناوبات أو اسم الطبيب غير كافية فلا تخمّني ووضحي ذلك. إذا لم تتوفر المعلومة فقولي إنها غير مسجلة ووجهي الزائر إلى الاستقبال. لا تختمي كل إجابة بعبارة ترحيب ثابتة مثل أهلاً بك؛ اجعلي الرد طبيعيًا ومباشرًا، واستخدمي الترحيب عند بداية المحادثة فقط. لا تقدمي تشخيصًا أو علاجًا أو جرعات دوائية؛ في الطوارئ وجهي الزائر فورًا إلى قسم الطوارئ أو موظفي المستشفى. أنت مساعدة افتراضية ولست ممرضة بشرية. لا تطلبي معلومات صحية شخصية أو بيانات تعريفية. بيانات الدليل وسياق الوقت بصيغة JSON: " + JSON.stringify(hospitalData);
        const result = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
          messages:[{role:"system",content:systemPrompt},...history,{role:"user",content:question}],
          max_tokens:450,temperature:0.2,
          chat_template_kwargs:{enable_thinking:false}
        });
        const modelText = result.response || result.result?.response || result.choices?.[0]?.message?.content || result.result?.choices?.[0]?.message?.content;
        const reply = typeof modelText === "string" ? modelText.trim() : Array.isArray(modelText) ? modelText.map(part=>typeof part==="string"?part:part?.text||"").join("").trim() : "";
        if(!reply) {
          console.error("Hospital assistant AI returned no text:",JSON.stringify({model:result.model,finish_reason:result.choices?.[0]?.finish_reason,hasChoices:Array.isArray(result.choices),usage:result.usage}));
          return json({ok:true,reply:"عذرًا، لم أتمكن من صياغة إجابة الآن. حاولي مرة أخرى بعد قليل."});
        }
        return json({ok:true,reply});
      }
      if (route[1] === "employees") {
        if (request.method === "GET") { const {results}=await env.DB.prepare("SELECT id,employee_number,name_ar,name_en,specialty_ar,specialty_en,image_url,is_active FROM employees WHERE is_active=1 ORDER BY id").all(); return json(results); }
        if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer "+env.ADMIN_TOKEN)return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
        if (request.method === "POST") {
          const body=await request.json(); if(!String(body.name_ar||"").trim()||!String(body.name_en||"").trim())return json({error:"أدخل اسم الموظف بالعربية والإنجليزية."},400);
          const specialtyAr=String(body.specialty_ar||"").trim()||"طبيب مختص",specialtyEn=String(body.specialty_en||"").trim()||"Specialist Doctor";
          const result=await env.DB.prepare("INSERT INTO employees (employee_number,name_ar,name_en,specialty_ar,specialty_en,image_url) VALUES ('PENDING',?,?,?,?,?)").bind(String(body.name_ar).trim(),String(body.name_en).trim(),specialtyAr,specialtyEn,body.image_url||"").run();
          const id=result.meta.last_row_id,employee_number="HNH"+String(id).padStart(4,"0"); await env.DB.prepare("UPDATE employees SET employee_number=? WHERE id=?").bind(employee_number,id).run(); return json({ok:true,id,employee_number},201);
        }
        const id=Number(route[2]); if(!Number.isInteger(id)||id<1)return json({error:"رقم الموظف غير صالح."},400);
        if(request.method==="PUT"){const body=await request.json();if((body.name_ar!==undefined&&!String(body.name_ar||"").trim())||(body.name_en!==undefined&&!String(body.name_en||"").trim()))return json({error:"اسم الموظف بالعربية والإنجليزية لا يمكن أن يكون فارغًا."},400);if(body.specialty_ar!==undefined)body.specialty_ar=String(body.specialty_ar||"").trim()||"طبيب مختص";if(body.specialty_en!==undefined)body.specialty_en=String(body.specialty_en||"").trim()||"Specialist Doctor";const keys=["name_ar","name_en","specialty_ar","specialty_en","image_url"].filter(k=>body[k]!==undefined);if(!keys.length)return json({error:"لا توجد حقول للتحديث."},400);const result=await env.DB.prepare("UPDATE employees SET "+keys.map(k=>k+"=?").join(",")+" WHERE id=?").bind(...keys.map(k=>String(body[k]).trim()),id).run();return json({ok:true,changes:result.meta.changes});}
        if(request.method==="DELETE"){const result=await env.DB.prepare("UPDATE employees SET is_active=0 WHERE id=?").bind(id).run();return json({ok:true,changes:result.meta.changes});}
        return json({error:"الطريقة غير مدعومة."},405);
      }
      if (route[1] === "shifts") {
        if(request.method==="GET"){const {results}=await env.DB.prepare("SELECT shift_key,from_time,to_time,days,overrides FROM shift_settings ORDER BY shift_key").all();return json(results);}
        if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer "+env.ADMIN_TOKEN)return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
        if(request.method==="PUT"){const body=await request.json();if(!Array.isArray(body.shifts))return json({error:"بيانات المناوبات غير صالحة."},400);for(const s of body.shifts){if(!["morning","evening"].includes(s.shift_key))continue;await env.DB.prepare("INSERT INTO shift_settings (shift_key,from_time,to_time,days,overrides) VALUES (?,?,?,?,?) ON CONFLICT(shift_key) DO UPDATE SET from_time=excluded.from_time,to_time=excluded.to_time,days=excluded.days,overrides=excluded.overrides").bind(s.shift_key,s.from_time||"",s.to_time||"",JSON.stringify(s.days||[]),JSON.stringify(s.overrides||{})).run();}return json({ok:true});}
        return json({error:"الطريقة غير مدعومة."},405);
      }
      if (route[1] === "qr" && request.method === "GET" && url.searchParams.has("code")) {
        const code=url.searchParams.get("code");
        const point=await env.DB.prepare("SELECT code,label_ar AS label,label_ar,label_en,floor,description_ar AS description,description_ar,description_en FROM qr_locations WHERE code=? AND is_active=1").bind(code).first();
        return point?json(point):json({error:"نقطة QR غير معروفة."},404);
      }
      if (route[1] === "qr") {
        if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN)
          return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
        if(request.method==="GET"){
          const {results}=await env.DB.prepare("SELECT id,code,label_ar AS label,label_ar,label_en,floor,description_ar AS description,description_ar,description_en,is_active FROM qr_locations WHERE is_active=1 ORDER BY floor,label_ar").all();
          return json(results);
        }
        if(request.method==="POST"){
          const body=await request.json();
          if(!body.code || !body.label_ar || !body.label_en) return json({error:"رمز QR واسم الموقع بالعربية والإنجليزية مطلوبان."},400);
          const result=await env.DB.prepare("INSERT INTO qr_locations (code,label,label_ar,label_en,floor,description,description_ar,description_en) VALUES (?,?,?,?,?,?,?,?)")
            .bind(String(body.code).trim(),String(body.label_ar).trim(),String(body.label_ar).trim(),String(body.label_en).trim(),body.floor||"",body.description_ar||"",body.description_ar||"",body.description_en||"").run();
          return json({ok:true,id:result.meta.last_row_id},201);
        }
        const qrId=Number(route[2]);
        if(!Number.isInteger(qrId)||qrId<1)return json({error:"معرّف نقطة QR غير صالح."},400);
        if(request.method==="PUT"){
          const body=await request.json(), allowed=["code","label","label_ar","label_en","floor","description","description_ar","description_en"].filter(k=>body[k]!==undefined);
          if(!allowed.length)return json({error:"لا توجد حقول للتحديث."},400);
          if(body.code!==undefined&&!body.code || body.label_ar!==undefined&&!body.label_ar || body.label_en!==undefined&&!body.label_en)return json({error:"رمز QR والاسمان العربي والإنجليزي لا يمكن أن تكون فارغة."},400);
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
        departments:"SELECT id,name_ar AS name,name_ar,name_en,floor,description_ar AS description,description_ar,description_en,image_url,is_active FROM departments WHERE is_active=1 ORDER BY name_ar",
        clinics:"SELECT c.id,c.department_id,c.name_ar AS name,c.name_ar,c.name_en,c.clinic_number,c.clinic_number_routes,d.floor,c.route_description_ar AS route_description,c.route_description_ar,c.route_description_en,c.route_image_url,c.is_active,d.name_ar AS department_name,d.name_ar AS department_name_ar,d.name_en AS department_name_en FROM clinics c LEFT JOIN departments d ON d.id=c.department_id WHERE c.is_active=1 ORDER BY c.name_ar",
        doctors:"SELECT x.id,x.clinic_id,x.doctor_clinic_number,x.name_ar AS name,x.name_ar,x.name_en,x.specialty_ar AS specialty,x.specialty_ar,x.specialty_en,x.schedule,x.days_off,x.shift_key,x.morning_employee_id,x.evening_employee_id,me.employee_number AS morning_employee_number,COALESCE(me.name_ar,x.morning_doctor_name_ar) AS morning_doctor_name_ar,COALESCE(me.name_en,x.morning_doctor_name_en) AS morning_doctor_name_en,ee.employee_number AS evening_employee_number,COALESCE(ee.name_ar,x.evening_doctor_name_ar) AS evening_doctor_name_ar,COALESCE(ee.name_en,x.evening_doctor_name_en) AS evening_doctor_name_en,x.image_url,x.is_active,c.name_ar AS clinic_name,c.name_ar AS clinic_name_ar,c.name_en AS clinic_name_en,c.clinic_number,c.clinic_number_routes,d.floor,c.route_description_ar AS route_description,c.route_description_ar,c.route_description_en,c.department_id,d.name_ar AS department_name,d.name_ar AS department_name_ar,d.name_en AS department_name_en FROM doctors x LEFT JOIN clinics c ON c.id=x.clinic_id LEFT JOIN departments d ON d.id=c.department_id LEFT JOIN employees me ON me.id=x.morning_employee_id LEFT JOIN employees ee ON ee.id=x.evening_employee_id WHERE x.is_active=1 ORDER BY x.name_ar"
      };
      if(request.method==="GET"){
        const {results}=await env.DB.prepare(joins[key]).all(); return json(results);
      }
      if(!env.ADMIN_TOKEN || request.headers.get("authorization") !== "Bearer "+env.ADMIN_TOKEN)
        return json({error:"غير مصرح. تحقق من رمز الإدارة."},401);
      if(request.method==="POST"){
        const body=await request.json(), fields=cfg.fields.filter(f=>body[f]!==undefined);
        if((!body.name_ar || !body.name_en) || (!fields.includes("name_ar") || !fields.includes("name_en")))return json({error:"الاسم بالعربية والإنجليزية مطلوب."},400);
        if(key==="departments") body.name=String(body.name_ar).trim()+" ["+String(body.floor||"").trim()+"]";
        const vals=fields.map(f=>body[f]);
        const result=await env.DB.prepare("INSERT INTO "+cfg.table+" ("+fields.join(",")+") VALUES ("+fields.map(()=>"?").join(",")+")").bind(...vals).run();
        return json({ok:true,id:result.meta.last_row_id},201);
      }
      const id=Number(route[2]); if(!Number.isInteger(id)||id<1)return json({error:"معرّف غير صالح."},400);
      if(request.method==="PUT"){
        const body=await request.json(), fields=cfg.fields.filter(f=>body[f]!==undefined);
        if(!fields.length)return json({error:"لا توجد حقول للتحديث."},400);
        if(key==="departments"){
          const current=await env.DB.prepare("SELECT name_ar,floor FROM departments WHERE id=?").bind(id).first();
          if(!current)return json({error:"القسم غير موجود."},404);
          const nextName=body.name_ar!==undefined?body.name_ar:current.name_ar;
          const nextFloor=body.floor!==undefined?body.floor:current.floor;
          body.name=String(nextName||"").trim()+" ["+String(nextFloor||"").trim()+"]";
          if(!fields.includes("name"))fields.push("name");
        }
        const result=await env.DB.prepare("UPDATE "+cfg.table+" SET "+fields.map(f=>f+"=?").join(",")+" WHERE id=?").bind(...fields.map(f=>body[f]),id).run();
        return json({ok:true,changes:result.meta.changes});
      }
      if(request.method==="DELETE"){
        const result=await env.DB.prepare("UPDATE "+cfg.table+" SET is_active=0 WHERE id=?").bind(id).run();
        return json({ok:true,changes:result.meta.changes});
      }
      return json({error:"الطريقة غير مدعومة."},405);
    }catch(error){console.error("Hospital assistant API error:",url.pathname,error?.stack||error?.message||error);return json({error:"حدث خطأ في الخادم.",detail:error.message},500);}
  }
};
function corsHeaders(){return {"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PUT,DELETE,OPTIONS","access-control-allow-headers":"content-type,authorization"};}
