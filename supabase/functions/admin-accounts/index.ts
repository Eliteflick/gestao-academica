// Criação, bloqueio e redefinição de contas. A autorização é feita aqui e
// conferida de novo no banco (verify_jwt = false porque o token é validado abaixo).
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"];
const origin = Deno.env.get("ALLOWED_ORIGIN") ?? "https://eliteflick.github.io";
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

function temporaryPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  // prefixo garante maiúscula, minúscula, número e símbolo
  return "Aa1!" + Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "Método não permitido" });

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  const { data: claims, error: claimsError } = await admin.auth.getClaims(token);
  const { data: current } = await admin.auth.getUser(token); // confirma que a sessão ainda vale
  if (claimsError || !claims || !current.user) return reply(401, { error: "Sessão inválida" });
  const actor = current.user.id;
  const aal = (claims.claims.aal as string | undefined) ?? "aal1";

  let b: Record<string, string | undefined>;
  try { b = await req.json(); } catch { return reply(400, { error: "Requisição inválida" }); }
  const base = { p_actor: actor, p_aal: aal, p_institution: b.institutionId };

  if (b.action === "create") {
    const role = b.role ?? "";
    if (!["admin", "teacher", "student"].includes(role) || !b.fullName || !b.institutionId) {
      return reply(400, { error: "Dados incompletos" });
    }
    if (role !== "student" && !b.email) return reply(400, { error: "E-mail obrigatório" });
    const check = await admin.rpc("account_check", { ...base, p_target_role: role });
    if (check.error) return reply(403, { error: "Sem permissão" });

    const password = temporaryPassword();
    // aluno usa endereço interno; o e-mail pessoal (pode ser da família) fica no cadastro
    const email = role === "student" ? `${crypto.randomUUID()}@alunos.invalid` : b.email!;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) return reply(400, { error: "Não foi possível criar a conta" });

    const { data: id, error } = await admin.rpc("account_register", {
      ...base, p_user: created.data.user.id, p_role: role, p_full_name: b.fullName,
      p_email: b.email ?? null, p_registration: b.registration ?? null, p_birth_date: b.birthDate ?? null,
    });
    if (error) {
      await admin.auth.admin.deleteUser(created.data.user.id); // não deixa conta órfã
      return reply(400, { error: "Cadastro recusado. Confira se a matrícula já existe." });
    }
    return reply(201, { id, temporaryPassword: password });
  }

  if (["block", "unblock", "reset_password"].includes(b.action ?? "") && b.userId) {
    const action = b.action === "reset_password" ? "force_password_change" : b.action!;
    const first = await admin.rpc("account_update", { ...base, p_user: b.userId, p_action: action });
    if (first.error) return reply(403, { error: "Sem permissão" });

    if (b.action === "reset_password") {
      const password = temporaryPassword();
      const changed = await admin.auth.admin.updateUserById(b.userId, { password });
      if (changed.error) return reply(400, { error: "Não foi possível redefinir" });
      // a troca acima libera a conta pelo gatilho; volta a exigir senha própria
      await admin.rpc("account_update", { ...base, p_user: b.userId, p_action: action });
      return reply(200, { temporaryPassword: password });
    }
    const banned = await admin.auth.admin.updateUserById(b.userId, {
      ban_duration: b.action === "block" ? "876000h" : "none",
    });
    if (banned.error) return reply(400, { error: "Bloqueio incompleto no login; tente de novo" });
    return reply(200, { ok: true });
  }

  return reply(400, { error: "Ação inválida" });
});
