import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, initializeTeam } from "../src/db";
import {
  assignAgents,
  createCase,
  history,
  list,
  send,
} from "../src/chat/service";
import { updateTeam } from "../src/auth/team";
import { staff } from "../src/auth/access";
import type { Actor } from "../src/chat/types";
import { contextAllowed, defaults } from "../src/chat/roles";
process.env.AUTH_MODE = "preview";
process.env.PREVIEW_DATA_DIR = "memory://";
delete process.env.DATABASE_URL;
test("staff access, legacy ownership and multiple assignees stay tied to account IDs", async () => {
  const store = await db();
  await store.tx(initializeTeam);
  process.env.AUTH_MODE = "support";
  const tenant = "raptee",
    email = "amjadali@raptee.com";
  const admin: Actor = {
    tenant,
    name: "Amjad Ali",
    role: "agent",
    email,
    sub: "staff:" + (await staff(email)).id,
    admin: true,
  };
  const rider: Actor = {
    tenant,
    name: "Rider",
    role: "rider",
    sub: randomUUID(),
  };
  const update = (who: Actor, data: object) =>
    store.tx((q) => updateTeam(q, who, data));
  const mini = {
    name: "Mini",
    email: "mini@raptee.com",
    active: true,
    staff_role: "Mini Admin",
  };
  await update(admin, mini);
  const member = await staff(mini.email);
  const delegate: Actor = {
    ...admin,
    admin: false,
    email: mini.email,
    name: mini.name,
    sub: "staff:" + member.id,
    permissions: member.permissions,
  };
  const first = {
    email: "one@raptee.com",
    name: "Sam",
    active: true,
    permissions: ["Service"],
  };
  await update(delegate, first);
  await assert.rejects(update(delegate, first), { status: 409 });
  await assert.rejects(
    update(delegate, {
      ...first,
      email: "other@raptee.com",
      staff_role: "Admin",
    }),
    { status: 403 },
  );
  await assert.rejects(update(delegate, { domain: "new.net", active: true }), {
    status: 403,
  });
  await assert.rejects(update(admin, { ...first, email, active: false }), {
    status: 403,
  });
  const sam = {
    ...delegate,
    sub: "staff:" + (await staff(first.email)).id,
    email: first.email,
    name: first.name,
    permissions: ["Service"] as const,
  };
  await assert.rejects(update(sam, mini), { status: 403 });
  assert.equal(contextAllowed("IoT telemetry", sam.permissions), false);
  assert.equal(
    contextAllowed("Mobile console", defaults["Technical Support Agent"]),
    true,
  );
  const id = await createCase(rider, "Question", "Hello", randomUUID());
  await store.query("UPDATE cases SET owner='Sam' WHERE id=$1", [id]);
  await store.tx(initializeTeam);
  assert.equal((await list(sam, 0, "Mine")).length, 1);
  const second = { ...first, email: "two@raptee.com" };
  await update(admin, second);
  const twin = {
    ...sam,
    sub: "staff:" + (await staff(second.email)).id,
    email: second.email,
  };
  assert.equal((await list(twin, 0, "Mine")).length, 0);
  const version = async () => (await history(admin, id, 0, true)).item.version;
  const v = await version();
  await assert.rejects(assignAgents(rider, id, [], v), { status: 403 });
  await assert.rejects(assignAgents(admin, id, ["fake"], v), { status: 400 });
  await assignAgents(admin, id, [sam.sub, delegate.sub], v);
  await assert.rejects(assignAgents(admin, id, [], v), { status: 409 });
  await send(twin, id, "Reply", false, randomUUID());
  for (const a of [sam, delegate])
    assert.equal((await list(a, 0, "Mine"))[0].id, id);
  assert.equal((await list(twin, 0, "Mine")).length, 0);
  assert.equal(
    (await history(rider, id, 0, true)).item.assignee_ids,
    undefined,
  );
  await update(admin, { ...first, active: false });
  assert.equal(await staff(first.email), undefined);
  assert.equal((await list(delegate, 0, "Mine"))[0].owner, "Mini");
  assert.equal((await list(admin, 0, "Unassigned")).length, 0);
  await assignAgents(admin, id, [], await version());
  assert.equal((await list(admin, 0, "Unassigned"))[0].id, id);
  assert.equal((await history(admin, id, 0, true)).messages.length, 2);
});
