#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const emailArg = process.argv.find((arg) => arg.startsWith("--email="));
const email = (emailArg?.slice(8) ?? "").trim().toLowerCase();
if (!email) throw new Error("Use --email=alguem@exemplo.com");

function loadEnv(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#")) continue;
    values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return values;
}

const root = process.cwd();
const config = {
  ...loadEnv(path.join(root, ".env.local")),
  ...loadEnv(path.join(root, ".env.production.local")),
  ...loadEnv(path.join(root, "web/.env.local"))
};
const url = config.SUPABASE_URL;
const key = config.SUPABASE_SERVICE_KEY;
if (!url || !key || url.includes("[SENSITIVE]") || key.includes("[SENSITIVE]")) {
  throw new Error("SUPABASE_URL e SUPABASE_SERVICE_KEY precisam conter os valores reais em .env.production.local.");
}

const db = createClient(url, key, { auth: { persistSession: false } });

const { data: user, error: userError } = await db
  .from("app_users")
  .select("id,email,name,status,account_id")
  .eq("email", email)
  .maybeSingle();
if (userError) throw new Error(`app_users: ${userError.message}`);
if (!user) {
  console.log(JSON.stringify({ found_user: false, email }, null, 2));
  process.exit(0);
}

const [accountResult, integrationResult, jobsResult] = await Promise.all([
  db.from("accounts").select("id,name,status,plan,updated_at").eq("id", user.account_id).maybeSingle(),
  db.from("affiliate_integrations")
    .select("id,account_id,provider,status,affiliate_tag,extension_token_hash,last_error,last_tested_at,created_at,updated_at")
    .eq("account_id", user.account_id)
    .eq("provider", "mercado_livre")
    .maybeSingle(),
  db.from("affiliate_generation_jobs")
    .select("id,kind,status,error_code,error_message,created_at,claimed_at,completed_at,expires_at")
    .eq("account_id", user.account_id)
    .eq("provider", "mercado_livre")
    .order("created_at", { ascending: false })
    .limit(20)
]);
if (accountResult.error) throw new Error(`accounts: ${accountResult.error.message}`);
if (integrationResult.error) throw new Error(`affiliate_integrations: ${integrationResult.error.message}`);
if (jobsResult.error) throw new Error(`affiliate_generation_jobs: ${jobsResult.error.message}`);

const integration = integrationResult.data;
console.log(JSON.stringify({
  consulted_at: new Date().toISOString(),
  user,
  account: accountResult.data,
  affiliate_integration: integration
    ? { ...integration, extension_token_hash: integration.extension_token_hash ? "[present]" : null }
    : null,
  recent_jobs: jobsResult.data
}, null, 2));
