import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function getKeys() {
  const url = Deno.env.get("SUPABASE_URL")!;
  const publishableMap = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const secretMap = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const publishable = publishableMap.default || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const secret = secretMap.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !publishable || !secret) throw new Error("Supabase function keys are not configured");
  return { url, publishable, secret };
}


async function notifyClubOwner(message: string) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  const chatId = "731748346";
  if (!token) { console.error("Telegram alert skipped: TELEGRAM_BOT_TOKEN missing"); return; }
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) console.error("Telegram alert failed:", result.description || response.status);
  } catch (error) { console.error("Telegram alert error:", error); }
}


async function notifyClubMember(admin: any, userId: string, message: string) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  if (!token) return;
  const { data: link } = await admin.from("telegram_member_links").select("chat_id").eq("member_user_id", userId).maybeSingle();
  if (!link?.chat_id) return;
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: link.chat_id, text: message, disable_web_page_preview: true })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) console.error("Member Telegram notification failed", result.description || response.status);
  } catch (error) { console.error("Member Telegram notification error", error); }
}

function memberEmail(code: string) {
  return code.toLowerCase() + "@members.barbersobihz.local";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { url, publishable, secret } = getKeys();
    const apikey = req.headers.get("apikey") || "";
    if (apikey !== publishable) return json({ error: "Unauthorized client" }, 401);

    const admin = createClient(url, secret, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "register") {
      const first = String(body.first_name || "").trim().slice(0, 80);
      const last = String(body.last_name || "").trim().slice(0, 80);
      const mobile = String(body.mobile || "").trim().slice(0, 30);
      const password = String(body.password || "");
      const referralCode = String(body.referral_code || "").trim().toUpperCase();
      if (!first || !last || password.length < 6 || password.length > 128) {
        return json({ error: "نام، نام خانوادگی و رمز حداقل ۶ کاراکتری لازم است." }, 400);
      }
      let sponsorProfile: any = null;
      if (referralCode) {
        if (!/^SOBI-[A-Z0-9]{4}$/.test(referralCode)) return json({ error: "کد معرف معتبر نیست." }, 400);
        const sponsorCode = "BS" + referralCode.slice(5);
        const { data: sponsor, error: sponsorError } = await admin.from("club_profiles")
          .select("user_id,member_code,club_data").eq("member_code", sponsorCode).maybeSingle();
        if (sponsorError) throw sponsorError;
        if (!sponsor) return json({ error: "کد معرف در باشگاه مشتریان پیدا نشد." }, 404);
        sponsorProfile = sponsor;
      }
      let code = "";
      let created: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((x) => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[x % 36]).join("");
        code = "BS" + suffix;
        const { data, error } = await admin.auth.admin.createUser({
          email: memberEmail(code),
          password,
          email_confirm: true,
          user_metadata: { first_name: first, last_name: last, member_code: code },
        });
        if (!error && data.user) { created = data.user; break; }
        if (!String(error?.message || "").toLowerCase().includes("already")) {
          return json({ error: error?.message || "ساخت حساب ناموفق بود." }, 400);
        }
      }
      if (!created) return json({ error: "ساخت کد عضویت یکتا ناموفق بود؛ دوباره تلاش کن." }, 500);

      const { error: profileError } = await admin.from("club_profiles").insert({
        user_id: created.id,
        auth_id: created.id,
        member_code: code,
        first_name: first,
        last_name: last,
        full_name: first + " " + last,
        mobile: mobile || null,
        phone: mobile || null,
        points: 50,
        club_data: { client_state: { user: {
          referralCode: "SOBI-" + code.slice(2),
          referredBy: sponsorProfile?.member_code || "",
          referrals: [],
          avatar: { hair: "classic", beard: "none", clothes: "basic", shoes: "classic", accessory: "none" },
          owned: [],
        } } },
      });
      if (profileError) {
        await admin.auth.admin.deleteUser(created.id);
        return json({ error: "حساب ساخته شد اما کارت عضویت ذخیره نشد: " + profileError.message }, 400);
      }
      if (sponsorProfile) {
        const previous = sponsorProfile.club_data || {};
        const clientState = previous.client_state || {};
        const sponsorUser = clientState.user || {};
        const referrals = Array.isArray(sponsorUser.referrals) ? sponsorUser.referrals : [];
        referrals.push({ user: code, status: "pending", date: new Date().toISOString() });
        const { error: sponsorUpdateError } = await admin.from("club_profiles")
          .update({ club_data: { ...previous, client_state: { ...clientState, user: {
            ...sponsorUser,
            referralCode: sponsorUser.referralCode || ("SOBI-" + sponsorProfile.member_code.slice(2)),
            referrals,
          } } } })
          .eq("user_id", sponsorProfile.user_id);
        if (sponsorUpdateError) {
          await admin.from("club_profiles").delete().eq("user_id", created.id);
          await admin.auth.admin.deleteUser(created.id);
          throw sponsorUpdateError;
        }
      }
      return json({ ok: true, member_code: code, email: memberEmail(code) });
    }

    if (action === "resolve") {
      const code = String(body.member_code || "").trim().toUpperCase();
      if (!/^BS[A-Z0-9]{4,10}$/.test(code)) return json({ error: "کد عضویت نامعتبر است." }, 400);
      const { data: profile, error } = await admin.from("club_profiles")
        .select("member_code,is_deleted,is_blocked,blocked_until,blocked_reason").eq("member_code", code).maybeSingle();
      if (error || !profile || profile.is_deleted) return json({ error: "کد عضویت یا رمز عبور اشتباه است." }, 404);
      if (profile.is_blocked && profile.blocked_until && new Date(profile.blocked_until).getTime() <= Date.now()) {
        await admin.from("club_profiles").update({ is_blocked: false, blocked_until: null, blocked_reason: null }).eq("member_code", code);
      } else if (profile.is_blocked) {
        return json({ error: "این حساب موقتاً یا دائماً توسط مدیریت مسدود شده است.", reason: profile.blocked_reason || "" }, 403);
      }
      return json({ ok: true, email: memberEmail(code) });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return json({ error: "ورود لازم است." }, 401);
    const authClient = createClient(url, publishable, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return json({ error: "نشست معتبر نیست؛ دوباره وارد شو." }, 401);

    const { data: adminRow } = await admin.from("admin_users")
      .select("user_id").eq("user_id", user.id).maybeSingle();
    const isAdmin = !!adminRow || user.id === '7a235aab-d7e3-4a8b-858c-e7cd83f6ae8c' || String(user.email || '').toLowerCase() === 'sobhanhajizadeh84@gmail.com';

    if (!isAdmin) {
      const { data: memberProfile, error: memberProfileError } = await admin.from("club_profiles")
        .select("is_deleted,is_blocked,blocked_until,blocked_reason").or("user_id.eq."+user.id+",auth_id.eq."+user.id).maybeSingle();
      if (memberProfileError) throw memberProfileError;
      if (memberProfile?.is_deleted) return json({ error: "این حساب عضویت غیرفعال شده است. برای پیگیری با مدیریت تماس بگیر." }, 403);
      if (memberProfile?.is_blocked && memberProfile.blocked_until && new Date(memberProfile.blocked_until).getTime() <= Date.now()) {
        const { error: unblockError } = await admin.from("club_profiles").update({ is_blocked: false, blocked_until: null, blocked_reason: null }).eq("user_id", user.id);
        if (unblockError) throw unblockError;
      } else if (memberProfile?.is_blocked) {
        return json({ error: "حساب عضویت شما توسط مدیریت مسدود شده است.", reason: memberProfile.blocked_reason || "", blocked_until: memberProfile.blocked_until || null }, 403);
      }
    }










    if (action === "tap_game_claim") {
      if (isAdmin) return json({error:"بازی برای حساب مشتری است."},403);
      const {data,error}=await admin.rpc("club_tap_game_claim",{p_user_id:user.id,p_daily_limit:50});
      if(error) return json({error:error.message},400);
      return json(data||{ok:false});
    }

    if (action === "tap_game_load") {
      if (isAdmin) return json({error:"بازی برای حساب مشتری است."},403);
      const [{data:row,error:re},{data:missions,error:me},{data:subs,error:se}] = await Promise.all([
        admin.from("club_tap_cycles").select("taps,points_awarded,cycle_started_at,cycle_reset_at").eq("user_id",user.id).maybeSingle(),
        admin.from("club_engagement_missions").select("id,title,description,mission_type,target_count,reward_points,active,starts_at,ends_at").eq("active",true).order("created_at",{ascending:false}),
        admin.from("club_mission_submissions").select("id,mission_id,status,proof_text,admin_note,created_at").eq("user_id",user.id).order("created_at",{ascending:false})
      ]);
      for(const e of [re,me,se]) if(e) throw e;
      const expired=!row || Date.parse(row.cycle_reset_at)<=Date.now();
      return json({ok:true,taps:expired?0:Number(row.taps||0),remaining:expired?50:Math.max(0,50-Number(row.taps||0)),cycle_started_at:expired?null:row.cycle_started_at,reset_at:expired?null:row.cycle_reset_at,missions:missions||[],submissions:subs||[]});
    }

    if (action === "mission_submit") {
      if(isAdmin) return json({error:"این عملیات برای مشتری است."},403);
      const missionId=Number(body.mission_id), proof=String(body.proof_text||"").trim().slice(0,1000);
      if(!Number.isInteger(missionId)||missionId<1||proof.length<3) return json({error:"توضیح یا مدرک انجام مأموریت را وارد کن."},400);
      const {data:mission,error:me}=await admin.from("club_engagement_missions").select("id,title,active,starts_at,ends_at").eq("id",missionId).eq("active",true).maybeSingle();
      if(me) throw me;
      if(!mission) return json({error:"این مأموریت فعال نیست."},404);
      const now=Date.now();
      if(mission.starts_at&&Date.parse(mission.starts_at)>now || mission.ends_at&&Date.parse(mission.ends_at)<now) return json({error:"زمان شرکت در این مأموریت فعال نیست."},400);
      const {data,error}=await admin.from("club_mission_submissions").insert({mission_id:missionId,user_id:user.id,proof_text:proof}).select("id,status").single();
      if(error?.code==="23505") return json({error:"برای این مأموریت قبلاً درخواست فرستاده‌ای."},409);
      if(error) throw error;
      await notifyClubOwner("📌 درخواست بررسی مأموریت SOBI ثبت شد. عضو: "+user.id+" • مأموریت: "+mission.title);
      return json({ok:true,submission:data});
    }

    if (action === "stamp_book_load") {
      const [{data:stamps,error:se},{data:requests,error:re},{data:completedBookings,error:be}] = await Promise.all([
        admin.from("club_member_stamps").select("id,stamp_title,stamp_icon,note,booking_id,awarded_at").eq("user_id",user.id).order("awarded_at",{ascending:false}),
        admin.from("club_stamp_requests").select("id,booking_id,status,customer_note,admin_note,created_at").eq("user_id",user.id).order("created_at",{ascending:false}),
        admin.from("club_appointment_slots").select("id,service_name,booking_date,booking_time,status").eq("member_id",user.id).eq("status","انجام شد").order("booking_date",{ascending:false}).limit(30)
      ]);
      if(se) throw se; if(re) throw re; if(be) throw be;
      const stampCount=(stamps||[]).length, vip=stampCount>=5;
      const month=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit"}).format(new Date())+"-01";
      if(vip) {
        const {error:vipErr}=await admin.from("club_vip_free_haircuts").upsert({user_id:user.id,benefit_month:month,status:"available"},{onConflict:"user_id,benefit_month",ignoreDuplicates:true});
        if(vipErr) throw vipErr;
      }
      const {data:benefits,error:ve}=await admin.from("club_vip_free_haircuts").select("id,benefit_month,status,redeemed_at").eq("user_id",user.id).order("benefit_month",{ascending:false}).limit(12);
      if(ve) throw ve;
      return json({ok:true,stamps:stamps||[],stamp_count:stampCount,vip,stamps_to_vip:Math.max(0,5-stampCount),vip_benefits:benefits||[],requests:requests||[],completed_bookings:completedBookings||[]});
    }

    if (action === "stamp_request") {
      if(isAdmin) return json({error:"این عملیات برای مشتری است."},403);
      const bookingId=Number(body.booking_id), note=String(body.customer_note||"").slice(0,300);
      if(!Number.isInteger(bookingId)||bookingId<1) return json({error:"نوبت معتبر نیست."},400);
      const {data:booking,error:be}=await admin.from("club_appointment_slots").select("id,status,service_name").eq("id",bookingId).eq("member_id",user.id).maybeSingle();
      if(be) throw be;
      if(!booking||booking.status!=="انجام شد") return json({error:"درخواست مهر فقط برای نوبت انجام‌شده ممکن است."},400);
      const {data,error}=await admin.from("club_stamp_requests").insert({user_id:user.id,booking_id:bookingId,customer_note:note});
      if(error?.code==="23505") return json({error:"برای این نوبت قبلاً درخواست مهر ثبت شده."},409);
      if(error) throw error;
      await notifyClubOwner("📒 درخواست مهر دفترچه وفاداری ثبت شد • نوبت #"+bookingId+" • خدمت: "+booking.service_name);
      return json({ok:true});
    }

    if (action === "admin_stamp_center") {
      if(!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const mode=String(body.mode||"load");
      if(mode==="load"){
        const [{data:catalog,error:ce},{data:requests,error:re},{data:vipBenefits,error:ve}] = await Promise.all([
          admin.from("club_stamp_catalog").select("*").order("sort_order"),
          admin.from("club_stamp_requests").select("id,user_id,booking_id,status,customer_note,created_at").eq("status","pending").order("created_at"),
          admin.from("club_vip_free_haircuts").select("id,user_id,benefit_month,status,created_at").eq("status","available").order("benefit_month",{ascending:false})
        ]);
        if(ce) throw ce; if(re) throw re; if(ve) throw ve;
        const ids=[...new Set([...(requests||[]).map(x=>x.user_id),...(vipBenefits||[]).map(x=>x.user_id)])];
        const {data:profiles,error:pe}=ids.length?await admin.from("club_profiles").select("user_id,member_code,first_name,last_name").in("user_id",ids):{data:[],error:null};
        if(pe) throw pe;
        const member=(id)=>(profiles||[]).find(p=>p.user_id===id)||null;
        return json({ok:true,catalog:catalog||[],requests:(requests||[]).map(x=>({...x,member:member(x.user_id)})),vip_benefits:(vipBenefits||[]).map(x=>({...x,member:member(x.user_id)}))});
      }
      if(mode==="catalog_save"){
        const title=String(body.title||"").trim().slice(0,70),icon=String(body.icon||"✦").slice(0,8),description=String(body.description||"").slice(0,250),rarity=String(body.rarity||"standard");
        if(!title) return json({error:"عنوان مهر لازم است."},400);
        const {data,error}=await admin.from("club_stamp_catalog").insert({title,icon,description,rarity,active:body.active!==false,sort_order:Number(body.sort_order||0)}).select().single();
        if(error) throw error;
        return json({ok:true,stamp:data});
      }
      if(mode==="catalog_toggle"){
        const {error}=await admin.from("club_stamp_catalog").update({active:!!body.active}).eq("id",Number(body.id));
        if(error) throw error; return json({ok:true});
      }
      if(mode==="award"){
        const requestId=Number(body.request_id),stampId=Number(body.stamp_id);
        const {data:req,error:re}=await admin.from("club_stamp_requests").select("*").eq("id",requestId).eq("status","pending").maybeSingle();
        if(re) throw re; if(!req) return json({error:"درخواست پیدا نشد یا قبلاً بررسی شده."},404);
        const {data:stamp,error:se}=await admin.from("club_stamp_catalog").select("*").eq("id",stampId).eq("active",true).maybeSingle();
        if(se) throw se; if(!stamp) return json({error:"مهر انتخابی فعال نیست."},404);
        const {data:awardResult,error:awardError}=await admin.rpc("club_admin_award_stamp",{p_request_id:requestId,p_stamp_id:stampId,p_admin_id:user.id,p_note:String(body.note||"").slice(0,300)});
        if(awardError) throw awardError;
        await notifyClubMember(admin,req.user_id,"📒 مهر «"+stamp.title+"» با موفقیت به دفترچه وفاداری SOBI اضافه شد.");
        return json(awardResult||{ok:true});
      }
      if(mode==="vip_redeem"){
        const benefitId=Number(body.benefit_id);
        const bookingId=Number(body.booking_id);
        if(!Number.isInteger(benefitId)||benefitId<1) return json({error:"مزیت VIP معتبر نیست."},400);
        const {data:benefit,error:be}=await admin.from("club_vip_free_haircuts").select("id,user_id,status").eq("id",benefitId).eq("status","available").maybeSingle();
        if(be) throw be; if(!benefit) return json({error:"این اصلاح رایگان قبلاً استفاده شده یا موجود نیست."},404);
        if(bookingId){
          const {data:booking,error:bk}=await admin.from("club_appointment_slots").select("id,member_id,status").eq("id",bookingId).eq("member_id",benefit.user_id).maybeSingle();
          if(bk) throw bk; if(!booking||booking.status!=="انجام شد") return json({error:"برای ثبت استفاده، نوبت انجام‌شده همین مشتری را انتخاب کن."},400);
        }
        const {error:ue}=await admin.from("club_vip_free_haircuts").update({status:"redeemed",redeemed_booking_id:bookingId||null,redeemed_at:new Date().toISOString()}).eq("id",benefitId).eq("status","available");
        if(ue) throw ue; return json({ok:true});
      }
      if(mode==="reject"){
        const {error}=await admin.from("club_stamp_requests").update({status:"rejected",admin_note:String(body.note||"").slice(0,300),reviewed_at:new Date().toISOString()}).eq("id",Number(body.request_id)).eq("status","pending");
        if(error) throw error; return json({ok:true});
      }
      return json({error:"حالت مدیریت مهر نامعتبر است."},400);
    }

    if (action === "admin_engagement") {
      if(!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const mode=String(body.mode||"load");
      if(mode==="load"){
        const [{data:missions,error:me},{data:subs,error:se}]=await Promise.all([
          admin.from("club_engagement_missions").select("*").order("created_at",{ascending:false}),
          admin.from("club_mission_submissions").select("id,mission_id,user_id,proof_text,status,created_at").eq("status","pending").order("created_at")
        ]);
        if(me) throw me; if(se) throw se;
        const ids=[...new Set((subs||[]).map(x=>x.user_id))];
        const {data:profiles,error:pe}=ids.length?await admin.from("club_profiles").select("user_id,member_code,first_name,last_name").in("user_id",ids):{data:[],error:null};
        if(pe) throw pe;
        return json({ok:true,missions:missions||[],submissions:(subs||[]).map(x=>({...x,member:(profiles||[]).find(p=>p.user_id===x.user_id)||null}))});
      }
      if(mode==="create"){
        const title=String(body.title||"").trim().slice(0,100),description=String(body.description||"").trim().slice(0,500),reward=Math.floor(Number(body.reward_points));
        if(!title||!Number.isInteger(reward)||reward<0||reward>100000) return json({error:"عنوان یا امتیاز مأموریت معتبر نیست."},400);
        const {data,error}=await admin.from("club_engagement_missions").insert({title,description,reward_points:reward,mission_type:String(body.mission_type||"manual"),target_count:Math.max(1,Math.min(1000,Math.floor(Number(body.target_count||1)))),active:body.active!==false,starts_at:body.starts_at||null,ends_at:body.ends_at||null,created_by:user.id}).select().single();
        if(error) throw error; return json({ok:true,mission:data});
      }
      if(mode==="toggle"){
        const {error}=await admin.from("club_engagement_missions").update({active:!!body.active}).eq("id",Number(body.id));
        if(error) throw error; return json({ok:true});
      }
      if(mode==="review"){
        const id=Number(body.submission_id),decision=String(body.status||"");
        if(!["approved","rejected"].includes(decision)) return json({error:"وضعیت نامعتبر است."},400);
        const {data:sub,error:se}=await admin.from("club_mission_submissions").select("id,user_id,mission_id,status").eq("id",id).eq("status","pending").maybeSingle();
        if(se) throw se; if(!sub) return json({error:"درخواست پیدا نشد یا قبلاً بررسی شده."},404);
        const {data:mission,error:me}=await admin.from("club_engagement_missions").select("title,reward_points").eq("id",sub.mission_id).single();
        if(me) throw me;
        const {data:reviewResult,error:reviewError}=await admin.rpc("club_admin_review_mission",{p_submission_id:id,p_status:decision,p_admin_id:user.id,p_note:String(body.note||"").slice(0,300)});
        if(reviewError) throw reviewError;
        if(decision==="approved") await notifyClubMember(admin,sub.user_id,"🎯 مأموریت «"+mission.title+"» تأیید شد و "+mission.reward_points+" امتیاز دریافت کردی.");
        return json(reviewResult||{ok:true});
      }
      return json({error:"حالت مدیریت مأموریت نامعتبر است."},400);
    }

    if (action === "wallet_load") {
      const { data: assets, error: ae } = await admin.from("club_wallet_assets").select("asset_code,title,enabled,points_cost,displayed_value_toman,min_payout_toman,required_visits").order("asset_code");
      if (ae) throw ae;
      const { data: profile, error: pe } = await admin.from("club_profiles").select("member_code,first_name,last_name,total_visits,visits,points,expires_at").eq("user_id", user.id).maybeSingle();
      if (pe) throw pe;
      if (!profile) return json({ error: "پروفایل مشتری پیدا نشد." }, 404);
      const visits = Math.max(Number(profile.total_visits || 0), Number(profile.visits || 0));
      const [{ data: balances, error: be }, { data: tx, error: te }, { data: payouts, error: po }, {data: notifications,error:ne}, {data: visitRows,error:ve}, {count:bookingCount,error:bce}] = await Promise.all([
        admin.from("club_wallet_balances").select("asset_code,balance").eq("user_id", user.id),
        admin.from("club_wallet_transactions").select("id,asset_code,delta,balance_after,kind,description,created_at").eq("user_id", user.id).order("created_at", {ascending:false}).limit(100),
        admin.from("club_wallet_payouts").select("id,asset_code,units,amount_toman,status,admin_note,created_at").eq("user_id", user.id).order("created_at", {ascending:false}).limit(50),
        admin.from("club_notifications").select("id,type,title,body,related_id,created_at,read_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(30),
        admin.from("club_verified_visits").select("id,booking_id,service_name,booking_date,booking_time,completed_at,created_at").eq("user_id",user.id).order("completed_at",{ascending:false}).limit(12),
        admin.from("club_appointment_slots").select("id",{count:"exact",head:true}).eq("member_id",user.id).not("status","in",'("لغو شد","لغو شده","cancelled")')
      ]);
      for (const e of [be,te,po,ve,bce]) if (e) throw e;
      if (ne) console.error("Wallet notification query unavailable; continuing without notifications:", ne.message);
      const {data:walletSettings,error:walletSettingsError}=await admin.from("club_wallet_settings").select("config").eq("id",1).maybeSingle();
      if(walletSettingsError)console.error("Wallet settings read failed:",walletSettingsError.message);
      return json({ok:true,assets:assets||[],balances:balances||[],transactions:tx||[],payouts:payouts||[],notifications:notifications||[],visit_history:visitRows||[],bookings_count:Number(bookingCount||0),settings:walletSettings?.config||{},member:{member_code:profile.member_code,first_name:profile.first_name||"",last_name:profile.last_name||"",expires_at:profile.expires_at||null},visits,points:Number(profile.points||0),active:visits>=1});
    }

    if (action === "wallet_buy") {
      if (isAdmin) return json({error:"این عملیات برای حساب مشتری است."},403);
      const {data:walletConfigRow}=await admin.from("club_wallet_settings").select("config").eq("id",1).maybeSingle();
      const walletConfig=walletConfigRow?.config||{};
      if(walletConfig.enabled===false||walletConfig.show_buy===false)return json({error:"خرید کیف پول در حال حاضر توسط مدیریت غیرفعال شده است."},403);
      const code = String(body.asset_code || "");
      if(walletConfig.assets?.[code]?.visible===false)return json({error:"این دارایی توسط مدیریت غیرفعال شده است."},403);
      const quantity = Math.floor(Number(body.quantity));
      const key = String(body.idempotency_key || "");
      const {data,error} = await admin.rpc("club_wallet_buy",{p_user_id:user.id,p_asset_code:code,p_quantity:quantity,p_idempotency_key:key});
      if (error) return json({error:error.message},400);
      return json(data || {ok:false});
    }

    if (action === "wallet_payout") {
      if (isAdmin) return json({error:"این عملیات برای حساب مشتری است."},403);
      const {data:walletConfigRow}=await admin.from("club_wallet_settings").select("config").eq("id",1).maybeSingle();
      const walletConfig=walletConfigRow?.config||{};
      if(walletConfig.enabled===false||walletConfig.show_payout===false)return json({error:"درخواست برداشت در حال حاضر توسط مدیریت غیرفعال شده است."},403);
      const {data,error} = await admin.rpc("club_wallet_request_payout",{
        p_user_id:user.id,p_asset_code:String(body.asset_code||""),p_units:Math.floor(Number(body.units)),
        p_full_name:String(body.full_name||""),p_phone:String(body.phone||""),p_card_number:String(body.card_number||""),
        p_idempotency_key:String(body.idempotency_key||"")
      });
      if (error) return json({error:error.message},400);
      if (data?.ok) await notifyClubOwner("💳 درخواست برداشت جدید از کیف پول Sobi Barber ثبت شد. شناسه: "+data.payout_id+" • مبلغ: "+Number(data.amount_toman||0).toLocaleString("fa-IR")+" تومان");
      return json(data || {ok:false});
    }

    if (action === "admin_wallet") {
      if (!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const mode=String(body.mode||"list");
      if (mode==="design") {
        const {data,error}=await admin.from("club_wallet_settings").select("config").eq("id",1).maybeSingle();
        if(error)throw error;
        return json({ok:true,config:data?.config||{}});
      }
      if (mode==="update_design") {
        const incoming=body.config&&typeof body.config==="object"?body.config:{};
        const hex=v=>/^#[0-9a-fA-F]{6}$/.test(String(v||""));
        const https=v=>!v||(/^https:\/\//i.test(String(v))&&String(v).length<=2048);
        if(!https(incoming.hero_image_url)||!https(incoming.background_image_url))return json({error:"لینک تصویر باید HTTPS معتبر باشد."},400);
        if(incoming.gold_color&&!hex(incoming.gold_color)||incoming.surface_color&&!hex(incoming.surface_color))return json({error:"کد رنگ معتبر نیست."},400);
        const boolKeys=["enabled","show_hero","show_chart","show_assets","show_buy","show_payout","show_history","show_notifications","show_warning"];
        const config={};
        for(const k of boolKeys)config[k]=incoming[k]!==false;
        config.hero_title=String(incoming.hero_title||"کیف پول دیجیتال SOBI").slice(0,80);
        config.hero_subtitle=String(incoming.hero_subtitle||"").slice(0,180);
        config.hero_image_url=String(incoming.hero_image_url||"").slice(0,2048);
        config.background_image_url=String(incoming.background_image_url||"").slice(0,2048);
        config.gold_color=hex(incoming.gold_color)?incoming.gold_color:"#e5c16e";
        config.surface_color=hex(incoming.surface_color)?incoming.surface_color:"#17181d";
        config.chart_days=Math.max(7,Math.min(30,Math.floor(Number(incoming.chart_days)||7)));
        config.chart_mode="simulated";
        config.assets={};
        for(const code of ["SOBI","HZ","SOBI_STARS"]){
          const a=incoming.assets?.[code]||{};
          config.assets[code]={visible:a.visible!==false,accent:hex(a.accent)?a.accent:"#e5c16e",art:["crown","silver","stars"].includes(a.art)?a.art:"crown"};
        }
        const {data,error}=await admin.from("club_wallet_settings").upsert({id:1,config,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"id"}).select("config").single();
        if(error)throw error;
        return json({ok:true,config:data.config});
      }
      if (mode==="assets") {
        const {data,error}=await admin.from("club_wallet_assets").select("*").order("asset_code");
        if(error)throw error; return json({ok:true,assets:data||[]});
      }
      if (mode==="update_asset") {
        const code=String(body.asset_code||"");
        const patch={enabled:Boolean(body.enabled),points_cost:Math.max(1,Math.floor(Number(body.points_cost)||1)),displayed_value_toman:Math.max(1,Math.floor(Number(body.displayed_value_toman)||1)),min_payout_toman:Math.max(1,Math.floor(Number(body.min_payout_toman)||1)),required_visits:Math.max(1,Math.min(1000,Math.floor(Number(body.required_visits)||1))),updated_at:new Date().toISOString()};
        const {data,error}=await admin.from("club_wallet_assets").update(patch).eq("asset_code",code).select().single();
        if(error)throw error; return json({ok:true,asset:data});
      }
      if (mode==="payouts") {
        const {data,error}=await admin.from("club_wallet_payouts").select("id,member_code,asset_code,units,amount_toman,full_name,phone,card_number,status,admin_note,created_at").order("created_at",{ascending:false}).limit(200);
        if(error)throw error; return json({ok:true,payouts:data||[]});
      }
      if (mode==="review") {
        const id=Math.floor(Number(body.id)), status=String(body.status||"");
        const {data:row,error:readError}=await admin.from("club_wallet_payouts").select("user_id").eq("id",id).maybeSingle();
        if(readError)throw readError;if(!row)return json({error:"درخواست برداشت پیدا نشد."},404);
        const {data,error}=await admin.rpc("club_wallet_review_payout",{p_payout_id:id,p_status:status,p_admin_note:String(body.note||""),p_admin_id:user.id});
        if(error)throw error;
        await notifyClubMember(admin,row.user_id,status==="approved"?"درخواست برداشت شما تأیید شد. لطفاً اطلاعیه‌های باشگاه را بررسی کن.":"درخواست برداشت رد شد و موجودی به کیف پولت برگشت داده شد. "+String(body.note||""));
        return json(data||{ok:true});
      }
      return json({error:"عملیات کیف پول مدیریت نامعتبر است."},400);
    }


    if (action === "admin_find_member") {
      if (!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const q=String(body.query||"").trim();
      if(q.length<2)return json({ok:true,members:[]});
      const safe=q.replace(/[^0-9A-Za-z\\u0600-\\u06FF\\s-]/g,"").slice(0,80);
      const {data,error}=await admin.from("club_profiles")
        .select("member_code,first_name,last_name,mobile,phone,is_blocked")
        .or("member_code.ilike.%"+safe+"%,first_name.ilike.%"+safe+"%,last_name.ilike.%"+safe+"%,mobile.ilike.%"+safe+"%,phone.ilike.%"+safe+"%")
        .order("joined_at",{ascending:false}).limit(25);
      if(error)throw error;
      return json({ok:true,members:(data||[]).map(x=>({member_code:x.member_code,first_name:x.first_name,last_name:x.last_name,phone:x.mobile||x.phone||"",is_blocked:!!x.is_blocked}))});
    }

    if (action === "admin_message_status") {
      if (!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const id=Math.floor(Number(body.id)), status=String(body.status||"");
      if(!Number.isInteger(id)||id<1||!["new","reviewing","answered","closed"].includes(status))return json({error:"وضعیت یا شناسه پیام معتبر نیست."},400);
      const {error}=await admin.from("messages").update({status}).eq("id",id);
      if(error)throw error;
      return json({ok:true});
    }

    if (action === "admin_reset_member_password") {
      if (!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const code=String(body.member_code||"").trim().toUpperCase();
      if (!/^BS[A-Z0-9]{4,10}$/.test(code)) return json({error:"کد عضویت معتبر نیست."},400);
      const {data:profile,error:pe}=await admin.from("club_profiles").select("user_id,member_code,first_name,last_name").eq("member_code",code).maybeSingle();
      if(pe)throw pe;if(!profile)return json({error:"مشتری پیدا نشد."},404);
      const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
      const bytes=crypto.getRandomValues(new Uint8Array(18));
      const temporary=Array.from(bytes).map(x=>alphabet[x%alphabet.length]).join("");
      const {error:authReset}=await admin.auth.admin.updateUserById(profile.user_id,{password:temporary});
      if(authReset)throw authReset;
      const {error:flagError}=await admin.from("club_profiles").update({must_reset_password:true}).eq("user_id",profile.user_id);
      if(flagError)throw flagError;
      return json({ok:true,member_code:code,temporary_password:temporary,must_reset_password:true});
    }

    if (action === "member_change_temporary_password") {
      if (isAdmin) return json({error:"این عملیات برای حساب مشتری است."},403);
      const password=String(body.new_password||"");
      if(password.length<10||password.length>128) return json({error:"رمز جدید باید حداقل ۱۰ نویسه داشته باشد."},400);
      const {data:profile,error:pe}=await admin.from("club_profiles").select("must_reset_password").eq("user_id",user.id).maybeSingle();
      if(pe)throw pe;if(!profile?.must_reset_password)return json({error:"برای این حساب تغییر اجباری رمز فعال نیست."},409);
      const {error:authReset}=await admin.auth.admin.updateUserById(user.id,{password});
      if(authReset)throw authReset;
      const {error:flagError}=await admin.from("club_profiles").update({must_reset_password:false}).eq("user_id",user.id);
      if(flagError)throw flagError;
      return json({ok:true});
    }

    if (action === "weekly_leaderboard") {
      const week = body.week ? String(body.week) : new Date().toISOString().slice(0,10);
      const { data, error } = await admin.rpc("club_weekly_leaderboard", { p_week: week });
      if (error) throw error;
      return json({ ok: true, week, leaderboard: data || [] });
    }
    if (action === "monthly_leaderboard") {
      const month = body.month ? String(body.month) : new Date().toISOString().slice(0,7)+"-01";
      const { data, error } = await admin.rpc("club_monthly_leaderboard", { p_month: month });
      if (error) throw error;
      return json({ ok: true, month, leaderboard: data || [] });
    }
    if (action === "monthly_awards") {
      const { data, error } = await admin.from("club_monthly_awards").select("id,award_month,rank,title,points_awarded,discount_percent,coupon_code,redeemed_at,created_at").eq("member_user_id", user.id).order("award_month", { ascending: false }).limit(50);
      if (error) throw error;
      return json({ ok: true, awards: data || [] });
    }
    if (action === "admin_monthly_awards") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      if (String(body.mode || "list") === "award") {
        const { data, error } = await admin.rpc("club_admin_award_monthly_top3", { p_month: String(body.month || "") });
        if (error) throw error;
        return json(data || { ok: false });
      }
      const { data, error } = await admin.from("club_monthly_awards").select("id,award_month,member_code,rank,title,discount_percent,points_awarded,coupon_code,redeemed_at").order("award_month", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ ok: true, awards: data || [] });
    }
    if (action === "admin_member_manage") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const code = String(body.member_code || "").trim().toUpperCase(), mode = String(body.mode || "");
      if (!/^BS[A-Z0-9]{4,10}$/.test(code)) return json({ error: "کد عضویت معتبر نیست." }, 400);
      const { data: profile, error: readError } = await admin.from("club_profiles").select("user_id,member_code,points,club_data,is_blocked,blocked_reason,blocked_until,is_deleted,expires_at").eq("member_code", code).maybeSingle();
      if (readError) throw readError;
      if (!profile) return json({ error: "مشتری پیدا نشد." }, 404);
      const previous = profile.club_data || {}, clientState = previous.client_state || {}, member = clientState.user || {};
      if (mode === "leaderboard_archive") {
        const archived = body.archived === true;
        const reason = archived ? String(body.reason || "خروج از جدول برترین‌های هفتگی توسط مدیریت").slice(0,300) : null;
        const { error } = await admin.from("club_profiles").update({
          weekly_leaderboard_archived: archived,
          weekly_leaderboard_archived_at: archived ? new Date().toISOString() : null,
          weekly_leaderboard_archived_reason: reason
        }).eq("user_id", profile.user_id);
        if (error) throw error;
        return json({ ok: true, weekly_leaderboard_archived: archived });
      }
      if (mode === "stamp") {
        const title = String(body.title || "مهر وفاداری SOBI").trim().slice(0,80);
        if (!title) return json({ error: "عنوان مهر را وارد کن." }, 400);
        const stamps = Array.isArray(member.adminStamps) ? member.adminStamps.slice(0,99) : [];
        stamps.push({ title, date: new Date().toISOString(), by: "admin" });
        const { error } = await admin.from("club_profiles").update({ club_data: { ...previous, client_state: { ...clientState, user: { ...member, adminStamps: stamps } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        return json({ ok: true, stamps });
      }
      if (mode === "popularity") {
        const value = Math.max(-100, Math.min(100, Math.floor(Number(body.value) || 0)));
        const { error } = await admin.from("club_profiles").update({ club_data: { ...previous, client_state: { ...clientState, user: { ...member, popularityAdmin: value } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        return json({ ok: true, popularityAdmin: value });
      }
      if (mode === "block") {
        const blocked = Boolean(body.blocked), reason = blocked ? String(body.reason || "مسدودشده توسط مدیریت").slice(0,300) : null;
        const { error } = await admin.from("club_profiles").update({ is_blocked: blocked, blocked_until: null, blocked_reason: reason, club_data: { ...previous, client_state: { ...clientState, user: { ...member, isBlocked: blocked } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        if (blocked) { const { error: revokeError } = await admin.rpc("club_admin_revoke_member_sessions", { p_user_id: profile.user_id }); if (revokeError) console.error("session revoke failed", revokeError.message); }
        return json({ ok: true, is_blocked: blocked });
      }
      if (mode === "temp_block") {
        const days = Number(body.days);
        if (![1,7,30].includes(days)) return json({ error: "مدت مسدودیت باید ۱، ۷ یا ۳۰ روز باشد." }, 400);
        const until = new Date(Date.now() + days * 86400000).toISOString();
        const reason = String(body.reason || "مسدودیت موقت توسط مدیریت").slice(0,300);
        const { error } = await admin.from("club_profiles").update({ is_blocked: true, blocked_until: until, blocked_reason: reason, club_data: { ...previous, client_state: { ...clientState, user: { ...member, isBlocked: true } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        const { error: revokeError } = await admin.rpc("club_admin_revoke_member_sessions", { p_user_id: profile.user_id }); if (revokeError) console.error("session revoke failed", revokeError.message);
        return json({ ok: true, blocked_until: until });
      }
      if (mode === "soft_delete") {
        const reason = String(body.reason || "غیرفعال‌سازی توسط مدیریت").slice(0,300);
        const { error } = await admin.from("club_profiles").update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_reason: reason, is_blocked: true, blocked_until: null, blocked_reason: reason, club_data: { ...previous, client_state: { ...clientState, user: { ...member, isBlocked: true, isDeleted: true } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        const { error: revokeError } = await admin.rpc("club_admin_revoke_member_sessions", { p_user_id: profile.user_id }); if (revokeError) console.error("session revoke failed", revokeError.message);
        return json({ ok: true, is_deleted: true });
      }
      if (mode === "restore") {
        const { error } = await admin.from("club_profiles").update({ is_deleted: false, deleted_at: null, deleted_reason: null, is_blocked: false, blocked_until: null, blocked_reason: null, club_data: { ...previous, client_state: { ...clientState, user: { ...member, isBlocked: false, isDeleted: false } } } }).eq("user_id", profile.user_id);
        if (error) throw error;
        return json({ ok: true, restored: true });
      }
      if (mode === "points") {
        const value = Math.floor(Number(body.value));
        if (!Number.isInteger(value) || value === 0 || Math.abs(value) > 100000) return json({ error: "مقدار امتیاز معتبر نیست." }, 400);
        const { data: balance, error } = await admin.rpc("club_apply_points", { p_user_id: profile.user_id, p_delta: value });
        if (error) throw error;
        const { error: txError } = await admin.from("point_transactions").insert({ member_id: profile.user_id, amount: value, description: String(body.reason || "تغییر امتیاز توسط مدیریت").slice(0,200) });
        if (txError) console.error("admin point history write failed", txError.message);
        return json({ ok: true, points: balance });
      }
      return json({ error: "عملیات مدیریت عضو ناشناخته است." }, 400);
    }
    if (action === "customer_booking_cancel") {
      if (isAdmin) return json({ error: "این عملیات برای حساب مشتری است." }, 403);
      const id = Number(body.id);
      if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه نوبت معتبر نیست." }, 400);
      const { data: booking, error: readError } = await admin.from("club_appointment_slots").select("id,member_id,booking_date,booking_time,status,service_name").eq("id", id).eq("member_id", user.id).maybeSingle();
      if (readError) throw readError;
      if (!booking) return json({ error: "نوبت پیدا نشد." }, 404);
      if (["لغو شد","لغو شده","cancelled","انجام شد"].includes(String(booking.status))) return json({ error: "این نوبت قابل لغو نیست." }, 409);
      const start = new Date(String(booking.booking_date) + "T" + String(booking.booking_time).slice(0,8) + "+03:30");
      if (start.getTime() <= Date.now()) return json({ error: "زمان شروع نوبت گذشته و دیگر قابل لغو نیست." }, 409);
      const { error } = await admin.from("club_appointment_slots").update({ status: "لغو شد" }).eq("id", id).eq("member_id", user.id);
      if (error) throw error;
      await admin.from("club_notifications").insert({ user_id: user.id, type: "appointment", title: "نوبت لغو شد", body: "درخواست لغو نوبت «" + String(booking.service_name) + "» ثبت شد.", related_id: String(id) });
      return json({ ok: true });
    }

    if (action === "payment_card") {
      const { data: settings, error } = await admin.from("club_settings").select("app_state").eq("id", 1).maybeSingle();
      if (error) throw error;
      return json({ ok: true, card_number: String(settings?.app_state?.paymentCardNumber || "") });
    }

    if (action === "admin_payment_card") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const card = String(body.card_number || "").replace(/[\s-]/g, "").slice(0, 32);
      if (card && !/^\d{16}$/.test(card)) return json({ error: "شماره کارت باید ۱۶ رقم باشد." }, 400);
      const { data: settings, error: readError } = await admin.from("club_settings").select("app_state").eq("id", 1).maybeSingle();
      if (readError) throw readError;
      const state = settings?.app_state && typeof settings.app_state === "object" ? settings.app_state : {};
      const { error } = await admin.from("club_settings").upsert({ id: 1, app_state: { ...state, paymentCardNumber: card }, updated_at: new Date().toISOString() }, { onConflict: "id" });
      if (error) throw error;
      return json({ ok: true, card_number: card });
    }

    if (action === "payment_create") {
      if (isAdmin) return json({ error: "این عملیات برای حساب مشتری است." }, 403);
      const bookingId = Number(body.booking_id);
      const amount = Math.floor(Number(body.amount_toman));
      if (!Number.isSafeInteger(bookingId) || bookingId < 1 || !Number.isSafeInteger(amount) || amount < 0) return json({ error: "اطلاعات نوبت یا مبلغ معتبر نیست." }, 400);
      const { data: booking, error: bookingError } = await admin.from("club_appointment_slots").select("id,member_id,member_code,status,service_name,booking_date,booking_time").eq("id", bookingId).eq("member_id", user.id).maybeSingle();
      if (bookingError) throw bookingError;
      if (!booking) return json({ error: "نوبت متعلق به این حساب نیست یا پیدا نشد." }, 404);
      if (booking.status === "تأیید شد" || booking.status === "تایید شد") return json({ error: "این نوبت قبلاً تأیید شده است." }, 409);
      const { data: settings, error: settingsError } = await admin.from("club_settings").select("app_state").eq("id", 1).maybeSingle();
      if (settingsError) throw settingsError;
      if (!String(settings?.app_state?.paymentCardNumber || "")) return json({ error: "شماره کارت هنوز توسط مدیریت ثبت نشده است." }, 409);
      const serviceList = Array.isArray(settings?.app_state?.services) ? settings.app_state.services : [];
      const service = serviceList.find((item: any) => String(item?.name || "").trim() === String(booking.service_name || "").trim());
      if (!service) return json({ error: "قیمت این خدمت در تنظیمات پیدا نشد؛ مدیریت باید خدمات را بررسی کند." }, 409);
      const priceText = String(service.price || "");
      const asciiPrice = priceText.replace(/[۰-۹]/g, (d: string) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d: string) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const priceDigits = Number(asciiPrice.replace(/[^0-9]/g, ""));
      const multiplier = /میلیون/.test(priceText) ? 1000000 : /هزار/.test(priceText) ? 1000 : 1;
      const expectedAmount = Math.round(priceDigits * multiplier);
      if (!Number.isSafeInteger(expectedAmount) || expectedAmount < 1 || amount !== expectedAmount) return json({ error: "مبلغ پرداخت با قیمت ثبت‌شده خدمت مطابقت ندارد." }, 400);
      const { data: priorPayment, error: priorError } = await admin.from("club_booking_payments").select("id,status").eq("booking_id", booking.id).maybeSingle();
      if (priorError) throw priorError;
      if (priorPayment && ["approved", "rejected"].includes(String(priorPayment.status))) return json({ error: "وضعیت پرداخت این نوبت نهایی شده است." }, 409);
      const { data: payment, error } = await admin.from("club_booking_payments").upsert({
        booking_id: booking.id, member_id: user.id, member_code: booking.member_code,
        amount_toman: expectedAmount, status: priorPayment?.status === "under_review" ? "under_review" : "awaiting_receipt", updated_at: new Date().toISOString()
      }, { onConflict: "booking_id" }).select("id,booking_id,amount_toman,status").single();
      if (error) throw error;
      return json({ ok: true, payment, card_number: String(settings.app_state.paymentCardNumber) });
    }

    if (action === "my_payments") {
      if (isAdmin) return json({ error: "این بخش برای حساب مشتری است." }, 403);
      const { data: payments, error } = await admin.from("club_booking_payments")
        .select("id,booking_id,amount_toman,status,created_at,updated_at,customer_note")
        .eq("member_id", user.id).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return json({ ok: true, payments: payments || [] });
    }

    if (action === "payment_receipt") {
      const paymentId = Number(body.payment_id);
      if (!Number.isSafeInteger(paymentId) || paymentId < 1) return json({ error: "شناسه پرداخت معتبر نیست." }, 400);
      const { data: payment, error: paymentError } = await admin.from("club_booking_payments").select("id,member_id,status,booking_id,member_code").eq("id", paymentId).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || (!isAdmin && payment.member_id !== user.id)) return json({ error: "پرداخت پیدا نشد." }, 404);
      if (payment.status === "approved" || payment.status === "rejected") return json({ error: "این پرداخت قبلاً بررسی نهایی شده است." }, 409);
      let receiptPath = "";
      if (body.receipt_base64) {
        const mime = String(body.mime_type || "");
        if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return json({ error: "فرمت رسید باید JPG، PNG یا WEBP باشد." }, 400);
        const raw = String(body.receipt_base64).replace(/^data:[^,]+,/, "");
        if (raw.length > 11_200_000) return json({ error: "حجم رسید بیشتر از ۸ مگابایت است." }, 413);
        const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
        if (bytes.byteLength > 8 * 1024 * 1024) return json({ error: "حجم رسید بیشتر از ۸ مگابایت است." }, 413);
        receiptPath = payment.booking_id + "/" + crypto.randomUUID() + (mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg");
        const { error: uploadError } = await admin.storage.from("payment-receipts").upload(receiptPath, bytes, { contentType: mime, upsert: false });
        if (uploadError) throw uploadError;
      } else if (!body.telegram_file_id) return json({ error: "تصویر رسید ارسال نشده است." }, 400);
      const update: any = { status: "under_review", updated_at: new Date().toISOString(), customer_note: String(body.customer_note || "").slice(0, 500) };
      if (receiptPath) update.receipt_path = receiptPath;
      if (body.telegram_file_id) update.telegram_file_id = String(body.telegram_file_id).slice(0, 512);
      const { error } = await admin.from("club_booking_payments").update(update).eq("id", paymentId);
      if (error) throw error;
      await notifyClubOwner("🧾 رسید پرداخت جدید\nپرداخت #" + paymentId + " | نوبت #" + payment.booking_id + "\nعضویت: " + payment.member_code + "\nبرای بررسی وارد پنل مدیریت شو.");
      return json({ ok: true, status: "under_review" });
    }

    if (action === "admin_payments") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const { data: rows, error } = await admin.from("club_booking_payments")
        .select("*,booking:club_appointment_slots(id,service_name,booking_date,booking_time,status),member:club_profiles(first_name,last_name,member_code)")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const payments = [];
      for (const row of rows || []) {
        let receipt_url = null;
        if (row.receipt_path) {
          const { data: signed } = await admin.storage.from("payment-receipts").createSignedUrl(row.receipt_path, 300);
          receipt_url = signed?.signedUrl || null;
        }
        payments.push({ ...row, receipt_url });
      }
      return json({ ok: true, payments });
    }

    if (action === "admin_payment_review") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const paymentId = Number(body.payment_id);
      const decision = String(body.decision || "");
      if (!Number.isSafeInteger(paymentId) || paymentId < 1 || !["approve", "reject"].includes(decision)) return json({ error: "درخواست بررسی معتبر نیست." }, 400);
      const { data: payment, error: paymentError } = await admin.from("club_booking_payments").select("*").eq("id", paymentId).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment) return json({ error: "پرداخت پیدا نشد." }, 404);
      if (payment.status === "approved" || payment.status === "rejected") return json({ error: "این پرداخت قبلاً بررسی شده است." }, 409);
      const nextStatus = decision === "approve" ? "approved" : "rejected";
      const { data: updated, error } = await admin.from("club_booking_payments").update({
        status: nextStatus, admin_note: String(body.admin_note || "").slice(0, 500),
        reviewed_at: new Date().toISOString(), reviewed_by: user.id, updated_at: new Date().toISOString()
      }).eq("id", paymentId).in("status", ["awaiting_receipt", "under_review"]).select("id").maybeSingle();
      if (error) throw error;
      if (!updated) return json({ error: "پرداخت هم‌زمان بررسی شده است." }, 409);
      if (decision === "approve") {
        const { error: bookingUpdateError } = await admin.from("club_appointment_slots").update({ status: "تأیید شد" }).eq("id", payment.booking_id).eq("member_id", payment.member_id);
        if (bookingUpdateError) throw bookingUpdateError;
      }
      const { data: link } = await admin.from("telegram_member_links").select("chat_id").eq("member_user_id", payment.member_id).maybeSingle();
      const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
      if (link?.chat_id && botToken) {
        const msg = decision === "approve"
          ? "✅ پرداخت نوبت #" + payment.booking_id + " تأیید شد و نوبتت ثبت نهایی شد."
          : "❌ پرداخت نوبت #" + payment.booking_id + " تأیید نشد. برای پیگیری با مدیریت تماس بگیر.";
        try { await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: link.chat_id, text: msg }) }); } catch (e) { console.error("payment notification failed", e); }
      }
      return json({ ok: true, status: nextStatus });
    }

    if (action === "member_card") {
      const { data: profile, error } = await admin.from("club_profiles").select("first_name,last_name,member_code,points,total_visits,visits,expires_at,joined_at,club_data,is_blocked,popularity_admin_adjustment,card_credit_balance,avatar_url").eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!profile) return json({ error: "پروفایل عضویت پیدا نشد." }, 404);
      const visits = Math.max(0, Number(profile.total_visits || profile.visits || profile.club_data?.client_state?.user?.visits || 0));
      const popularityAdmin = Number(profile.popularity_admin_adjustment ?? profile.club_data?.client_state?.user?.popularityAdmin ?? 0);
      const popularity = Math.max(1, Math.min(100, Math.floor(Number(profile.points || 0)/200) + visits*2 + popularityAdmin));
      const points = Number(profile.points || 0);
      const level = points >= 15000 ? "VIP الماسی" : points >= 10000 ? "پلاتینیوم" : points >= 7500 ? "یاقوتی" : points >= 5000 ? "الماسی" : points >= 3000 ? "طلایی" : points >= 1000 ? "نقره‌ای" : points >= 500 ? "برنزی" : "تازه‌وارد";
      return json({ ok: true, card: { ...profile, visits, popularity, card_credit_balance: Number(profile.card_credit_balance || 0), level, admin_stamps: profile.club_data?.client_state?.user?.adminStamps || [] } });
    }

    if (action === "profile_update") {
      if (isAdmin) return json({ error: "این عملیات مخصوص حساب مشتری است." }, 403);
      const first = String(body.first_name || "").trim().slice(0,80);
      const last = String(body.last_name || "").trim().slice(0,80);
      const phone = String(body.phone || "").trim().slice(0,30);
      const avatarUrl = body.avatar_url == null ? null : String(body.avatar_url).trim();
      if (!first || !last) return json({ error: "نام و نام خانوادگی الزامی است." }, 400);
      if (avatarUrl && (!avatarUrl.startsWith("https://ujqhacwwyngywvnzzzci.supabase.co/storage/v1/object/public/profile-photos/" + user.id + "/"))) {
        return json({ error: "آدرس تصویر پروفایل معتبر نیست." }, 400);
      }
      const { data: updated, error } = await admin.from("club_profiles").update({
        first_name:first,last_name:last,full_name:(first+" "+last).trim(),
        phone:phone||null,mobile:phone||null,avatar_url:avatarUrl
      }).eq("user_id",user.id).select("first_name,last_name,mobile,avatar_url").single();
      if (error) throw error;
      return json({ok:true,profile:{first_name:updated.first_name,last_name:updated.last_name,phone:updated.mobile||"",avatar_url:updated.avatar_url||""}});
    }

    if (action === "admin_customer_history") {
      if (!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const code=String(body.member_code||"").trim().toUpperCase();
      if (!/^BS[A-Z0-9]{4,10}$/.test(code)) return json({error:"کد عضویت معتبر نیست."},400);
      const {data:p,error:pe}=await admin.from("club_profiles").select("user_id,member_code,first_name,last_name,mobile,points,total_visits,visits,joined_at,expires_at,is_blocked,avatar_url,card_credit_balance").eq("member_code",code).maybeSingle();
      if(pe)throw pe;
      if(!p)return json({error:"مشتری پیدا نشد."},404);
      const [b,pt,v,cr,msg]=await Promise.all([
        admin.from("club_appointment_slots").select("id,service_name,booking_date,booking_time,status,note,created_at").eq("member_id",p.user_id).order("booking_date",{ascending:false}).limit(300),
        admin.from("point_transactions").select("id,amount,description,created_at").eq("member_id",p.user_id).order("created_at",{ascending:false}).limit(500),
        admin.from("visit_logs").select("id,entered_at,exited_at,created_at").eq("member_id",p.user_id).order("created_at",{ascending:false}).limit(300),
        admin.from("card_credit_transactions").select("id,amount,balance_after,reason,created_at").eq("member_user_id",p.user_id).order("created_at",{ascending:false}).limit(300),
        admin.from("messages").select("id,message,reply,read_by_admin,read_by_member,created_at").eq("member_id",p.user_id).order("created_at",{ascending:false}).limit(300)
      ]);
      for(const x of [b,pt,v,cr,msg])if(x.error)throw x.error;
      return json({ok:true,member:{member_code:p.member_code,first_name:p.first_name,last_name:p.last_name,phone:p.mobile||"",points:p.points,visits:Number(p.total_visits??p.visits??0),joined_at:p.joined_at,expires_at:p.expires_at,is_blocked:p.is_blocked,avatar_url:p.avatar_url||"",card_credit_balance:Number(p.card_credit_balance||0)},bookings:b.data||[],points_history:pt.data||[],visits_history:v.data||[],credit_history:cr.data||[],messages:msg.data||[]});
    }

    if (action === "public_raffles") {
      const { data: raffles, error } = await admin.from("club_raffles").select("id,title,prize_description,draw_at,status,winner_name,winner_member_code,scope").in("status", ["scheduled", "completed"]).order("draw_at", { ascending: true }).limit(30);
      if (error) throw error;
      const ids = (raffles || []).map((x: any) => x.id);
      let counts: Record<string, number> = {};
      let mine: Record<string, string> = {};
      if (ids.length) {
        const { data: entries, error: entryError } = await admin.from("club_raffle_entries").select("raffle_id,entry_status,member_user_id").in("raffle_id", ids);
        if (entryError) throw entryError;
        for (const entry of entries || []) {
          const key=String(entry.raffle_id);
          if(entry.entry_status==="approved") counts[key]=(counts[key]||0)+1;
          if(entry.member_user_id===user.id) mine[key]=entry.entry_status;
        }
      }
      return json({ ok: true, raffles: (raffles || []).map((x: any) => ({ ...x, entries_count: counts[String(x.id)] || 0, my_status: mine[String(x.id)] || null })) });
    }

    if (action === "customer_raffle_request") {
      if (isAdmin) return json({ error: "این درخواست مخصوص حساب مشتری است." }, 403);
      const id=Number(body.id);
      if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی معتبر نیست."},400);
      const {data:raffle,error:raffleError}=await admin.from("club_raffles").select("id,status,draw_at,scope").eq("id",id).maybeSingle();
      if(raffleError)throw raffleError;
      if(!raffle||raffle.status!=="scheduled"||!raffle.draw_at||new Date(raffle.draw_at).getTime()<=Date.now())return json({error:"مهلت شرکت در این قرعه‌کشی به پایان رسیده است."},400);
      const {data:profile,error:profileError}=await admin.from("club_profiles").select("user_id,member_code,first_name,last_name,is_blocked").eq("user_id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile||profile.is_blocked)return json({error:"حساب عضویت واجد شرایط شرکت نیست."},403);
      const {data:existing,error:existingError}=await admin.from("club_raffle_entries").select("entry_status").eq("raffle_id",id).eq("member_user_id",user.id).maybeSingle();
      if(existingError)throw existingError;
      if(existing){
        if(existing.entry_status==="rejected"||existing.entry_status==="excluded")return json({error:"درخواست شرکت شما برای این قرعه‌کشی پذیرفته نمی‌شود."},403);
        return json({ok:true,entry_status:existing.entry_status,already_requested:true});
      }
      if(raffle.scope==="selected")return json({error:"این قرعه‌کشی فقط برای اعضای انتخاب‌شده است."},403);
      const displayName=(String(profile.first_name||"عضو")+" "+(String(profile.last_name||"").slice(0,1)?String(profile.last_name).slice(0,1)+".":"")).trim();
      const {error:insertError}=await admin.from("club_raffle_entries").insert({raffle_id:id,member_user_id:user.id,member_code:profile.member_code,display_name:displayName,entry_status:"pending",entry_source:"customer"});
      if(insertError){if(insertError.code==="23505")return json({ok:true,already_requested:true});throw insertError;}
      return json({ok:true,entry_status:"pending"});
    }

    if (action === "telegram_link_status") {
      const { data: link, error } = await admin.from("telegram_member_links")
        .select("telegram_user_id,linked_at").eq("member_user_id", user.id).maybeSingle();
      if (error) throw error;
      return json({ ok: true, linked: !!link, linked_at: link?.linked_at || null });
    }

    if (action === "telegram_link_code") {
      if (isAdmin) return json({ error: "اتصال تلگرام برای حساب مشتری است." }, 403);
      const { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) return json({ error: "پروفایل عضویت پیدا نشد." }, 404);
      const { data: existing, error: existingError } = await admin.from("telegram_member_links")
        .select("telegram_user_id").eq("member_user_id", user.id).maybeSingle();
      if (existingError) throw existingError;
      if (existing) return json({ error: "این حساب قبلاً به تلگرام متصل شده است." }, 409);
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const code = Array.from(bytes).map((b: number) => alphabet[b % alphabet.length]).join("");
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { error: insertError } = await admin.from("telegram_link_codes").insert({
        code, member_user_id: user.id, expires_at: expiresAt
      });
      if (insertError) throw insertError;
      return json({ ok: true, code, expires_at: expiresAt, bot_url: "https://t.me/SobiBarberClubBot" });
    }

    if (action === "admin_mystery_box") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const mode = String(body.mode || "list");
      if (mode === "list") {
        const [{ data: settings, error: settingsError }, { data: prizes, error: prizesError }, { data: rewards, error: rewardsError }] = await Promise.all([
          admin.from("club_mystery_box_settings").select("*").eq("id", 1).maybeSingle(),
          admin.from("club_mystery_box_prizes").select("*").order("id", { ascending: true }),
          admin.from("rewards").select("id,name,active").eq("active", true).order("id", { ascending: true })
        ]);
        if (settingsError) throw settingsError;
        if (prizesError) throw prizesError;
        if (rewardsError) throw rewardsError;
        return json({ ok: true, settings, prizes: prizes || [], rewards: rewards || [] });
      }
      if (mode === "settings") {
        const enabled = Boolean(body.enabled);
        const cooldown = Math.floor(Number(body.cooldown_days || 7));
        if (!Number.isInteger(cooldown) || cooldown < 1 || cooldown > 365) return json({ error: "فاصله دریافت باید بین ۱ تا ۳۶۵ روز باشد." }, 400);
        if (enabled) {
          const { data: active, error } = await admin.from("club_mystery_box_prizes").select("probability").eq("active", true);
          if (error) throw error;
          const total = (active || []).reduce((sum: number, p: any) => sum + Number(p.probability || 0), 0);
          if (Math.abs(total - 100) > 0.01) return json({ error: "برای فعال‌سازی، مجموع احتمال جایزه‌های فعال باید دقیقاً ۱۰۰ درصد باشد." }, 400);
          if (!active?.length) return json({ error: "ابتدا حداقل یک جایزه فعال اضافه کن." }, 400);
        }
        const { data, error } = await admin.from("club_mystery_box_settings")
          .upsert({ id: 1, enabled, cooldown_days: cooldown, updated_at: new Date().toISOString() }, { onConflict: "id" }).select("*").single();
        if (error) throw error;
        return json({ ok: true, settings: data });
      }
      if (mode === "add_prize") {
        const title = String(body.title || "").trim().slice(0, 100);
        const prizeType = String(body.prize_type || "points");
        const points = Math.floor(Number(body.points || 0));
        const probability = Number(body.probability);
        const rewardId = body.reward_id == null || body.reward_id === "" ? null : Number(body.reward_id);
        if (!title || !["points", "reward"].includes(prizeType) || !Number.isFinite(probability) || probability <= 0 || probability > 100) return json({ error: "عنوان، نوع و احتمال جایزه معتبر نیست." }, 400);
        if (prizeType === "points" && (!Number.isInteger(points) || points < 0)) return json({ error: "امتیاز جایزه معتبر نیست." }, 400);
        if (prizeType === "reward") {
          if (!Number.isInteger(rewardId) || rewardId < 1) return json({ error: "برای جایزه غیرامتیازی، یک جایزه ثبت‌شده انتخاب کن." }, 400);
          const { data: reward, error } = await admin.from("rewards").select("id,active").eq("id", rewardId).maybeSingle();
          if (error) throw error;
          if (!reward?.active) return json({ error: "جایزه انتخاب‌شده وجود ندارد یا غیرفعال است." }, 404);
        }
        const { data, error } = await admin.from("club_mystery_box_prizes").insert({
          title, prize_type: prizeType, points: prizeType === "points" ? points : 0,
          reward_id: prizeType === "reward" ? rewardId : null, probability, active: true
        }).select("*").single();
        if (error) throw error;
        return json({ ok: true, prize: data });
      }
      if (mode === "update_prize") {
        const id = Number(body.id), probability = Number(body.probability);
        const title = String(body.title || "").trim().slice(0, 100);
        const points = Math.floor(Number(body.points || 0));
        if (!Number.isInteger(id) || id < 1 || !title || !Number.isFinite(probability) || probability < 0 || probability > 100 || !Number.isInteger(points) || points < 0) {
          return json({ error: "عنوان، مقدار و احتمال جایزه معتبر نیست." }, 400);
        }
        const { data, error } = await admin.from("club_mystery_box_prizes")
          .update({ title, probability, points }).eq("id", id).select("*").single();
        if (error) throw error;
        return json({ ok: true, prize: data });
      }
      if (mode === "toggle_prize") {
        const id = Number(body.id), active = Boolean(body.active);
        if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه جایزه نامعتبر است." }, 400);
        const { error } = await admin.from("club_mystery_box_prizes").update({ active }).eq("id", id);
        if (error) throw error;
        return json({ ok: true });
      }
      if (mode === "delete_prize") {
        const id = Number(body.id);
        if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه جایزه نامعتبر است." }, 400);
        const { error } = await admin.from("club_mystery_box_prizes").delete().eq("id", id);
        if (error) throw error;
        return json({ ok: true });
      }
      return json({ error: "عملیات جعبه شانس نامعتبر است." }, 400);
    }

    if (action === "mystery_box_status") {
      const { data: settings, error: settingsError } = await admin.from("club_mystery_box_settings").select("*").eq("id", 1).maybeSingle();
      if (settingsError) throw settingsError;
      const { data: latest, error: claimError } = await admin.from("club_mystery_box_claims")
        .select("claimed_at").eq("user_id", user.id).order("claimed_at", { ascending: false }).limit(1).maybeSingle();
      if (claimError) throw claimError;
      const cooldownDays = Number(settings?.cooldown_days || 7);
      const nextAt = latest ? new Date(new Date(latest.claimed_at).getTime() + cooldownDays * 86400000).toISOString() : null;
      const available = !!settings?.enabled && (!nextAt || new Date(nextAt).getTime() <= Date.now());
      return json({ ok: true, enabled: !!settings?.enabled, cooldown_days: cooldownDays, available, next_available_at: nextAt });
    }

    if (action === "mystery_box_open") {
      if (isAdmin) return json({ error: "این قابلیت برای حساب مشتری است." }, 403);
      const { data: profile, error: profileError } = await admin.from("club_profiles").select("user_id").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) return json({ error: "پروفایل عضویت پیدا نشد." }, 404);
      const { data, error } = await admin.rpc("club_open_mystery_box", { p_user_id: user.id });
      if (error) return json({ error: error.message || "باز کردن جعبه شانس ناموفق بود." }, 400);
      const { data: link } = await admin.from("telegram_member_links").select("chat_id").eq("member_user_id", user.id).maybeSingle();
      const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
      if (link?.chat_id && botToken && data?.prize) {
        try {
          const message = data.prize.prize_type === "points"
            ? "🎁 جعبه شانس SOBI BARBER\\nجایزه تو: " + data.prize.title + "\\n+" + Number(data.prize.points || 0) + " امتیاز"
            : "🎁 جعبه شانس SOBI BARBER\\nجایزه تو: " + data.prize.title + "\\nبرای دریافت جایزه با مدیریت هماهنگ کن.";
          await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: link.chat_id, text: message })
          });
        } catch (notifyError) { console.error("mystery box Telegram notification failed:", notifyError); }
      }
      return json(data || { ok: false });
    }

    if (action === "admin_raffles") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const mode = String(body.mode || "list");
      const id = Number(body.id);
      if (mode === "list") {
        const { data: raffles, error } = await admin.from("club_raffles").select("*").order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        const ids = (raffles || []).map((r: any) => r.id);
        let counts: Record<string, any> = {};
        if (ids.length) {
          const { data: entries, error: entryError } = await admin.from("club_raffle_entries").select("raffle_id,entry_status").in("raffle_id", ids);
          if (entryError) throw entryError;
          for (const e of entries || []) {
            const key=String(e.raffle_id); counts[key]=counts[key]||{pending:0,approved:0,rejected:0,excluded:0};
            counts[key][e.entry_status]=(counts[key][e.entry_status]||0)+1;
          }
        }
        return json({ ok: true, raffles: (raffles || []).map((r: any) => ({ ...r, entry_counts: counts[String(r.id)] || {pending:0,approved:0,rejected:0,excluded:0} })) });
      }
      if (mode === "archive" || mode === "unarchive") {
        if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه قرعه‌کشی نامعتبر است." }, 400);
        const { data: raffle, error: readError } = await admin.from("club_raffles")
          .select("id,status,draw_at,winner_user_id").eq("id", id).maybeSingle();
        if (readError) throw readError;
        if (!raffle) return json({ error: "قرعه‌کشی پیدا نشد." }, 404);
        if (mode === "archive") {
          if (raffle.status === "archived") return json({ ok: true, status: "archived" });
          const { error } = await admin.from("club_raffles").update({ status: "archived" }).eq("id", id);
          if (error) throw error;
          return json({ ok: true, status: "archived" });
        }
        const restoredStatus = raffle.winner_user_id ? "completed" :
          (new Date(raffle.draw_at).getTime() <= Date.now() ? "completed" : "scheduled");
        const { error } = await admin.from("club_raffles").update({ status: restoredStatus }).eq("id", id).eq("status", "archived");
        if (error) throw error;
        return json({ ok: true, status: restoredStatus });
      }
      if (mode === "entries") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const {data:entries,error}=await admin.from("club_raffle_entries").select("*").eq("raffle_id",id).order("created_at",{ascending:false});
        if(error)throw error;
        return json({ok:true,entries:entries||[]});
      }
      if (mode === "create") {
        const title=String(body.title||"").trim().slice(0,120);
        const prizeDescription=String(body.prize_description||"").trim().slice(0,500);
        const drawAt=new Date(String(body.draw_at||""));
        const scope=String(body.scope||"all");
        if(!title||!Number.isFinite(drawAt.getTime())||drawAt.getTime()<Date.now()+60000||!["all","selected"].includes(scope))return json({error:"عنوان، زمان آینده و نوع شرکت‌کنندگان را درست وارد کن."},400);
        const {data:raffle,error}=await admin.from("club_raffles").insert({title,prize_description:prizeDescription,draw_at:drawAt.toISOString(),status:"scheduled",created_by:user.id,scope}).select("*").single();
        if(error)throw error;
        if(scope==="selected"){
          const codes=Array.isArray(body.member_codes)?body.member_codes.map((x:any)=>String(x).trim().toUpperCase()).filter(Boolean).slice(0,500):[];
          if(!codes.length){await admin.from("club_raffles").delete().eq("id",raffle.id);return json({error:"برای قرعه‌کشی انتخابی، کد اعضا را وارد کن."},400);}
          const {data:profiles,error:profileError}=await admin.from("club_profiles").select("user_id,member_code,first_name,last_name").in("member_code",codes).eq("is_blocked",false);
          if(profileError)throw profileError;
          if(!profiles?.length){await admin.from("club_raffles").delete().eq("id",raffle.id);return json({error:"عضو واجد شرایطی با این کدها پیدا نشد."},400);}
          const entries=profiles.map((p:any)=>({raffle_id:raffle.id,member_user_id:p.user_id,member_code:p.member_code,display_name:(String(p.first_name||"عضو")+" "+(String(p.last_name||"").slice(0,1)?String(p.last_name).slice(0,1)+".":"")).trim(),entry_status:"pending",entry_source:"selected"}));
          const {error:insertError}=await admin.from("club_raffle_entries").insert(entries);
          if(insertError){await admin.from("club_raffles").delete().eq("id",raffle.id);throw insertError;}
        }
        return json({ok:true,raffle});
      }
      if (mode === "review") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const memberCode=String(body.member_code||"").trim().toUpperCase();
        const status=String(body.entry_status||"");
        if(!memberCode||!["approved","rejected","excluded"].includes(status))return json({error:"وضعیت یا کد عضویت نامعتبر است."},400);
        const {data:raffle,error:raffleError}=await admin.from("club_raffles").select("status").eq("id",id).maybeSingle();
        if(raffleError)throw raffleError;
        if(!raffle||raffle.status!=="scheduled")return json({error:"این قرعه‌کشی قابل ویرایش نیست."},400);
        const {error}=await admin.from("club_raffle_entries").update({entry_status:status,reviewed_at:new Date().toISOString(),reviewed_by:user.id}).eq("raffle_id",id).eq("member_code",memberCode);
        if(error)throw error;
        return json({ok:true});
      }
      if (mode === "add_member") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const code=String(body.member_code||"").trim().toUpperCase();
        const {data:profile,error:profileError}=await admin.from("club_profiles").select("user_id,member_code,first_name,last_name,is_blocked").eq("member_code",code).maybeSingle();
        if(profileError)throw profileError;
        if(!profile||profile.is_blocked)return json({error:"عضو فعال با این کد پیدا نشد."},404);
        const displayName=(String(profile.first_name||"عضو")+" "+(String(profile.last_name||"").slice(0,1)?String(profile.last_name).slice(0,1)+".":"")).trim();
        const {error}=await admin.from("club_raffle_entries").upsert({raffle_id:id,member_user_id:profile.user_id,member_code:profile.member_code,display_name:displayName,entry_status:"approved",entry_source:"admin",reviewed_at:new Date().toISOString(),reviewed_by:user.id},{onConflict:"raffle_id,member_user_id"});
        if(error)throw error;
        return json({ok:true});
      }
      if (mode === "pause" || mode === "resume") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const next=mode==="pause"?"paused":"scheduled";
        const current=mode==="pause"?"scheduled":"paused";
        const {error}=await admin.from("club_raffles").update({status:next}).eq("id",id).eq("status",current);
        if(error)throw error;
        return json({ok:true});
      }
      if (mode === "draw") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const {data,error}=await admin.rpc("club_draw_raffle",{p_raffle_id:id});
        if(error)return json({error:error.message||"اجرای قرعه‌کشی ناموفق بود."},400);
        const winnerId=data?.winner?.user_id;
        if(winnerId){
          const {data:link}=await admin.from("telegram_member_links").select("chat_id").eq("member_user_id",winnerId).maybeSingle();
          const botToken=Deno.env.get("TELEGRAM_BOT_TOKEN")||"";
          if(link?.chat_id&&botToken){try{await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:link.chat_id,text:"🎉 تبریک! در قرعه‌کشی «"+String(data?.winner?.display_name||"")+"» برنده شدی. برای هماهنگی جایزه با مدیریت تماس بگیر."})});}catch(e){console.error("raffle Telegram notification failed",e);}}
        }
        return json(data||{ok:false});
      }
      if (mode === "cancel") {
        if(!Number.isInteger(id)||id<1)return json({error:"شناسه قرعه‌کشی نامعتبر است."},400);
        const {error}=await admin.from("club_raffles").update({status:"cancelled"}).eq("id",id).eq("status","scheduled");
        if(error)throw error;
        return json({ok:true});
      }
      return json({error:"عملیات قرعه‌کشی نامعتبر است."},400);
    }

    if (action === "public_challenges") {
      const now = new Date().toISOString();
      const { data: challenges, error: challengeError } = await admin.from("club_challenges")
        .select("id,title,description,challenge_type,target_value,reward_points,starts_at,ends_at")
        .eq("active", true).lte("starts_at", now).or("ends_at.is.null,ends_at.gte." + now)
        .order("ends_at", { ascending: true }).limit(50);
      if (challengeError) throw challengeError;
      const { data: progress, error: progressError } = await admin.from("club_challenge_progress")
        .select("challenge_id,progress_value,completed_at,reward_claimed_at").eq("user_id", user.id);
      if (progressError) throw progressError;
      const byId = new Map((progress || []).map((p: any) => [p.challenge_id, p]));
      return json({ ok: true, challenges: (challenges || []).map((c: any) => ({
        ...c, progress: byId.get(c.id)?.progress_value || 0,
        completed: !!byId.get(c.id)?.completed_at, reward_claimed: !!byId.get(c.id)?.reward_claimed_at
      })) });
    }

    if (action === "leaderboard") {
      const month = body.month ? String(body.month) : new Date().toISOString().slice(0,7) + "-01";
      const { data, error } = await admin.rpc("club_monthly_leaderboard", { p_month: month });
      if (error) throw error;
      return json({ ok: true, month, leaderboard: data || [] });
    }

    if (action === "admin_challenges") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const mode = String(body.mode || "list");
      if (mode === "list") {
        const { data, error } = await admin.from("club_challenges").select("*").order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        return json({ ok: true, challenges: data || [] });
      }
      if (mode === "create") {
        const title = String(body.title || "").trim().slice(0,100);
        const description = String(body.description || "").trim().slice(0,500);
        const type = String(body.challenge_type || "visits");
        const target = Math.floor(Number(body.target_value));
        const points = Math.floor(Number(body.reward_points));
        const starts = body.starts_at ? new Date(String(body.starts_at)).toISOString() : new Date().toISOString();
        const ends = body.ends_at ? new Date(String(body.ends_at)).toISOString() : null;
        if (!title || !["visits","points","referrals","custom"].includes(type) || !Number.isInteger(target) || target < 1 || !Number.isInteger(points) || points < 0 || (ends && new Date(ends) <= new Date(starts))) {
          return json({ error: "اطلاعات چالش معتبر نیست." }, 400);
        }
        const { data, error } = await admin.from("club_challenges").insert({
          title, description, challenge_type: type, target_value: target,
          reward_points: points, starts_at: starts, ends_at: ends, active: true
        }).select("*").single();
        if (error) throw error;
        return json({ ok: true, challenge: data });
      }
      if (mode === "toggle") {
        const id = Number(body.id), active = Boolean(body.active);
        if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه چالش نامعتبر است." }, 400);
        const { error } = await admin.from("club_challenges").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
        if (error) throw error;
        return json({ ok: true });
      }
      if (mode === "delete") {
        const id = Number(body.id);
        if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه چالش نامعتبر است." }, 400);
        const { error } = await admin.from("club_challenges").delete().eq("id", id);
        if (error) throw error;
        return json({ ok: true });
      }
      return json({ error: "عملیات چالش نامعتبر است." }, 400);
    }

    if (action === "avatar_purchase") {
      if (isAdmin) return json({ error: "این عملیات برای حساب مشتری است." }, 403);
      const itemId = String(body.item_id || "").slice(0,80);
      const type = String(body.avatar_type || "");
      const value = String(body.avatar_value || "").slice(0,80);
      const name = String(body.display_name || "").slice(0,100);
      if (!itemId || !["hair","beard","clothes","shoes","accessory","persona"].includes(type) || !value) return json({ error: "اطلاعات خرید نامعتبر است." },400);
      const { data: profile, error: profileError } = await admin.from("club_profiles").select("user_id,member_code").eq("user_id",user.id).maybeSingle();
      if(profileError || !profile)return json({error:"پروفایل مشتری پیدا نشد."},404);
      const { data: settings, error: settingsError } = await admin.from("club_settings").select("app_state").eq("id",1).maybeSingle();
      if(settingsError)throw settingsError;
      const itemBase: Record<string,number> = {hair_fade:520,hair_curly:480,hair_short:390,cloth_black:750,cloth_jacket:980,acc_cap:420,hair_pompadour:850,hair_silver:1250,beard_trim:280,beard_full:780,cloth_gold:1600,cloth_street:950,shoes_classic:350,shoes_lux:1100,acc_glasses:650,acc_chain:1400};
      const personaBase: Record<string,number> = {broke:400,street:450,classic:650,rich:950,royal:1500};
      const state = settings?.app_state || {};
      const rawPrice = type === "persona" ? (state.avatarPrices || {})[value] : (state.avatarItemPrices || {})[itemId];
      const basePrice = type === "persona" ? personaBase[value] : itemBase[itemId];
      const amount = Number.isInteger(Number(rawPrice)) && Number(rawPrice) >= 0 ? Number(rawPrice) : basePrice;
      if (!Number.isInteger(amount) || amount < 1 || amount > 100000) return json({error:"این آیتم در فروشگاه موجود نیست."},404);
      const { data: result, error } = await admin.rpc("club_purchase_avatar",{
        p_user_id:user.id,p_member_code:profile.member_code,p_amount:amount,p_item_id:itemId,
        p_avatar_type:type,p_avatar_value:value,p_display_name:name
      });
      if(error)throw error;
      return json(result);
    }

    if (action === "message_send") {
      if (isAdmin) return json({ error: "این عملیات برای حساب مشتری است." }, 403);
      const message = String(body.message || "").trim().slice(0,2000);
      const clientId = String(body.client_message_id || "").slice(0,80);
      if (!message) return json({ error: "متن پیام خالی است." }, 400);
      const { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id").eq("user_id", user.id).maybeSingle();
      if (profileError || !profile) return json({ error: "پروفایل مشتری پیدا نشد." }, 404);
      const category=String(body.category||"general");
      if(!["general","suggestion","complaint","feedback","praise","other"].includes(category))return json({error:"دسته پیام معتبر نیست."},400);
      const { data: row, error } = await admin.from("messages").insert({
        member_id: profile.user_id, message, reply: "", read_by_member: true, read_by_admin: false,
        client_message_id: clientId || null, category, status:"new"
      }).select("id,created_at").single();
      if (error) {
        if (error.code === "23505" && clientId) return json({ ok: true, duplicate: true });
        throw error;
      }
      await notifyClubOwner("📩 پیام جدیدی از مشتری در باشگاه Sobi Barber ثبت شد. برای مشاهده جزئیات وارد پنل مدیریت شو.");
      return json({ ok: true, id: row.id, created_at: row.created_at });
    }

    if (action === "admin_message_reply") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const id = Number(body.id), reply = String(body.reply || "").trim().slice(0,2000);
      if (!Number.isInteger(id) || id < 1) return json({ error: "شناسه پیام نامعتبر است." }, 400);
      const {data:messageRow,error:readError}=await admin.from("messages").select("member_id,message").eq("id",id).maybeSingle();
      if(readError)throw readError;if(!messageRow)return json({error:"پیام پیدا نشد."},404);
      const { error } = await admin.from("messages").update({ reply, read_by_member: false, read_by_admin: true, status: reply ? "answered" : "reviewing" }).eq("id", id);
      if (error) throw error;
      if(reply && messageRow.member_id){
        await admin.from("club_notifications").insert({user_id:messageRow.member_id,type:"message",title:"پاسخ جدید مدیریت",body:"مدیریت به پیام شما پاسخ داد. وارد باشگاه مشتریان شو.",related_id:id});
        await notifyClubMember(admin,messageRow.member_id,"💬 پاسخ جدیدی از مدیریت Sobi Barber برایت ثبت شد. برای مشاهده وارد باشگاه مشتریان شو.");
      }
      return json({ ok: true });
    }

    if (action === "appointment_slots") {
      const date = String(body.date || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "تاریخ نامعتبر است." }, 400);
      const todayParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
      const todayPart = (type: string) => todayParts.find((part) => part.type === type)?.value || "00";
      const todayTehran = todayPart("year") + "-" + todayPart("month") + "-" + todayPart("day");
      if (date < todayTehran) return json({ error: "مشاهده ظرفیت برای تاریخ گذشته امکان‌پذیر نیست." }, 400);
      const [{ data: booked, error: bookedError }, { data: blocked, error: blockedError }] = await Promise.all([
        admin.from("club_appointment_slots").select("id,member_code,service_name,booking_date,booking_time,note,status").eq("booking_date", date).not("status", "in", '("لغو شد","لغو شده","cancelled")').order("booking_time"),
        admin.from("club_slot_blocks").select("booking_date,booking_time,note").eq("booking_date", date).order("booking_time")
      ]);
      if (bookedError) throw bookedError;
      if (blockedError) throw blockedError;
      const visibleBooked = isAdmin ? (booked || []) : (booked || []).map((b: any) => ({ booking_time: b.booking_time, status: b.status }));
      return json({ ok: true, booked: visibleBooked, blocked: blocked || [] });
    }

    if (action === "appointment_create") {
      if (isAdmin) return json({ error: "حساب مدیریت نمی‌تواند نوبت مشتری ثبت کند." }, 403);
      const { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id,member_code").eq("user_id", user.id).maybeSingle();
      if (profileError || !profile) return json({ error: "پروفایل مشتری پیدا نشد." }, 404);
      const service = String(body.service || "").trim().slice(0,100);
      if (!service) return json({ error: "خدمت انتخاب نشده است." }, 400);
      const { data: result, error } = await admin.rpc("club_create_appointment", {
        p_member_id: user.id, p_member_code: profile.member_code, p_service_name: service,
        p_booking_date: String(body.date || ""), p_booking_time: String(body.time || ""),
        p_note: String(body.note || "").slice(0,500)
      });
      if (error) throw error;
      await notifyClubOwner("💈 درخواست نوبت جدید در باشگاه Sobi Barber ثبت شد. برای مشاهده جزئیات وارد پنل مدیریت شو.");
      return json(result);
    }

    if (action === "admin_block_slot") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const date = String(body.date || ""), time = String(body.time || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[01]):00$/.test(time)) return json({ error: "تاریخ یا ساعت نامعتبر است." }, 400);
      if (body.blocked) {
        const { data: existing } = await admin.from("club_appointment_slots").select("id").eq("booking_date", date).eq("booking_time", time).not("status", "in", '("لغو شد","لغو شده","cancelled")').maybeSingle();
        if (existing) return json({ error: "این ساعت قبلاً رزرو شده و قابل بستن نیست." }, 409);
        const { error } = await admin.from("club_slot_blocks").upsert({ booking_date: date, booking_time: time, note: "مسدود توسط مدیریت", blocked_by: user.id }, { onConflict: "booking_date,booking_time" });
        if (error) throw error;
      } else {
        const { error } = await admin.from("club_slot_blocks").delete().eq("booking_date", date).eq("booking_time", time);
        if (error) throw error;
      }
      return json({ ok: true });
    }

    if (action === "admin_appointment_status") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const id = Number(body.id), status = String(body.status || "");
      if (!Number.isInteger(id) || !["در انتظار تأیید","تأیید شد","انجام شد","لغو شد"].includes(status)) return json({ error: "وضعیت یا شناسه نامعتبر است." }, 400);
      const { data: booking, error: bookingReadError } = await admin.from("club_appointment_slots")
        .select("id,member_id,member_code,service_name,booking_date,booking_time,status").eq("id", id).maybeSingle();
      if (bookingReadError) throw bookingReadError;
      if (!booking) return json({ error: "نوبت پیدا نشد." }, 404);
      const { error } = await admin.from("club_appointment_slots").update({ status }).eq("id", id);
      if (error) throw error;
      if (status === "انجام شد" && booking.member_id && booking.status !== "انجام شد") {
        const { data: activeChallenges, error: activeError } = await admin.from("club_challenges")
          .select("id,target_value,reward_points,title").eq("active", true)
          .lte("starts_at", new Date().toISOString()).or("ends_at.is.null,ends_at.gte." + new Date().toISOString());
        if (activeError) throw activeError;
        for (const challenge of activeChallenges || []) {
          const { data: prior } = await admin.from("club_challenge_progress").select("progress_value,completed_at,reward_claimed_at")
            .eq("challenge_id", challenge.id).eq("user_id", booking.member_id).maybeSingle();
          if (prior?.completed_at) continue;
          const next = Number(prior?.progress_value || 0) + 1;
          const completed = next >= Number(challenge.target_value);
          const { error: progressSaveError } = await admin.from("club_challenge_progress").upsert({
            challenge_id: challenge.id, user_id: booking.member_id, progress_value: next,
            completed_at: completed ? new Date().toISOString() : null,
            reward_claimed_at: completed && Number(challenge.reward_points) > 0 ? new Date().toISOString() : null,
            updated_at: new Date().toISOString()
          }, { onConflict: "challenge_id,user_id" });
          if (progressSaveError) throw progressSaveError;
          if (completed && Number(challenge.reward_points) > 0) {
            const { data: member } = await admin.from("club_profiles").select("points").eq("user_id", booking.member_id).maybeSingle();
            const updatedPoints = Number(member?.points || 0) + Number(challenge.reward_points);
            const { error: pointsError } = await admin.from("club_profiles").update({ points: updatedPoints }).eq("user_id", booking.member_id);
            if (pointsError) throw pointsError;
            const { error: txError } = await admin.from("point_transactions").insert({
              member_id: booking.member_id, amount: Number(challenge.reward_points),
              description: "جایزه چالش: " + String(challenge.title || "")
            });
            if (txError) console.error("challenge points transaction failed:", txError.message);
            await admin.from("club_notifications").insert({
              user_id: booking.member_id, type: "challenge", title: "چالش تکمیل شد!",
              body: "تبریک! " + String(challenge.title || "") + " کامل شد و " + Number(challenge.reward_points) + " امتیاز گرفتی."
            });
          }
        }
      }
      const title = status === "تأیید شد" ? "نوبت شما تأیید شد" : status === "لغو شد" ? "وضعیت نوبت تغییر کرد" : "وضعیت نوبت به‌روزرسانی شد";
      const bodyText = "نوبت " + String(booking.service_name || "") + " در تاریخ " + String(booking.booking_date || "") + " ساعت " + String(booking.booking_time || "") + " : " + status;
      if (booking.member_id) {
        const { error: noticeError } = await admin.from("club_notifications").insert({
          user_id: booking.member_id, type: "appointment", title, body: bodyText, related_id: String(id)
        });
        if (noticeError) console.error("appointment notification insert failed:", noticeError.message);
        const { data: link } = await admin.from("telegram_member_links").select("chat_id").eq("member_user_id", booking.member_id).maybeSingle();
        const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
        if (link?.chat_id && botToken) {
          try {
            const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ chat_id: link.chat_id, text: "💈 " + title + "\\n" + bodyText })
            });
            if (!response.ok) console.error("appointment Telegram notification failed:", response.status);
          } catch (notifyError) { console.error("appointment Telegram notification error:", notifyError); }
        }
      }
      return json({ ok: true, notified: !!booking.member_id });
    }

    if (action === "claim_daily" || action === "claim_spin" || action === "debit") {
      if (isAdmin) return json({ error: "این عملیات برای حساب مشتری است." }, 403);
      const { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id,points").eq("user_id", user.id).maybeSingle();
      if (profileError || !profile) return json({ error: "پروفایل مشتری پیدا نشد." }, 404);

      let claimType = "";
      let reward = 0;
      if (action === "claim_daily") {
        claimType = "daily";
        reward = 10;
      } else if (action === "claim_spin") {
        claimType = "spin";
        const prizes = [5, 10, 15, 20, 30, 50, 75, 100];
        reward = prizes[Math.floor(Math.random() * prizes.length)];
      } else {
        const amount = Math.floor(Number(body.amount));
        if (!Number.isInteger(amount) || amount < 1 || amount > 100000) return json({ error: "مقدار نامعتبر است." }, 400);
        const { data: balance, error: debitError } = await admin.rpc("club_apply_points", { p_user_id: user.id, p_delta: -amount });
        if (debitError) return json({ error: debitError.message }, 400);
        return json({ ok: true, points: balance });
      }

      const { error: claimError } = await admin.from("club_claims").insert({
        user_id: user.id, claim_type: claimType, claim_date: new Date().toISOString().slice(0, 10), reward
      });
      if (claimError) {
        if (claimError.code === "23505") return json({ ok: false, already_claimed: true, points: profile.points });
        throw claimError;
      }
      const { data: balance, error: pointsError } = await admin.rpc("club_apply_points", { p_user_id: user.id, p_delta: reward });
      if (pointsError) throw pointsError;
      return json({ ok: true, reward, points: balance });
    }


    if (action === "puzzle_customer_load") {
      if (isAdmin) return json({error:"این بخش برای مشتریان است."},403);
      const [{data:levels,error:le},{data:progress,error:pe}] = await Promise.all([
        admin.from("club_puzzle_levels").select("id,level_index,title,description,pieces,reward_points,image_path").eq("active",true).order("level_index"),
        admin.from("club_puzzle_progress").select("current_level,next_available_at,completed_levels").eq("user_id",user.id).maybeSingle()
      ]);
      if(le) throw le; if(pe) throw pe;
      return json({ok:true,levels:levels||[],progress:progress||{current_level:0,next_available_at:null,completed_levels:[]}});
    }
    if (action === "puzzle_claim") {
      if(isAdmin) return json({error:"این عملیات برای مشتری است."},403);
      const levelIndex=Number(body.level_index);
      if(!Number.isInteger(levelIndex)||levelIndex<0) return json({error:"مرحله نامعتبر است."},400);
      const {data:level,error:levelError}=await admin.from("club_puzzle_levels").select("level_index,reward_points,active").eq("level_index",levelIndex).eq("active",true).maybeSingle();
      if(levelError) throw levelError;
      const builtinRewards=[100,150,200,250,300,350,400];
      const reward=level?.reward_points ?? (levelIndex<builtinRewards.length?builtinRewards[levelIndex]:null);
      if(!reward) return json({error:"این مرحله فعال نیست."},404);
      const {data:claim,error:claimError}=await admin.rpc("club_puzzle_claim",{p_user_id:user.id,p_level:levelIndex,p_reward:reward});
      if(claimError) throw claimError;
      return json(claim||{ok:false});
    }
    if (action === "puzzle_admin") {
      if(!isAdmin) return json({error:"دسترسی مدیریت لازم است."},403);
      const mode=String(body.mode||"load");
      if(mode==="load"){
        const [{data:levels,error:le},{data:progress,error:pe},{data:profiles,error:pr}] = await Promise.all([
          admin.from("club_puzzle_levels").select("*").order("level_index"),
          admin.from("club_puzzle_progress").select("user_id,current_level,next_available_at,completed_levels,updated_at").order("updated_at",{ascending:false}),
          admin.from("club_profiles").select("user_id,member_code,first_name,last_name,points")
        ]);
        if(le) throw le; if(pe) throw pe; if(pr) throw pr;
        const members=new Map((profiles||[]).map(p=>[p.user_id,p]));
        return json({ok:true,levels:levels||[],players:(progress||[]).map(p=>({...p,member:members.get(p.user_id)||null}))});
      }
      if(mode==="upload"){
        const levelIndex=Number(body.level_index),pieces=Number(body.pieces),reward=Number(body.reward_points);
        const title=String(body.title||"").trim().slice(0,80),description=String(body.description||"").trim().slice(0,300);
        const raw=String(body.image_data||"");
        const match=raw.match(/^data:image\/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/);
        if(!Number.isInteger(levelIndex)||levelIndex<0||!Number.isInteger(pieces)||pieces<4||pieces>400||!Number.isInteger(reward)||reward<1||reward>100000||!title||!match) return json({error:"اطلاعات مرحله یا تصویر معتبر نیست."},400);
        const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
        if(bytes.length>700000) return json({error:"حجم تصویر بیشتر از حد مجاز است."},413);
        const ext=match[1]==="jpeg"?"jpg":match[1],path="level-"+levelIndex+"-"+crypto.randomUUID()+"."+ext;
        const {error:upError}=await admin.storage.from("sobi-puzzle-images").upload(path,bytes,{contentType:"image/"+match[1],upsert:true});
        if(upError) throw upError;
        const {data:publicData}=admin.storage.from("sobi-puzzle-images").getPublicUrl(path);
        const {data,error}=await admin.from("club_puzzle_levels").upsert({level_index:levelIndex,title,description,pieces,reward_points:reward,image_path:publicData.publicUrl,active:true,updated_at:new Date().toISOString()},{onConflict:"level_index"}).select().single();
        if(error) throw error; return json({ok:true,level:data});
      }
      if(mode==="save"){
        const levelIndex=Number(body.level_index),pieces=Number(body.pieces),reward=Number(body.reward_points);
        const title=String(body.title||"").trim().slice(0,80),description=String(body.description||"").trim().slice(0,300),imagePath=String(body.image_path||"").trim().slice(0,300);
        if(!Number.isInteger(levelIndex)||levelIndex<0||!Number.isInteger(pieces)||pieces<4||pieces>400||!Number.isInteger(reward)||reward<1||reward>100000||!title||!imagePath) return json({error:"اطلاعات مرحله کامل و معتبر نیست."},400);
        const {data,error}=await admin.from("club_puzzle_levels").upsert({level_index:levelIndex,title,description,pieces,reward_points:reward,image_path:imagePath,active:body.active!==false,updated_at:new Date().toISOString()},{onConflict:"level_index"}).select().single();
        if(error) throw error; return json({ok:true,level:data});
      }
      if(mode==="toggle"){
        const {error}=await admin.from("club_puzzle_levels").update({active:!!body.active,updated_at:new Date().toISOString()}).eq("id",Number(body.id));
        if(error) throw error; return json({ok:true});
      }
      if(mode==="delete"){
        const {error}=await admin.from("club_puzzle_levels").delete().eq("id",Number(body.id));
        if(error) throw error; return json({ok:true});
      }
      return json({error:"عملیات مدیریت پازل ناشناخته است."},400);
    }

    if (action === "admin_sobi_ai_settings") {
      if (!isAdmin) return json({ error: "دسترسی مدیریت لازم است." }, 403);
      const mode = String(body.mode || "load");
      const { data: row, error: readError } = await admin.from("club_settings")
        .select("app_state").eq("id", 1).maybeSingle();
      if (readError) throw readError;
      const state = row?.app_state && typeof row.app_state === "object" ? row.app_state : {};
      if (mode === "load") return json({ ok: true, enabled: state.sobiAiEnabled === true });
      if (mode !== "update" || typeof body.enabled !== "boolean") {
        return json({ error: "تنظیمات هوش مصنوعی معتبر نیست." }, 400);
      }
      const next = { ...state, sobiAiEnabled: body.enabled };
      const { error: writeError } = await admin.from("club_settings").upsert({
        id: 1, app_state: next, updated_at: new Date().toISOString()
      }, { onConflict: "id" });
      if (writeError) throw writeError;
      return json({ ok: true, enabled: body.enabled });
    }

    if (action === "load") {
      const { data: setting, error: settingError } = await admin.from("club_settings")
        .select("app_state").eq("id", 1).maybeSingle();
      if (settingError) throw settingError;
      const shared = setting?.app_state || {};
    const defaultServices = [
      { name: "اصلاح مو", price: "۶۰۰ هزار تومان" },
      { name: "فید تخصصی", price: "۶۵۰ هزار تومان" },
      { name: "اصلاح مو و ریش", price: "۷۵۰ هزار تومان" },
      { name: "کراتین مو", price: "۱ میلیون تومان" },
      { name: "پاکسازی پوست", price: "۵۰۰ هزار تومان" },
      { name: "ماسک و اسکراب صورت", price: "۴۵۰ هزار تومان" },
    ];
    const storedServices = Array.isArray(shared?.services) ? shared.services : [];
    const isLegacyDefaults = storedServices.length === 3 &&
      storedServices.some((x: any) => x?.name === "اصلاح مو" && /۱۵۰/.test(String(x?.price || ""))) &&
      storedServices.some((x: any) => x?.name === "فید تخصصی" && /۲۰۰/.test(String(x?.price || ""))) &&
      storedServices.some((x: any) => x?.name === "اصلاح مو و ریش" && /۲۵۰/.test(String(x?.price || "")));
    const effectiveServices = !storedServices.length || isLegacyDefaults ? defaultServices : storedServices;
      if (isAdmin) {
        const { data: profiles, error: profilesError } = await admin.from("club_profiles")
          .select("user_id,member_code,first_name,last_name,mobile,points,joined_at,club_data,visits,total_visits,expires_at,is_blocked,blocked_reason,blocked_until,is_deleted,popularity_admin_adjustment,card_credit_balance,avatar_url")
          .eq("is_deleted", false).order("joined_at", { ascending: false });
        if (profilesError) throw profilesError;
        const rows = profiles || [];
        const savedUsers = Array.isArray(shared.users) ? shared.users : [];
        const users = rows.map((p: any) => {
          const saved = savedUsers.find((u: any) => u?.id === p.member_code) || {};
          return {
            ...(p.club_data?.client_state?.user || {}),
            ...saved,
            id: p.member_code,
            first: p.first_name,
            last: p.last_name,
            phone: p.mobile || "",
            points: p.points,
            visits: Number(p.total_visits ?? p.visits ?? 0),
            popularity: Math.max(1, Math.min(100, Math.floor(Number(p.points || 0) / 200) + 2 * Number(p.total_visits ?? p.visits ?? 0) + Number(p.popularity_admin_adjustment || 0))),
            cardCreditBalance: Number(p.card_credit_balance || 0),
            avatarUrl: p.avatar_url || "",
            isBlocked: !!p.is_blocked,
            blockedReason: p.blocked_reason || "",
            cardExpiry: p.expires_at || "",
            joinedAt: p.joined_at,
          };
        });
        const mergeById = (base: any[], overrides: any[]) => {
          const map = new Map<string, any>();
          for (const item of [...base, ...overrides]) if (item && item.id != null) map.set(String(item.id), item);
          return [...map.values()];
        };
        const { data: appointmentRows, error: appointmentError } = await admin.from("club_appointment_slots")
          .select("id,member_code,service_name,booking_date,booking_time,note,status").order("booking_date").order("booking_time");
        if (appointmentError) throw appointmentError;
        const bookings = mergeById(
          rows.flatMap((p: any) => p.club_data?.client_state?.bookings || []),
          [...(Array.isArray(shared.bookings) ? shared.bookings : []),
            ...(appointmentRows || []).map((b: any) => ({ id: b.id, user: b.member_code, service: b.service_name, date: b.booking_date, time: String(b.booking_time).slice(0,5), note: b.note, status: b.status, source: "database" }))]
        );
        const { data: messageRows, error: messageError } = await admin.from("messages")
          .select("id,member_id,message,reply,read_by_member,read_by_admin,created_at,category,status,attachment_url").order("created_at", { ascending: false });
        if (messageError) throw messageError;
        const messageProfiles = new Map(rows.map((p: any) => [p.user_id, p.member_code]));
        if ((messageRows || []).some((m: any) => !m.read_by_admin)) {
          const { error: readError } = await admin.from("messages").update({ read_by_admin: true }).eq("read_by_admin", false);
          if (readError) throw readError;
        }
        const messages = (messageRows || []).map((m: any) => ({
          id: Number(m.id), user: messageProfiles.get(m.member_id) || "",
          text: m.message, reply: m.reply || "", readByUser: !!m.read_by_member,
          readByAdmin: true, createdAt: m.created_at, category:m.category||"general", status:m.status||"new", attachmentUrl:m.attachment_url||""
        }));
        const history = mergeById(
          rows.flatMap((p: any) => p.club_data?.client_state?.history || []),
          Array.isArray(shared.history) ? shared.history : []
        );
        return json({ ok: true, is_admin: true, data: { ...shared, services: effectiveServices, users, bookings, messages, history } });
      }

      let { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id,auth_id,member_code,first_name,last_name,mobile,points,joined_at,club_data,avatar_url,must_reset_password")
        .eq("user_id", user.id).maybeSingle();
      if (!profile) {
        const fallback = await admin.from("club_profiles")
          .select("user_id,auth_id,member_code,first_name,last_name,mobile,points,joined_at,club_data,must_reset_password")
          .eq("auth_id", user.id).maybeSingle();
        profile = fallback.data;
        profileError = fallback.error;
      }
      if (profileError || !profile) return json({ error: "کارت عضویت برای این حساب پیدا نشد." }, 404);
      const safeShared = {
        services: effectiveServices,
        rewards: shared.rewards || [],
        news: shared.news || [],
        media: shared.media || [],
        hours: shared.hours || "شنبه تا پنجشنبه ۱۰ تا ۲۲",
        signup: shared.signup ?? 50,
        brand: shared.brand || "SOBI BARBER",
        slogan: shared.slogan || "باشگاه اختصاصی مشتریان",
        color: shared.color || "#d8b15e",
        avatarPrices: shared.avatarPrices || {},
        avatarItemPrices: shared.avatarItemPrices || {},
        testimonials: Array.isArray(shared.testimonials) ? shared.testimonials.slice(0, 100) : [],
        seasonalDiscounts: Array.isArray(shared.seasonalDiscounts) ? shared.seasonalDiscounts.slice(0, 100) : [],
        sobiAiEnabled: shared.sobiAiEnabled === true,
      };
      const clientState = profile.club_data?.client_state || {};
      const mergeOwn = (localItems: any[], sharedItems: any[]) => {
        const byId = new Map<string, any>();
        for (const item of [...(Array.isArray(localItems) ? localItems : []), ...(Array.isArray(sharedItems) ? sharedItems : [])]) {
          if (item && item.id != null && item.user === profile.member_code) byId.set(String(item.id), item);
        }
        return [...byId.values()];
      };
      const { data: appointmentRows, error: appointmentError } = await admin.from("club_appointment_slots")
        .select("id,member_code,service_name,booking_date,booking_time,note,status").eq("member_id", profile.user_id).order("booking_date").order("booking_time");
      if (appointmentError) throw appointmentError;
      const customerBookings = mergeOwn(clientState.bookings || [], shared.bookings || []);
      for (const b of (appointmentRows || [])) customerBookings.push({ id: b.id, user: profile.member_code, service: b.service_name, date: b.booking_date, time: String(b.booking_time).slice(0,5), note: b.note, status: b.status, source: "database" });
      const { data: messageRows, error: messageError } = await admin.from("messages")
        .select("id,member_id,message,reply,read_by_member,read_by_admin,created_at,category,status,attachment_url").eq("member_id", profile.user_id).order("created_at", { ascending: true });
      if (messageError) throw messageError;
      if ((messageRows || []).some((m: any) => !!m.reply && !m.read_by_member)) {
        const { error: readError } = await admin.from("messages").update({ read_by_member: true }).eq("member_id", profile.user_id).eq("read_by_member", false);
        if (readError) throw readError;
      }
      const customerMessages = (messageRows || []).map((m: any) => ({
        id: Number(m.id), user: profile.member_code, text: m.message, reply: m.reply || "",
        readByUser: !!m.reply || !!m.read_by_member, readByAdmin: !!m.read_by_admin, createdAt: m.created_at,
        category:m.category||"general",status:m.status||"new",attachmentUrl:m.attachment_url||""
      }));
      const customerHistory = [
        ...(Array.isArray(clientState.history) ? clientState.history : []),
        ...(Array.isArray(shared.history) ? shared.history.filter((item: any) => item?.id === profile.member_code) : []),
      ];
      const joinedAt = profile.joined_at || new Date().toISOString();
      const expiry = profile.club_data?.client_state?.user?.cardExpiry || (() => {
        const d = new Date(joinedAt);
        d.setFullYear(d.getFullYear() + 1);
        return d.toISOString().slice(0, 10);
      })();
      return json({
        ok: true,
        is_admin: false,
        data: { ...clientState, services: safeShared.services, bookings: customerBookings, messages: customerMessages, history: customerHistory },
        shared: safeShared,
        member: {
          id: profile.member_code,
          first: profile.first_name,
          last: profile.last_name,
          phone: profile.mobile || "",
          points: profile.points,
          avatarUrl: profile.avatar_url || "",
          joinedAt,
          cardExpiry: expiry,
          must_reset_password: !!profile.must_reset_password,
        },
      });
    }

    if (action === "save") {
      const incoming = body.data && typeof body.data === "object" ? body.data : {};
      if (isAdmin) {
        const { error } = await admin.from("club_settings").upsert({
          id: 1,
          app_state: incoming,
          brand: String(incoming.brand || "SOBI BARBER").slice(0, 100),
          slogan: String(incoming.slogan || "").slice(0, 200),
          theme_color: String(incoming.color || "#d8b15e").slice(0, 20),
          telegram: "@justcilence",
          updated_at: new Date().toISOString(),
        }, { onConflict: "id" });
        if (error) throw error;
        const users = Array.isArray(incoming.users) ? incoming.users : [];
        for (const member of users) {
          if (!member || typeof member.id !== "string" || !/^BS[A-Z0-9]{4,10}$/.test(member.id)) continue;
          const points = Math.max(0, Math.min(10000000, Math.floor(Number(member.points) || 0)));
          const { data: profile, error: profileReadError } = await admin.from("club_profiles")
            .select("user_id,club_data").eq("member_code", member.id).maybeSingle();
          if (profileReadError) throw profileReadError;
          if (!profile) continue;
          const previous = profile.club_data || {};
          const clientState = previous.client_state || {};
          const previousUser = clientState.user || {};
          const mergedUser = { ...previousUser, ...member, id: member.id, points };
          const { error: syncError } = await admin.from("club_profiles")
            .update({
              points,
              club_data: { ...previous, client_state: { ...clientState, user: mergedUser } }
            }).eq("user_id", profile.user_id);
          if (syncError) throw syncError;
        }
        return json({ ok: true, saved: "admin" });
      }

      let { data: profile, error: profileError } = await admin.from("club_profiles")
        .select("user_id,member_code,club_data").eq("user_id", user.id).maybeSingle();
      if (!profile) {
        const fallback = await admin.from("club_profiles")
          .select("user_id,member_code,club_data").eq("auth_id", user.id).maybeSingle();
        profile = fallback.data;
        profileError = fallback.error;
      }
      if (profileError || !profile) return json({ error: "پروفایل پیدا نشد." }, 404);
      const code = profile.member_code;
      const ownUser = Array.isArray(incoming.users) ? incoming.users.find((x: any) => x?.id === code) : null;
      const safeUser = ownUser ? {
        id: code,
        first: String(ownUser.first || profile.first_name || "").slice(0, 80),
        last: String(ownUser.last || profile.last_name || "").slice(0, 80),
        phone: String(ownUser.phone || "").slice(0, 30),
        daily: String(ownUser.daily || "").slice(0, 20),
        spin: String(ownUser.spin || "").slice(0, 20),
        joinedAt: ownUser.joinedAt || null,
        cardExpiry: ownUser.cardExpiry || null,
        referralCode: String(ownUser.referralCode || "").slice(0, 24),
        referredBy: String(ownUser.referredBy || "").slice(0, 24),
        daily: String(ownUser.daily || "").slice(0, 20),
        spin: String(ownUser.spin || "").slice(0, 20),
        visits: Math.max(0, Math.min(1000000, Math.floor(Number(profile.club_data?.client_state?.user?.visits) || 0))),
        lastVisit: profile.club_data?.client_state?.user?.lastVisit || null,
        popularityAdmin: Math.max(-100, Math.min(100, Number(profile.club_data?.client_state?.user?.popularityAdmin) || 0)),
        loyaltyApproved: profile.club_data?.client_state?.user?.loyaltyApproved === true,
        loyaltyStatus: String(profile.club_data?.client_state?.user?.loyaltyStatus === "approved" ? "approved" : (ownUser.loyaltyStatus === "pending" ? "pending" : (profile.club_data?.client_state?.user?.loyaltyStatus || ""))).slice(0, 40),
        loyaltyApprovedAt: profile.club_data?.client_state?.user?.loyaltyApprovedAt || null,
        loyaltyRejectedAt: profile.club_data?.client_state?.user?.loyaltyRejectedAt || null,
        adminStamps: Array.isArray(profile.club_data?.client_state?.user?.adminStamps) ? profile.club_data.client_state.user.adminStamps.slice(0, 100) : [],
        stamps: Array.isArray(profile.club_data?.client_state?.user?.stamps) ? profile.club_data.client_state.user.stamps.slice(0, 100) : [],
        avatar: ownUser.avatar && typeof ownUser.avatar === "object" ? ownUser.avatar : {},
        owned: Array.isArray(ownUser.owned) ? ownUser.owned.slice(0, 100) : [],
        referrals: Array.isArray(ownUser.referrals) ? ownUser.referrals.slice(0, 100).map((r: any) => ({
          user: String(r?.user || "").slice(0, 24),
          status: r?.status === "approved" ? "approved" : "pending",
          date: r?.date || null
        })) : [],
      } : null;
      const previous = profile.club_data || {};
      const safeState = {
        user: safeUser,
        bookings: (Array.isArray(incoming.bookings) ? incoming.bookings : [])
          .filter((x: any) => x?.user === code)
          .map((x: any) => {
            const old = (Array.isArray(previous.client_state?.bookings) ? previous.client_state.bookings : []).find((v: any) => String(v?.id) === String(x.id)) || {};
            return { ...old, id: x.id, user: code, service: String(x.service || "").slice(0, 100),
              date: String(x.date || "").slice(0, 20), time: String(x.time || "").slice(0, 20),
              note: String(x.note || "").slice(0, 500), status: old.status || x.status || "در انتظار تأیید" };
          }),
        messages: (Array.isArray(incoming.messages) ? incoming.messages : [])
          .filter((x: any) => x?.user === code)
          .map((x: any) => {
            const old = (Array.isArray(previous.client_state?.messages) ? previous.client_state.messages : []).find((v: any) => String(v?.id) === String(x.id)) || {};
            return { ...old, id: x.id, user: code, text: String(x.text || "").slice(0, 2000),
              reply: old.reply || x.reply || "", readByUser: old.reply || x.reply ? Boolean(x.readByUser) : true,
              readByAdmin: Boolean(old.readByAdmin) };
          }),
        history: (Array.isArray(incoming.history) ? incoming.history : [])
          .filter((x: any) => x?.id === code)
          .map((x: any) => ({ id: code, text: String(x.text || "").slice(0, 160),
            points: Math.max(-100000, Math.min(100000, Math.floor(Number(x.points) || 0))),
            date: String(x.date || "").slice(0, 80) })),
      };
      const profilePatch: Record<string, unknown> = {
        club_data: { ...previous, client_state: safeState },
      };
      if (ownUser) {
        profilePatch.first_name = String(ownUser.first || "").slice(0, 80);
        profilePatch.last_name = String(ownUser.last || "").slice(0, 80);
        profilePatch.full_name = (String(ownUser.first || "") + " " + String(ownUser.last || "")).trim().slice(0, 170);
        profilePatch.mobile = String(ownUser.phone || "").slice(0, 30) || null;
        profilePatch.phone = String(ownUser.phone || "").slice(0, 30) || null;
      }
      const { error: updateError } = await admin.from("club_profiles").update(profilePatch)
        .eq("user_id", profile.user_id);
      if (updateError) throw updateError;
      return json({ ok: true, saved: "member" });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error(error);
    return json({ error: error instanceof Error ? error.message : "Server error" }, 500);
  }
});