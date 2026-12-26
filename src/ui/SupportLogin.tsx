"use client";
import { useEffect, useState } from "react";
import {
  roles,
  defaults,
  permissions,
  type Permission,
  type StaffRole,
} from "../chat/roles";
import type { Actor } from "../chat/types";
import { api } from "./api";
export function SupportLogin({ agent }: { agent: boolean }) {
  const [target, setTarget] = useState(""),
    [id, setId] = useState(""),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="support-login"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          if (id) {
            await api("v1/auth/otp", "POST", {
              action: "verify",
              challengeId: id,
              code,
            });
            location.reload();
          } else
            setId(
              (
                await api<{ challengeId: string }>("v1/auth/otp", "POST", {
                  action: "start",
                  target: target.trim(),
                })
              ).challengeId,
            );
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {id ? (
        <>
          <label>
            Enter the latest {agent ? "six" : "four"}-digit code for {target}.
            It expires in two minutes.
          </label>
          <input
            required
            aria-label="Verification code"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={agent ? 6 : 4}
            pattern={agent ? "[0-9]{6}" : "[0-9]{4}"}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setId("");
              setCode("");
              setError("");
            }}
          >
            Change details or request another code
          </button>
        </>
      ) : (
        <input
          required
          type={agent ? "email" : "tel"}
          disabled={busy}
          aria-label={agent ? "Staff email" : "Mobile number"}
          placeholder={
            agent ? "Invited work email" : "+91 followed by 10 digits"
          }
          pattern={agent ? undefined : "[+]91[0-9]{10}"}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      )}
      <button disabled={busy} className="primary">
        {busy ? "Please wait…" : id ? "Verify code" : "Send code"}
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
type Directory = {
  agents: {
    name: string;
    email: string;
    admin: boolean;
    active: boolean;
    staff_role: StaffRole;
    permissions: Permission[];
  }[];
  domains: { domain: string }[];
};
function AccessFields({
  actor,
  editing,
}: {
  actor: Actor;
  editing: Directory["agents"][number] | null;
}) {
  const [role, setRole] = useState<StaffRole>(
    editing?.staff_role ?? "Support Agent",
  );
  const allowed = permissions.filter(
    (p) =>
      actor.admin || (p !== "Add agents" && actor.permissions?.includes(p)),
  );
  return (
    <>
      <label>
        Role
        <select
          name="staff_role"
          value={role}
          onChange={(e) => setRole(e.target.value as StaffRole)}
        >
          {roles
            .filter((r) => actor.admin || (r !== "Admin" && r !== "Mini Admin"))
            .map((r) => (
              <option key={r}>{r}</option>
            ))}
        </select>
      </label>
      <fieldset className="access-options" key={role}>
        <legend>Access</legend>
        {allowed.map((p) => (
          <label key={p}>
            <input
              type="checkbox"
              name="permissions"
              value={p}
              disabled={role === "Admin"}
              defaultChecked={(editing?.staff_role === role
                ? editing.permissions
                : defaults[role]
              ).includes(p)}
            />
            {p}
          </label>
        ))}
      </fieldset>
    </>
  );
}
export function ManageAgents({ actor }: { actor: Actor }) {
  const [data, setData] = useState<Directory>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [formKey, setFormKey] = useState(0),
    [search, setSearch] = useState(""),
    [editing, setEditing] = useState<Directory["agents"][number] | null>(null);
  async function update(body?: object, form?: HTMLFormElement) {
    setError("");
    setBusy(true);
    setStatus("");
    try {
      if (body) await api("v1/agents", "POST", body);
      const directory = await api<Directory>("v1/agents");
      setData(directory);
      if (body) {
        form?.reset();
        setFormKey((k) => k + 1);
        setEditing(null);
        setStatus(actor.admin ? "Access updated." : "Agent added.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void update();
  }, []);
  const filtered = data?.agents.filter((a) =>
    (a.name + " " + a.email)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <div className="access-page">
      <div className="eyebrow">Administration</div>
      <h1>Manage access</h1>
      <p>
        Agents need an active account and an approved email domain to sign in.
      </p>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {!data ? (
        busy && <p>Loading team…</p>
      ) : (
        <div className={"access-grid" + (actor.admin ? "" : " add-only")}>
          {actor.admin && (
            <section>
              <input
                type="search"
                aria-label="Search team"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or email"
              />
              {[true, false].map((active) => {
                const group =
                  filtered?.filter((a) => a.active === active) ?? [];
                return (
                  <div key={String(active)} className="team-group">
                    <h2>
                      {active ? "Support team" : "Inactive users"}{" "}
                      <span>{group.length}</span>
                    </h2>
                    {!group.length && (
                      <p>
                        {search
                          ? "No matching agents."
                          : active
                            ? "No active agents."
                            : "No inactive users."}
                      </p>
                    )}
                    {group.map((a) => {
                      const allowed =
                        a.admin ||
                        data.domains.some(
                          (d) => d.domain === a.email.split("@")[1],
                        );
                      return (
                        <div className="member" key={a.email}>
                          <div className="member-info">
                            <b>{a.name}</b>
                            <small>{a.email}</small>
                            <small>
                              {a.staff_role} ·{" "}
                              {a.permissions.join(", ") || "Chat only"}
                            </small>
                          </div>
                          <span
                            className={
                              "access-chip " +
                              (!a.active || !allowed ? "off" : "")
                            }
                          >
                            {!a.active
                              ? "Disabled"
                              : allowed
                                ? "Active"
                                : "Domain blocked"}
                          </span>
                          {actor.email !== a.email && (
                            <div>
                              <button
                                disabled={busy}
                                onClick={() => setEditing(a)}
                              >
                                Edit
                              </button>{" "}
                              <button
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    !a.active ||
                                    confirm(
                                      "Disable access for " + a.email + "?",
                                    )
                                  )
                                    void update({ ...a, active: !a.active });
                                }}
                              >
                                {a.active ? "Disable" : "Enable"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </section>
          )}
          <div className="access-side">
            <section>
              <h2>{editing ? "Edit agent" : "Add agent"}</h2>
              <form
                key={editing?.email ?? formKey}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  const values = Object.fromEntries(new FormData(f));
                  if (
                    !editing &&
                    data.agents.some(
                      (a) =>
                        a.email === String(values.email).trim().toLowerCase(),
                    )
                  ) {
                    setError(
                      "This account already exists. Use Edit in the team list.",
                    );
                    return;
                  }
                  void update(
                    {
                      ...values,
                      permissions:
                        values.staff_role === "Admin"
                          ? permissions
                          : new FormData(f).getAll("permissions"),
                      active: editing?.active ?? true,
                    },
                    f,
                  );
                }}
              >
                <label>
                  Display name
                  <input
                    name="name"
                    defaultValue={editing?.name}
                    required
                    maxLength={80}
                    placeholder="Full name"
                  />
                </label>
                <label>
                  Work email
                  <input
                    name="email"
                    type="email"
                    required
                    readOnly={!!editing}
                    defaultValue={editing?.email}
                    placeholder="name@raptee.com"
                  />
                </label>
                <AccessFields actor={actor} editing={editing} />
                <button className="primary" disabled={busy}>
                  {editing ? "Save changes" : "Add agent"}
                </button>
                {editing && (
                  <button type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                )}
              </form>
            </section>
            {actor.admin && (
              <section>
                <h2>Allowed domains</h2>
                {data.domains.map(({ domain }) => (
                  <div className="member" key={domain}>
                    <b>{domain}</b>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Remove " +
                              domain +
                              "? Agents on this domain will lose access.",
                          )
                        )
                          void update({ domain, active: false });
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = e.currentTarget;
                    void update(
                      { domain: new FormData(f).get("domain"), active: true },
                      f,
                    );
                  }}
                >
                  <label>
                    Email domain
                    <input name="domain" required placeholder="company.com" />
                  </label>
                  <button disabled={busy}>Add domain</button>
                </form>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
