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

// Senha do primeiro acesso do aluno, a pedido da escola: matrícula@ano. A troca é obrigatória.
function firstPassword(registration: string): string {
  const year = /^20\d\d/.test(registration) ? registration.slice(0, 4) : String(new Date().getFullYear());
  return `${registration}@${year}`;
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

    const registration = (b.registration ?? "").trim();
    if (role === "student" && !registration) return reply(400, { error: "Matrícula obrigatória" });
    const password = role === "student" ? firstPassword(registration) : temporaryPassword();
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

  // lista da turma: um aluno por chamada; a matrícula é gerada no banco
  if (b.action === "import_student") {
    const name = (b.fullName ?? "").trim();
    if (name.length < 3 || name.length > 120 || !b.classId || !b.institutionId) return reply(400, { error: "Dados incompletos" });
    const check = await admin.rpc("account_check", { ...base, p_target_role: "student" });
    if (check.error) return reply(403, { error: "Sem permissão" });
    const password = temporaryPassword();
    const created = await admin.auth.admin.createUser({ email: `${crypto.randomUUID()}@alunos.invalid`, password, email_confirm: true });
    if (created.error) return reply(400, { error: "Não foi possível criar a conta" });
    const { data: registration, error } = await admin.rpc("import_student", { ...base, p_user: created.data.user.id, p_full_name: name, p_class: b.classId });
    if (error) {
      await admin.auth.admin.deleteUser(created.data.user.id);
      return reply(400, { error: "Cadastro recusado" });
    }
    // a matrícula só existe agora: grava a senha padrão e volta a exigir a troca (o gatilho a libera)
    const userId = created.data.user.id;
    const initial = firstPassword(registration as string);
    const changed = await admin.auth.admin.updateUserById(userId, { password: initial });
    if (changed.error) return reply(201, { registration, temporaryPassword: password });
    const flagged = await admin.rpc("account_update", { ...base, p_user: userId, p_action: "force_password_change" });
    if (flagged.error) {
      // sem a exigência de troca, a senha previsível não pode ficar
      await admin.auth.admin.updateUserById(userId, { password: temporaryPassword() });
      await admin.rpc("account_update", { ...base, p_user: userId, p_action: "force_password_change" });
      return reply(400, { error: "Cadastrado sem senha; use “Nova senha” na aba Alunos" });
    }
    return reply(201, { registration, temporaryPassword: initial });
  }

  if (b.action === "delete_admin" && b.userId) {
    const removed = await admin.rpc("remove_admin", { ...base, p_user: b.userId });
    if (removed.error) return reply(403, { error: "Sem permissão" });
    // exclusão lógica no login: apaga o acesso e libera o e-mail
    const gone = await admin.auth.admin.deleteUser(b.userId, true);
    if (gone.error) return reply(200, { warning: "Acesso removido, mas o e-mail não foi liberado para novo cadastro." });
    return reply(200, { ok: true });
  }

  if (b.action === "delete_student" && b.userId) {
    const removed = await admin.rpc("remove_student", { ...base, p_user: b.userId });
    if (removed.error) return reply(403, { error: "Sem permissão" });
    // com histórico guardado o login é apagado de forma lógica, para o perfil continuar existindo
    const gone = await admin.auth.admin.deleteUser(b.userId, removed.data === "arquivado");
    if (gone.error) console.error("login de aluno excluído não foi apagado", gone.error.code);
    return reply(200, { result: removed.data });
  }

  if (b.action === "change_email" && b.userId) {
    const email = (b.email ?? "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return reply(400, { error: "E-mail inválido" });
    // o banco confirma que quem pede pode e que o alvo é um professor, antes de mexer no login
    const set = await admin.rpc("set_teacher_email", { ...base, p_user: b.userId, p_email: email });
    if (set.error) return reply(403, { error: "Sem permissão" });
    const changed = await admin.auth.admin.updateUserById(b.userId, { email, email_confirm: true });
    if (changed.error) {
      await admin.rpc("set_teacher_email", { ...base, p_user: b.userId, p_email: set.data });
      return reply(400, { error: changed.error.code === "email_exists" ? "Este e-mail já está em uso" : "Não foi possível alterar o e-mail" });
    }
    return reply(200, { ok: true });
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
