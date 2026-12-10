import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("convites de colaboradores", () => {
  it("cria o convite somente dentro da conta administrada", () => {
    const route = read("web/app/api/users/route.ts");
    expect(route).toContain('guardAdminMutation(request, "user_invite_ip")');
    expect(route).toContain("inviteUserByEmail");
    expect(route).toContain("account_id: context.accountId");
    expect(route).toContain('role: "operator"');
    expect(route).toContain('status: "pending"');
    expect(route).not.toContain("account_id: parsed.data");
  });

  it("ativa o colaborador ao consumir o link e cria uma sessão completa", () => {
    const confirm = read("web/app/auth/confirm/route.ts");
    const hashSession = read("web/app/api/auth/hash-session/route.ts");
    for (const source of [confirm, hashSession]) {
      expect(source).toContain("activateInvitedUserProfile");
      expect(source).toContain("accountId: profile.account_id");
    }
  });

  it("não confia em metadados editáveis pelo usuário para definir a conta", () => {
    const migration = read("supabase/migrations/20261006133000_harden_app_user_provisioning.sql");
    expect(migration).toContain("new.raw_app_meta_data->>'account_id'");
    expect(migration).not.toContain("new.raw_user_meta_data->>'account_id'");
    expect(migration).toContain("v_source not in ('hubla', 'internal_admin')");
  });
});
