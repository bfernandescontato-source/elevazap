import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { guardAdminMutation, requireAccountContext, requireAdminRole } from "@/lib/security";
import { supabaseAdmin } from "@/lib/supabase";
import { appUrl } from "@/lib/env";

export async function GET() {
  const guard = await requireAdminRole();
  if (guard) return guard;
  const context = await requireAccountContext();
  if (context.error) return context.error;
  const { data, error } = await supabaseAdmin().from("app_users")
    .select("id,email,name,role,status,approved_at,created_at").eq("account_id", context.accountId)
    .order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: data || [] });
}

export async function POST(request: NextRequest) {
  const mutationGuard = await guardAdminMutation(request, "user_invite_ip");
  if (mutationGuard) return mutationGuard;
  const context = await requireAccountContext();
  if (context.error) return context.error;
  const session = await getSession();
  const parsed = z.object({
    email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
    name: z.string().trim().min(2, "Informe um nome com pelo menos 2 caracteres.").max(100).optional()
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Convite inválido." }, { status: 400 });

  const admin = supabaseAdmin({ timeoutMs: 15_000 });
  const { data: existing, error: existingError } = await admin.from("app_users")
    .select("id,account_id").eq("email", parsed.data.email).maybeSingle();
  if (existingError) return NextResponse.json({ error: "Não foi possível verificar este e-mail agora." }, { status: 500 });
  if (existing) {
    const message = existing.account_id === context.accountId
      ? "Este e-mail já está vinculado à sua conta."
      : "Este e-mail já pertence a outra conta.";
    return NextResponse.json({ error: message }, { status: 409 });
  }

  const invited = await admin.auth.admin.inviteUserByEmail(parsed.data.email, {
    redirectTo: `${appUrl()}/auth/confirm?next=/dashboard`,
    data: {
      name: parsed.data.name || null,
      source: "account_invite",
      invited_by: session?.userId || null,
    }
  });
  if (invited.error || !invited.data.user) {
    const duplicate = /already|registered|exists/i.test(invited.error?.message || "");
    return NextResponse.json({ error: duplicate ? "Este e-mail já possui um cadastro." : "Não foi possível enviar o convite agora." }, { status: duplicate ? 409 : 502 });
  }

  const now = new Date().toISOString();
  const { data: user, error: profileError } = await admin.from("app_users").insert({
    id: invited.data.user.id,
    account_id: context.accountId,
    email: parsed.data.email,
    name: parsed.data.name || null,
    role: "operator",
    status: "pending",
    approved_at: null,
    approved_by: session?.userId || null,
    updated_at: now,
  }).select("id,email,name,role,status,approved_at,created_at").single();
  if (profileError) {
    await admin.auth.admin.deleteUser(invited.data.user.id).catch(() => undefined);
    return NextResponse.json({ error: "O convite não pôde ser vinculado à conta." }, { status: 500 });
  }
  return NextResponse.json({ user, message: "Convite enviado por e-mail." }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const mutationGuard = await guardAdminMutation(request, "user_management_ip");
  if (mutationGuard) return mutationGuard;
  const roleGuard = await requireAdminRole();
  if (roleGuard) return roleGuard;
  const session = await getSession();
  const context = await requireAccountContext();
  if (context.error) return context.error;
  const parsed = z.object({
    id: z.string().uuid(),
    status: z.enum(["active", "disabled"]).optional(),
    role: z.enum(["admin", "operator"]).optional()
  }).refine((value) => value.status || value.role).safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Alteração inválida." }, { status: 400 });
  if (parsed.data.id === session?.userId && (parsed.data.status === "disabled" || parsed.data.role === "operator")) {
    return NextResponse.json({ error: "Você não pode remover o próprio acesso administrativo." }, { status: 400 });
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.status) {
    update.status = parsed.data.status;
    update.approved_at = parsed.data.status === "active" ? new Date().toISOString() : null;
    update.approved_by = parsed.data.status === "active" ? session?.userId : null;
  }
  if (parsed.data.role) update.role = parsed.data.role;
  const { data, error } = await supabaseAdmin().from("app_users").update(update).eq("id", parsed.data.id).eq("account_id", context.accountId)
    .select("id,email,name,role,status,approved_at,created_at").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ user: data });
}
