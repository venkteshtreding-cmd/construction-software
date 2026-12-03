// Supabase Edge Function: send-push
// notifications table madhe navin row aali ki (Database Webhook) tya tya lokanna phone push pathavto.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const TITLES: Record<string, string> = {
  demand: "Material Demand", lowstock: "LOW STOCK", report: "Report", request: "Request",
  voucher: "Payment Pavti", document: "Quotation / Order", message: "Message", entry: "Navin Entry", change: "Edit / Delete",
};

Deno.serve(async (req) => {
  // fakt aaplya webhook la parvangi (secret header)
  const secret = Deno.env.get("PUSH_SECRET");
  if (!secret || req.headers.get("x-push-secret") !== secret) return new Response("unauthorized", { status: 401 });
  try {
    const body = await req.json();
    const n = body.record ?? body;
    if (!n || !n.message) return new Response("no record");

    // 1) kunala pathavaycha
    const ids = new Set<string>();
    if (n.to_user) {
      ids.add(n.to_user);
    } else {
      const { data: admins } = await sb.from("profiles").select("id").eq("role", "admin").eq("active", true);
      (admins ?? []).forEach((a: any) => ids.add(a.id));
      if (n.to_role === "all" && n.company_id) {
        const { data: ucs } = await sb.from("user_companies").select("user_id").eq("company_id", n.company_id);
        (ucs ?? []).forEach((u: any) => ids.add(u.user_id));
      }
    }
    const list = [...ids];
    if (!list.length) return new Response("no recipients");

    // 2) active + notifications ON aslele
    const { data: act } = await sb.from("profiles").select("id").in("id", list).eq("active", true);
    const { data: off } = await sb.from("user_settings").select("user_id").in("user_id", list).eq("notify", false);
    const offSet = new Set((off ?? []).map((o: any) => o.user_id));
    const target = (act ?? []).map((a: any) => a.id).filter((id: string) => !offSet.has(id));
    if (!target.length) return new Response("all off");

    // 3) push pathva
    const { data: subs } = await sb.from("push_subscriptions").select("*").in("user_id", target);
    const payload = JSON.stringify({ title: TITLES[n.kind] ?? "Company ERP", body: n.message, url: "./", tag: n.kind ?? "erp" });
    let sent = 0;
    await Promise.all((subs ?? []).map(async (s: any) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, payload);
        sent++;
      } catch (e: any) {
        if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subscriptions").delete().eq("id", s.id);
      }
    }));
    return new Response("sent " + sent);
  } catch (e) {
    return new Response(String(e), { status: 500 });
  }
});
