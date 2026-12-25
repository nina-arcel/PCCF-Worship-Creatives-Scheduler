import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import type { Request } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import test from "node:test";
import { membersRouter } from "./routes.js";
import { createMembersService } from "./service.js";

const userId = "8e29f0dd-2593-4c0d-9442-8659862267b8";
const positionId = "5320f42a-645a-4a7f-bddd-03d4123441e8";

function makeRequest(
  body: unknown,
  options: {
    params?: Record<string, string>;
    userId?: string;
    db?: Record<string, unknown>;
  } = {},
) {
  return {
    body,
    params: options.params ?? {},
    user: {
      id: options.userId ?? "leader-id",
      email: "leader@example.com",
      full_name: "Team Leader",
      access_role: "leader" as const,
    },
    db: options.db as unknown as SupabaseClient,
  } as Request;
}

function serviceError(promise: Promise<unknown>) {
  return promise.then(
    () => { throw new Error("Expected the service to reject"); },
    (error: unknown) => error as { message: string; status?: number },
  );
}

function createInviteDb(existingProfile: unknown = null, invitedPositions = [positionId]) {
  const calls: { rpc?: { name: string; args: Record<string, unknown> } } = {};
  const db = {
    from(table: string) {
      const query = {
        select() { return this; },
        in() { return Promise.resolve({ data: invitedPositions.map((id) => ({ id })), error: null }); },
        eq() { return this; },
        maybeSingle() { return Promise.resolve({ data: existingProfile, error: null }); },
      };
      assert.ok(table === "positions" || table === "profiles");
      return query;
    },
    rpc(name: string, args: Record<string, unknown>) {
      calls.rpc = { name, args };
      return Promise.resolve({ data: { id: userId, ...args }, error: null });
    },
  };
  return { db, calls };
}

const validInvite = {
  full_name: "New Member",
  email: "NEW.MEMBER@example.com",
  access_role: "member",
  group_label: "jam",
  positions: [{ position_id: positionId }],
};

