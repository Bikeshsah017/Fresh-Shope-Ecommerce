import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Account, Role } from "@fresh/contracts";
import { api, err, useShop } from "../../frontend/src/state";
import { Form } from "../../frontend/src/customer";

const roles: Role[] = [
  "customer",
  "delivery",
  "warehouse",
  "dispatch",
  "support",
  "admin",
];
type Page = { data: Account[]; meta: { hasMore: boolean } };

export function StaffRoles() {
  const { user, notify } = useShop();
  const [term, setTerm] = useState("");
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [id, select] = useState("");
  const [role, setRole] = useState("");
  const staff = useQuery({
    queryKey: ["staff", user?.id, q, page],
    queryFn: async () =>
      (await api.get<Page>("/staff", { params: { q, page } })).data,
    enabled: user?.role === "admin",
  });
  const rows = staff.data?.data.filter((row) => row.id !== user?.id) ?? [];
  const account = rows.find((row) => row.id === id);
  function choose(value: string) {
    select(value);
    setRole("");
  }
  function browse(value: string, next: number) {
    choose("");
    setQuery(value);
    setPage(next);
  }
  return (
    <section className="panel role-manager">
      <h2>Staff permissions</h2>
      <form
        className="admin-tools"
        onSubmit={(e) => {
          e.preventDefault();
          browse(term.trim(), 1);
        }}
      >
        <label>
          Find an account
          <input
            type="search"
            placeholder="Name or exact email"
            maxLength={254}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        <button type="submit">Find account</button>
        {q && (
          <button
            type="button"
            onClick={() => {
              setTerm("");
              browse("", 1);
            }}
          >
            Clear search
          </button>
        )}
      </form>
      {staff.isLoading ? (
        <p role="status">Loading accounts…</p>
      ) : staff.isError ? (
        <p role="alert">
          {err(staff.error)}{" "}
          <button onClick={() => void staff.refetch()}>Retry</button>
        </p>
      ) : !rows.length ? (
        <p>No other accounts found.</p>
      ) : (
        <Form
          key={id}
          label="Update role"
          disabled={!account || !role || role === account.role}
          submit={async () => {
            if (!account || !role || account.role === role) return;
            await api.patch("/staff/" + account.id, {
              role,
              previousRole: account.role,
            });
            choose("");
            await staff.refetch();
            notify("Role updated. The account must sign in again.");
          }}
        >
          <label>
            Account
            <select
              name="id"
              required
              value={id}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Choose an account</option>
              {rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} · {row.email} · {row.role}
                </option>
              ))}
            </select>
          </label>
          <label>
            New role
            <select
              name="role"
              required
              disabled={!account}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Choose a new role</option>
              {roles.map((value) => (
                <option key={value} disabled={value === account?.role}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {account && role && (
            <small>
              Changing {account.name} from {account.role} to {role} signs them
              out of all active sessions.
            </small>
          )}
        </Form>
      )}
      {(page > 1 || staff.data?.meta.hasMore) && (
        <div className="admin-pager">
          <button disabled={page === 1} onClick={() => browse(q, page - 1)}>
            Previous
          </button>
          Page {page}
          <button
            disabled={!staff.data?.meta.hasMore}
            onClick={() => browse(q, page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
