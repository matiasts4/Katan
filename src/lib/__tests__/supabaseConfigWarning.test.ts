import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseAdminClient, resetSupabaseConfigWarning } from "@/lib/supabase";

describe("missing service role key warning (S8)", () => {
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = { ...process.env };
    resetSupabaseConfigWarning();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  it("warns once when Supabase is configured without the service role key", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    getSupabaseAdminClient();
    getSupabaseAdminClient();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("stays silent when Supabase is not configured at all", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    getSupabaseAdminClient();
    expect(warn).not.toHaveBeenCalled();
  });
});
