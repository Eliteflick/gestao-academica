// Login do aluno por matrícula + senha. Público (verify_jwt = false): a própria
// função limita tentativas e nunca revela se a matrícula existe.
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
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const invalid = () => reply(401, { error: "Matrícula ou senha inválida" });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "Método não permitido" });

  let body: { registration?: unknown; password?: unknown; institutionId?: unknown };
  try { body = await req.json(); } catch { return reply(400, { error: "Requisição inválida" }); }
  const { registration, password, institutionId } = body;
  if (typeof registration !== "string" || typeof password !== "string" ||
      !/^[A-Za-z0-9.\-]{1,30}$/.test(registration.trim()) || password.length < 1 || password.length > 128) {
    return invalid();
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "desconhecido";
  const args = { p_registration: registration, p_institution: typeof institutionId === "string" ? institutionId : null, p_ip: ip };

  const admin = createClient(url, secret, options);
  const { data, error } = await admin.rpc("login_prepare", args).single<{ allowed: boolean; email: string | null }>();
  if (error) return reply(500, { error: "Não foi possível entrar agora" });
  if (!data.allowed) return reply(429, { error: "Muitas tentativas. Aguarde 15 minutos." });

  // cliente separado: a sessão do aluno nunca contamina o cliente administrativo
  const auth = createClient(url, secret, { ...options, global: { headers: { "Sb-Forwarded-For": ip } } });
  // endereço inexistente mantém o mesmo caminho quando a matrícula não existe
  const signIn = await auth.auth.signInWithPassword({ email: data.email ?? "inexistente@alunos.invalid", password });
  const ok = !signIn.error && !!signIn.data.session;
  await admin.rpc("login_register", { ...args, p_success: ok });
  if (!ok) return invalid();

  const { access_token, refresh_token, expires_at } = signIn.data.session!;
  return reply(200, { access_token, refresh_token, expires_at });
});