test("members cannot list, invite, read, or edit through the members endpoints", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/members", (req, _res, next) => {
    req.user = {
      id: "member-id",
      email: "member@example.com",
      full_name: "Member",
      access_role: "member",
    };
    req.db = {} as SupabaseClient;
    next();
  }, membersRouter);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as AddressInfo;
  try {
    const baseUrl = `http://127.0.0.1:${address.port}/api/members`;
    const requests = [
      fetch(baseUrl),
      fetch(baseUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(validInvite) }),
      fetch(`${baseUrl}/${userId}`),
      fetch(`${baseUrl}/${userId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(validInvite) }),
      fetch(`${baseUrl}/${userId}/resend-invite`, { method: "POST" }),
    ];
    const responses = await Promise.all(requests);
    assert.deepEqual(responses.map(({ status }) => status), [403, 403, 403, 403, 403]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("a leader can invite a member and store their role, group, and positions", async () => {
  const { db, calls } = createInviteDb();
  let sentEmail = "";
  let redirectTo = "";
  const service = createMembersService({
    createAdminClient: () => ({
      auth: { admin: { inviteUserByEmail: async (email: string, options: { redirectTo: string }) => {
        sentEmail = email;
        redirectTo = options.redirectTo;
        return { data: { user: { id: userId } }, error: null };
      } } },
    } as unknown as SupabaseClient),
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  try {
    const result = await service.create(makeRequest(validInvite, { db }));
    assert.equal((result as { invitation_sent: boolean }).invitation_sent, true);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }

  assert.equal(sentEmail, "new.member@example.com");
  assert.equal(redirectTo, "https://scheduler.example/set-password");
  assert.equal(calls.rpc?.name, "update_member_details");
  assert.deepEqual(calls.rpc?.args.member_positions, [{ position_id: positionId, level: "regular" }]);
  assert.equal(calls.rpc?.args.member_access_role, "member");
  assert.equal(calls.rpc?.args.member_group_label, "jam");
});

test("an existing profile email is rejected as a duplicate", async () => {
  const { db } = createInviteDb({ id: "existing-member", has_signed_in: true });
  const service = createMembersService({
    createAdminClient: () => { throw new Error("Should not invite an existing email"); },
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  const error = await serviceError(service.create(makeRequest(validInvite, { db })));
  assert.equal(error.status, 409);
  assert.match(error.message, /already exists/i);
});

test("a failed post-invite save can be retried without sending a duplicate invite", async () => {
  const { db, calls } = createInviteDb({ id: userId, has_signed_in: false });
  const service = createMembersService({
    createAdminClient: () => { throw new Error("The existing invitation must not be sent again"); },
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });

  const result = await service.create(makeRequest(validInvite, { db })) as {
    invitation_sent: boolean;
  };

  assert.equal(result.invitation_sent, false);
  assert.equal(calls.rpc?.name, "update_member_details");
});

test("a post-invite database failure explains the email was already sent", async () => {
  const { db: inviteDb } = createInviteDb();
  const db = {
    ...inviteDb,
    rpc: () => Promise.resolve({
    data: null,
    error: { message: "Database temporarily unavailable", code: "08006" },
    }),
  };
  const service = createMembersService({
    createAdminClient: () => ({
      auth: { admin: { inviteUserByEmail: async () => ({
        data: { user: { id: userId } },
        error: null,
      }) } },
    } as unknown as SupabaseClient),
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  try {
    const error = await serviceError(service.create(makeRequest(validInvite, { db })));
    assert.equal(error.status, 502);
    assert.match(error.message, /invitation email was sent/i);
    assert.match(error.message, /submit this email again/i);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});

test("a leader can resend an invite only to a member who has not signed in", async () => {
  let resendOptions: { type: string; email: string; options?: { emailRedirectTo?: string } } | undefined;
  const db = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { email: "pending@example.com", has_signed_in: false },
          error: null,
        }),
      };
    },
  };
  const service = createMembersService({
    createAdminClient: () => { throw new Error("Resend must not use the service-role key"); },
    createPublicClient: () => ({
      auth: { resend: async (options: typeof resendOptions) => {
        resendOptions = options;
        return { error: null };
      } },
    } as unknown as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  try {
    await service.resendInvite(makeRequest(null, { params: { id: userId }, db }));
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
  }
  assert.deepEqual(resendOptions, {
    type: "signup",
    email: "pending@example.com",
    options: { emailRedirectTo: "https://scheduler.example/set-password" },
  });
});

test("invalid role, group, duplicate position, email, and position ID are rejected", async (t) => {
  const service = createMembersService({
    createAdminClient: () => ({} as SupabaseClient),
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  const invalidCases = [
    { ...validInvite, access_role: "owner" },
    { ...validInvite, group_label: "other" },
    { ...validInvite, positions: [{ position_id: positionId }, { position_id: positionId }] },
    { ...validInvite, email: "not-an-email" },
    { ...validInvite, positions: [{ position_id: "not-a-uuid" }] },
  ];
  for (const [index, body] of invalidCases.entries()) {
    await t.test(`invalid input ${index + 1}`, async () => {
      const error = await serviceError(service.create(makeRequest(body, { db: {} })));
      assert.equal(error.status, 400);
    });
  }
});

test("a leader can change their own access role", async () => {
  let saved: Record<string, unknown> | undefined;
  const db = {
    rpc: async (_name: string, values: Record<string, unknown>) => {
      saved = values;
      return { data: { id: userId }, error: null };
    },
  };
  const service = createMembersService({
    createAdminClient: () => ({} as SupabaseClient),
    createPublicClient: () => ({} as SupabaseClient),
    appUrl: () => "https://scheduler.example",
  });
  await service.update(makeRequest({
    ...validInvite,
    access_role: "member",
    positions: [],
  }, { params: { id: userId }, userId, db }));
  assert.equal(saved?.target_member_id, userId);
  assert.equal(saved?.member_access_role, "member");
});

test("a leftover sign-in account blocks an invitation only while it has a profile", async (t) => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  t.after(() => {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  });
  for (const hasProfile of [false, true]) {
    let accountExists = true;
    const deleted: string[] = [];
    const { db } = createInviteDb();
    const from = db.from;
    db.from = (table: string) => {
      const query = from(table);
      let column = "";
      return {
        ...query,
        eq(name?: string) { column = name ?? ""; return this; },
        maybeSingle: async () => ({ data: column === "id" && hasProfile ? { id: "old-account" } : null, error: null }),
      } as ReturnType<typeof from>;
    };
    const service = createMembersService({
      createAdminClient: () => ({
        auth: { admin: {
          inviteUserByEmail: async () => accountExists
            ? { data: { user: null }, error: { code: "email_exists", message: "already been registered" } }
            : { data: { user: { id: userId } }, error: null },
          listUsers: async () => ({
            data: { users: [{ id: "someone-else", email: "x@example.com" }, { id: "old-account", email: "New.Member@example.com" }] },
            error: null,
          }),
          deleteUser: async (id: string) => { deleted.push(id); accountExists = false; return { error: null }; },
        } },
      } as unknown as SupabaseClient),
      createPublicClient: () => ({} as SupabaseClient),
      appUrl: () => "https://scheduler.example",
    });
    const invitation = service.create(makeRequest(validInvite, { db }));
    if (hasProfile) {
      assert.equal((await serviceError(invitation)).status, 409);
      assert.deepEqual(deleted, []);
    } else {
      assert.equal((await invitation as { invitation_sent: boolean }).invitation_sent, true);
      assert.deepEqual(deleted, ["old-account"]);
    }
  }
});

test("a refused invitation email says why", async (t) => {
  const names = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
  const previous = names.map((name) => process.env[name]);
  names.forEach((name) => { process.env[name] = "https://project.example"; });
  t.after(() => names.forEach((name, index) => {
    if (previous[index] === undefined) delete process.env[name];
    else process.env[name] = previous[index];
  }));
  const cases = [
    { refusal: { status: 429, code: "over_email_send_rate_limit" }, status: 429, message: /limit for invitation emails/ },
    { refusal: { status: 429, code: "over_request_rate_limit" }, status: 429, message: /Too many requests/ },
    { refusal: { status: 400, code: "email_address_not_authorized" }, status: 409, message: /custom SMTP/ },
    { refusal: { status: 400, code: "email_address_invalid" }, status: 400, message: /Check the spelling/ },
    { refusal: { status: 403, code: "not_admin" }, status: 502, message: /could not be sent \(not_admin\)/ },
  ];
  for (const { refusal, status, message } of cases) {
    const service = createMembersService({
      createAdminClient: () => ({
        auth: { admin: { inviteUserByEmail: async () => ({ data: { user: null }, error: refusal }) } },
      } as unknown as SupabaseClient),
      createPublicClient: () => ({
        auth: { resend: async () => ({ error: refusal }) },
      } as unknown as SupabaseClient),
      appUrl: () => "https://scheduler.example",
    });
    const pendingDb = {
      from: () => ({
        select() { return this; },
        eq() { return this; },
        single: async () => ({ data: { email: "pending@example.com", has_signed_in: false }, error: null }),
      }),
    };
    for (const attempt of [
      service.create(makeRequest(validInvite, { db: createInviteDb().db })),
      service.resendInvite(makeRequest(null, { params: { id: userId }, db: pendingDb })),
    ]) {
      const error = await serviceError(attempt);
      assert.equal(error.status, status);
      assert.match(error.message, message);
    }
  }
});
