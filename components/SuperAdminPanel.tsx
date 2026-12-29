"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

type SuperPage = "dashboard" | "users" | "demos" | "visitors";

type UserRow = {
  _id: string;
  username: string;
  displayName: string;
  isActive: boolean;
  createdAt: string | null;
};

type DemoRow = {
  _id: string;
  username: string;
  demoPassword: string;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string | null;
};

type VisitorRow = {
  _id: string;
  ip: string;
  country: string;
  countryCode: string;
  city: string;
  region: string;
  userAgent: string;
  firstVisitedAt: string | null;
  lastVisitedAt: string | null;
};

type CountryStat = {
  country: string;
  countryCode: string;
  uniqueVisitors: number;
  percentage: number;
};

type VisitorPayload = {
  summary: {
    totalUniqueIps: number;
    totalCountries: number;
    todayUniqueIps: number;
    topCountry: string;
  };
  byCountry: CountryStat[];
  visitors: VisitorRow[];
};

const ROWS_PER_PAGE = 9;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json();
  if (!body.success) throw new Error(body.error ?? "Request failed");
  return body.data as T;
}

let chartPromise: Promise<void> | null = null;
function loadChart(): Promise<void> {
  if (chartPromise) return chartPromise;
  chartPromise = (async () => {
    if (!window.Chart) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/assets/js/chart.min.js";
        script.async = false;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Failed to load Chart.js"));
        document.body.appendChild(script);
      });
    }
    if (!window.Chart) throw new Error("Chart.js failed to load");
  })().catch((error) => {
    chartPromise = null;
    throw error;
  });
  return chartPromise;
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function formatRemaining(iso: string | null) {
  if (!iso) return "No expiry";
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "Expired";
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h left`;
  }
  return `${hours}h ${mins}m left`;
}

function parseDevice(ua: string) {
  if (!ua) return "Unknown";
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
      ? "Chrome"
      : /Firefox\//i.test(ua)
        ? "Firefox"
        : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Windows/i.test(ua)
    ? "Windows"
    : /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad|iOS/i.test(ua)
        ? "iOS"
        : /Mac OS/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} • ${os}` : browser;
}

function useTable<T extends { _id: string }>(rows: T[], query: string, resetKey: string) {
  const key = `${resetKey}|${query}`;
  const [state, setState] = useState<{ key: string; page: number; selected: string[]; pending: string[] | null }>({
    key,
    page: 1,
    selected: [],
    pending: null,
  });
  const [deleting, setDeleting] = useState(false);
  const active = state.key === key ? state : { key, page: 1, selected: [] as string[], pending: null as string[] | null };
  const filtered = useMemo(
    () => rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query.toLowerCase().trim())),
    [rows, query],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const current = Math.min(active.page, totalPages);
  const pageRows = filtered.slice((current - 1) * ROWS_PER_PAGE, current * ROWS_PER_PAGE);
  const pageIds = pageRows.map((row) => row._id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => active.selected.includes(id));

  const setPage = (page: number) => setState({ ...active, page });
  const setSelected = (next: string[] | ((list: string[]) => string[])) =>
    setState({ ...active, selected: typeof next === "function" ? next(active.selected) : next });
  const setPending = (next: string[] | null) => setState({ ...active, pending: next });
  const toggleRow = (id: string) =>
    setSelected((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  const toggleAll = () =>
    setSelected((list) => (allSelected ? [] : Array.from(new Set([...list, ...pageIds]))));

  return {
    filtered,
    page: current,
    setPage,
    totalPages,
    pageRows,
    allSelected,
    selected: active.selected,
    setSelected,
    pending: active.pending,
    setPending,
    deleting,
    setDeleting,
    toggleRow,
    toggleAll,
  };
}

function Pagination({ page, totalPages, total, onChange }: { page: number; totalPages: number; total: number; onChange: (page: number) => void }) {
  if (total === 0) return <div className="pagination"><span className="page-info">No records</span></div>;
  const start = (page - 1) * ROWS_PER_PAGE + 1;
  const end = Math.min(page * ROWS_PER_PAGE, total);
  const items: Array<number | string> = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 1 && i <= page + 1)) items.push(i);
    else if (i === page - 2 || i === page + 2) items.push(`dots-${i}`);
  }
  return (
    <div className="pagination">
      <span className="page-info">Showing {start}-{end} of {total}</span>
      <div className="page-btns">
        <button className="page-btn" disabled={page === 1} onClick={() => onChange(page - 1)}>‹</button>
        {items.map((item) =>
          typeof item === "number" ? (
            <button key={item} className={item === page ? "page-btn active" : "page-btn"} onClick={() => onChange(item)}>
              {item}
            </button>
          ) : (
            <span key={item} className="page-dots">...</span>
          ),
        )}
        <button className="page-btn" disabled={page === totalPages} onClick={() => onChange(page + 1)}>›</button>
      </div>
    </div>
  );
}

function ConfirmDialog({
  count,
  label,
  busy,
  onCancel,
  onConfirm,
}: {
  count: number;
  label: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="confirm-modal" role="dialog" aria-modal="true">
      <div className="confirm-box">
        <div className="confirm-icon">⚠</div>
        <div className="confirm-message">
          Are you sure you want to delete <strong>{count}</strong> {label}?
        </div>
        <div className="confirm-buttons">
          <button className="confirm-btn confirm-btn-no" disabled={busy} onClick={onCancel}>No</button>
          <button className="confirm-btn confirm-btn-yes" disabled={busy} onClick={onConfirm}>
            {busy ? "Deleting..." : "Yes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SuperAdminPanel({
  username,
  onLogout,
}: {
  username: string;
  onLogout: () => Promise<void>;
}) {
  const [page, setPage] = useState<SuperPage>("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [demos, setDemos] = useState<DemoRow[]>([]);
  const [visitorData, setVisitorData] = useState<VisitorPayload>({
    summary: { totalUniqueIps: 0, totalCountries: 0, todayUniqueIps: 0, topCountry: "N/A" },
    byCountry: [],
    visitors: [],
  });
  const [userModal, setUserModal] = useState<{ open: boolean; row?: UserRow } | null>(null);
  const [demoModal, setDemoModal] = useState<DemoRow | null>(null);

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(""), 3500);
  };

  const reload = useCallback(async () => {
    try {
      const [u, d, v] = await Promise.all([
        api<UserRow[]>("/api/superadmin/users"),
        api<DemoRow[]>("/api/superadmin/demos"),
        api<VisitorPayload>("/api/superadmin/visitors"),
      ]);
      setUsers(u);
      setDemos(d);
      setVisitorData(v);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load super admin data");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const navigate = (next: SuperPage) => {
    setPage(next);
    setMobileMenuOpen(false);
  };

  const toggleSidebar = () => {
    if (window.innerWidth <= 768) setMobileMenuOpen((open) => !open);
    else setSidebarCollapsed((collapsed) => !collapsed);
  };

  const removeMany = async (endpoint: "users" | "demos" | "visitors", ids: string[]) => {
    let removed = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await api(`/api/superadmin/${endpoint}?id=${id}`, { method: "DELETE" });
        removed += 1;
      } catch {
        failed += 1;
      }
    }
    await reload();
    notify(failed ? `${removed} deleted, ${failed} failed.` : `${removed} ${removed === 1 ? "record" : "records"} deleted successfully.`);
  };

  return (
    <main className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${mobileMenuOpen ? "mobile-menu-open" : ""}`}>
      <aside className="sidebar">
        <div className="logo-container">
          <span className="full-logo">Publishers POS</span>
          <span className="short-logo">PP</span>
        </div>
        <nav className="sidebar-nav">
          {([
            ["dashboard", "⌂", "Dashboard"],
            ["users", "♟", "Users"],
            ["demos", "▤", "Demo Accounts"],
            ["visitors", "◎", "Visitors"],
          ] as [SuperPage, string, string][]).map(([key, icon, label]) => (
            <button key={key} className={page === key ? "nav active" : "nav"} onClick={() => navigate(key)}>
              <b>{icon}</b>
              <span>{label}</span>
            </button>
          ))}
          <div className="nav-spacer" />
          <button className="nav logout-nav" onClick={() => void onLogout()}>
            <b>↪</b>
            <span>Logout</span>
          </button>
        </nav>
      </aside>

      <button className="sidebar-overlay" aria-label="Close menu" onClick={() => setMobileMenuOpen(false)} />

      <section className="workspace">
        <header className="topbar">
          <button className="burger-btn" aria-label="Toggle menu" onClick={toggleSidebar}>☰</button>
          <div className="demo-topbar-banner">
            <span className="demo-pill">SUPER ADMIN</span>
            <span className="demo-timer">System Control Panel</span>
          </div>
          <div className="profile">
            <strong>SA</strong>
            <span>
              Super Admin
              <small>{username}</small>
            </span>
          </div>
        </header>

        {notice && <div className="notice">{notice}</div>}

        <div className="content">
          {page === "dashboard" && (
            <SuperDashboard
              users={users}
              demos={demos}
              visitorData={visitorData}
              onNavigate={navigate}
            />
          )}
          {page === "users" && (
            <UsersManager
              rows={users}
              onAdd={() => setUserModal({ open: true })}
              onEdit={(row) => setUserModal({ open: true, row })}
              onDeleteMany={(ids) => removeMany("users", ids)}
            />
          )}
          {page === "demos" && (
            <DemosManager
              rows={demos}
              onEdit={(row) => setDemoModal(row)}
              onDeleteMany={(ids) => removeMany("demos", ids)}
            />
          )}
          {page === "visitors" && (
            <VisitorsManager
              data={visitorData}
              onRefresh={() => void reload()}
              onDeleteMany={(ids) => removeMany("visitors", ids)}
            />
          )}
        </div>
      </section>

      {userModal?.open && (
        <UserModal
          row={userModal.row}
          onClose={() => setUserModal(null)}
          onSaved={async () => {
            await reload();
            setUserModal(null);
            notify(userModal.row ? "User updated successfully." : "New user created! They can now log in.");
          }}
        />
      )}

      {demoModal && (
        <DemoEditModal
          row={demoModal}
          onClose={() => setDemoModal(null)}
          onSaved={async () => {
            await reload();
            setDemoModal(null);
            notify("Demo account updated successfully.");
          }}
        />
      )}
    </main>
  );
}

function SuperDashboard({
  users,
  demos,
  visitorData,
  onNavigate,
}: {
  users: UserRow[];
  demos: DemoRow[];
  visitorData: VisitorPayload;
  onNavigate: (page: SuperPage) => void;
}) {
  const barRef = useRef<HTMLCanvasElement>(null);
  const donutRef = useRef<HTMLCanvasElement>(null);
  const [chartReady, setChartReady] = useState(false);

  useEffect(() => {
    let active = true;
    loadChart().then(() => { if (active) setChartReady(true); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const topCountries = useMemo(() => visitorData.byCountry.slice(0, 6), [visitorData.byCountry]);

  useEffect(() => {
    const Chart = window.Chart;
    if (!chartReady || !Chart) return;
    const charts: Array<{ destroy: () => void }> = [];

    if (barRef.current) {
      charts.push(
        new Chart(barRef.current, {
          type: "bar",
          data: {
            labels: topCountries.length ? topCountries.map((c) => c.country) : ["No data"],
            datasets: [
              {
                label: "Unique Visitors (IPs)",
                data: topCountries.length ? topCountries.map((c) => c.uniqueVisitors) : [0],
                backgroundColor: topCountries.map((_, idx) => ["#f97316", "#111111", "#71717a", "#fb923c", "#3f3f46", "#ea580c"][idx % 6]),
                borderRadius: 8,
                borderSkipped: false,
                maxBarThickness: 48,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { grid: { display: false }, ticks: { color: "#888", font: { size: 11 } } },
              y: { beginAtZero: true, grid: { color: "#f0f0f0" }, ticks: { color: "#888", precision: 0, font: { size: 11 } } },
            },
          },
        }),
      );
    }

    if (donutRef.current) {
      charts.push(
        new Chart(donutRef.current, {
          type: "doughnut",
          data: {
            labels: ["Users", "Demo Accounts", "Unique Visitors"],
            datasets: [
              {
                data: [users.length, demos.length, visitorData.summary.totalUniqueIps],
                backgroundColor: ["#f97316", "#111111", "#9ca3af"],
                borderWidth: 0,
                hoverOffset: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "72%",
            plugins: { legend: { position: "bottom", labels: { color: "#333", padding: 16, font: { size: 12 } } } },
          },
        }),
      );
    }

    return () => charts.forEach((c) => c.destroy());
  }, [chartReady, topCountries, users.length, demos.length, visitorData.summary.totalUniqueIps]);

  const activeUsersCount = users.filter((u) => u.isActive).length;

  return (
    <>
      <div className="page-header dash-heading">
        <div>
          <h1>Super Admin Dashboard</h1>
          <p>Manage users, demo accounts, and unique website visitors</p>
        </div>
        <span className="dash-date-chip">
          {new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
        </span>
      </div>

      <div className="dash-row1">
        <div className="dcard">
          <div className="dcard-label">Total Users</div>
          <div className="dcard-num">{users.length}</div>
          <div className="dcard-sub">{activeUsersCount} active</div>
        </div>
        <div className="dcard">
          <div className="dcard-label">Demo Accounts</div>
          <div className="dcard-num">{demos.length}</div>
          <div className="dcard-sub">Auto-expire 24h</div>
        </div>
        <div className="dcard">
          <div className="dcard-label">Unique Visitors</div>
          <div className="dcard-num">{visitorData.summary.totalUniqueIps}</div>
          <div className="dcard-sub">1 entry per IP</div>
        </div>
        <div className="dcard">
          <div className="dcard-label">Countries</div>
          <div className="dcard-num">{visitorData.summary.totalCountries}</div>
          <div className="dcard-sub">Top: {visitorData.summary.topCountry}</div>
        </div>
        <div className="dcard dcard-gold">
          <div className="dcard-label">Active Accounts</div>
          <div className="dcard-num dcard-num-light">{activeUsersCount + demos.length}</div>
          <div className="dcard-split">
            <span>Users: {activeUsersCount}</span>
            <span>Demos: {demos.length}</span>
          </div>
        </div>
        <div className="dcard dcard-dark">
          <div className="dcard-label">Today&apos;s Visitors</div>
          <div className="dcard-num dcard-num-gold">{visitorData.summary.todayUniqueIps}</div>
          <div className="dcard-split">
            <span>Unique IPs</span>
            <span>All-time: {visitorData.summary.totalUniqueIps}</span>
          </div>
        </div>
      </div>

      <div className="dash-row2">
        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Unique Visitors by Country</span>
            <button className="link-btn" onClick={() => onNavigate("visitors")}>View details</button>
          </div>
          <div className="chart-box"><canvas ref={barRef} /></div>
        </div>
        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Platform Overview</span>
          </div>
          <div className="chart-box"><canvas ref={donutRef} /></div>
        </div>
      </div>

      <div className="dash-row3">
        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Recent Visitors (Unique IPs)</span>
            <button className="link-btn" onClick={() => onNavigate("visitors")}>View all</button>
          </div>
          <table className="recent-table">
            <thead>
              <tr><th>IP Address</th><th>Country</th><th>Last Visit</th></tr>
            </thead>
            <tbody>
              {visitorData.visitors.slice(0, 5).map((v) => (
                <tr key={v._id}>
                  <td><b>{v.ip}</b></td>
                  <td>{v.country}{v.city ? `, ${v.city}` : ""}</td>
                  <td className="recent-amount">{formatDate(v.lastVisitedAt)}</td>
                </tr>
              ))}
              {!visitorData.visitors.length && <tr><td colSpan={3} className="empty">No visitors yet</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Recent Users</span>
            <button className="link-btn" onClick={() => onNavigate("users")}>Manage users</button>
          </div>
          <table className="recent-table">
            <thead>
              <tr><th>Username</th><th>Name</th><th>Status</th></tr>
            </thead>
            <tbody>
              {users.slice(0, 5).map((u) => (
                <tr key={u._id}>
                  <td><b>{u.username}</b></td>
                  <td>{u.displayName || "—"}</td>
                  <td className="recent-amount">{u.isActive ? "Active" : "Disabled"}</td>
                </tr>
              ))}
              {!users.length && <tr><td colSpan={3} className="empty">No users yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function UsersManager({
  rows,
  onAdd,
  onEdit,
  onDeleteMany,
}: {
  rows: UserRow[];
  onAdd: () => void;
  onEdit: (row: UserRow) => void;
  onDeleteMany: (ids: string[]) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const table = useTable(rows, query, "sa-users");

  const confirmDelete = async () => {
    if (!table.pending?.length) return;
    table.setDeleting(true);
    try {
      await onDeleteMany(table.pending);
      table.setSelected([]);
    } finally {
      table.setDeleting(false);
      table.setPending(null);
    }
  };

  return (
    <>
      <div className="page-header">
        <h1>Users Management</h1>
        <p>Users added here can log in directly from the login page with their own POS workspace.</p>
      </div>
      <div className="toolbar">
        <div className="toolbar-actions">
          <button className="outline-btn" onClick={onAdd}>＋ Add New User</button>
          {table.selected.length > 0 && (
            <button className="btn-delete-selected" onClick={() => table.setPending(table.selected)}>
              ⌫ Delete ({table.selected.length})
            </button>
          )}
        </div>
        <input placeholder="Search users..." value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="panel table-panel">
        <table>
          <thead>
            <tr>
              <th className="select-col">
                <input
                  type="checkbox"
                  className="select-checkbox"
                  checked={table.allSelected}
                  ref={(el) => { if (el) el.indeterminate = table.selected.length > 0 && !table.allSelected; }}
                  onChange={table.toggleAll}
                />
              </th>
              <th>Username</th>
              <th>Name</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {table.pageRows.map((row) => (
              <tr key={row._id}>
                <td className="select-col">
                  <input
                    type="checkbox"
                    className="select-checkbox"
                    checked={table.selected.includes(row._id)}
                    onChange={() => table.toggleRow(row._id)}
                  />
                </td>
                <td><b>{row.username}</b></td>
                <td>{row.displayName || "—"}</td>
                <td>
                  <span className={row.isActive ? "sa-badge sa-badge-active" : "sa-badge sa-badge-off"}>
                    {row.isActive ? "Active" : "Disabled"}
                  </span>
                </td>
                <td>{formatDate(row.createdAt)}</td>
                <td className="actions">
                  <button title="Edit user" onClick={() => onEdit(row)}>✎</button>
                  <button className="danger" title="Delete user" onClick={() => table.setPending([row._id])}>⌫</button>
                </td>
              </tr>
            ))}
            {!table.pageRows.length && <tr><td colSpan={6} className="empty">No users found</td></tr>}
          </tbody>
        </table>
        <Pagination page={table.page} totalPages={table.totalPages} total={table.filtered.length} onChange={table.setPage} />
      </div>

      {table.pending && (
        <ConfirmDialog
          count={table.pending.length}
          label={table.pending.length === 1 ? "user (and all their data)" : "users (and all their data)"}
          busy={table.deleting}
          onCancel={() => table.setPending(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </>
  );
}

function DemosManager({
  rows,
  onEdit,
  onDeleteMany,
}: {
  rows: DemoRow[];
  onEdit: (row: DemoRow) => void;
  onDeleteMany: (ids: string[]) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const table = useTable(rows, query, "sa-demos");

  const confirmDelete = async () => {
    if (!table.pending?.length) return;
    table.setDeleting(true);
    try {
      await onDeleteMany(table.pending);
      table.setSelected([]);
    } finally {
      table.setDeleting(false);
      table.setPending(null);
    }
  };

  return (
    <>
      <div className="page-header">
        <h1>Demo Accounts</h1>
        <p>View, edit, extend, or delete temporary 24-hour demo accounts.</p>
      </div>
      <div className="toolbar">
        <div className="toolbar-actions">
          {table.selected.length > 0 && (
            <button className="btn-delete-selected" onClick={() => table.setPending(table.selected)}>
              ⌫ Delete ({table.selected.length})
            </button>
          )}
        </div>
        <input placeholder="Search demo accounts..." value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="panel table-panel">
        <table>
          <thead>
            <tr>
              <th className="select-col">
                <input
                  type="checkbox"
                  className="select-checkbox"
                  checked={table.allSelected}
                  ref={(el) => { if (el) el.indeterminate = table.selected.length > 0 && !table.allSelected; }}
                  onChange={table.toggleAll}
                />
              </th>
              <th>Demo Email / Username</th>
              <th>Password</th>
              <th>Status</th>
              <th>Expires</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {table.pageRows.map((row) => (
              <tr key={row._id}>
                <td className="select-col">
                  <input
                    type="checkbox"
                    className="select-checkbox"
                    checked={table.selected.includes(row._id)}
                    onChange={() => table.toggleRow(row._id)}
                  />
                </td>
                <td><b>{row.username}</b></td>
                <td><code>{row.demoPassword || "—"}</code></td>
                <td>
                  <span className={row.isActive ? "sa-badge sa-badge-active" : "sa-badge sa-badge-off"}>
                    {row.isActive ? "Active" : "Disabled"}
                  </span>
                </td>
                <td>{formatRemaining(row.expiresAt)}</td>
                <td>{formatDate(row.createdAt)}</td>
                <td className="actions">
                  <button title="Edit demo account" onClick={() => onEdit(row)}>✎</button>
                  <button className="danger" title="Delete demo account" onClick={() => table.setPending([row._id])}>⌫</button>
                </td>
              </tr>
            ))}
            {!table.pageRows.length && <tr><td colSpan={7} className="empty">No active demo accounts</td></tr>}
          </tbody>
        </table>
        <Pagination page={table.page} totalPages={table.totalPages} total={table.filtered.length} onChange={table.setPage} />
      </div>

      {table.pending && (
        <ConfirmDialog
          count={table.pending.length}
          label={table.pending.length === 1 ? "demo account" : "demo accounts"}
          busy={table.deleting}
          onCancel={() => table.setPending(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </>
  );
}

function VisitorsManager({
  data,
  onRefresh,
  onDeleteMany,
}: {
  data: VisitorPayload;
  onRefresh: () => void;
  onDeleteMany: (ids: string[]) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [chartReady, setChartReady] = useState(false);
  const countryChartRef = useRef<HTMLCanvasElement>(null);
  const table = useTable(data.visitors, query, "sa-visitors");

  useEffect(() => {
    let active = true;
    loadChart().then(() => { if (active) setChartReady(true); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const Chart = window.Chart;
    if (!chartReady || !Chart || !countryChartRef.current) return;
    const top = data.byCountry.slice(0, 10);
    const chart = new Chart(countryChartRef.current, {
      type: "bar",
      data: {
        labels: top.length ? top.map((c) => c.country) : ["No data"],
        datasets: [
          {
            label: "Unique Visitors (1 per IP)",
            data: top.length ? top.map((c) => c.uniqueVisitors) : [0],
            backgroundColor: "#f97316",
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 48,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#666", font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: "#f0f0f0" }, ticks: { color: "#666", precision: 0 } },
        },
      },
    });
    return () => chart.destroy();
  }, [chartReady, data.byCountry]);

  const confirmDelete = async () => {
    if (!table.pending?.length) return;
    table.setDeleting(true);
    try {
      await onDeleteMany(table.pending);
      table.setSelected([]);
    } finally {
      table.setDeleting(false);
      table.setPending(null);
    }
  };

  return (
    <>
      <div className="page-header dash-heading">
        <div>
          <h1>Website Visitors</h1>
          <p>Unique visitors tracked strictly once per IP address (page refreshes are never double-counted).</p>
        </div>
        <button className="outline-btn" onClick={onRefresh}>↻ Refresh</button>
      </div>

      <div className="dash-row1 sa-visitor-cards">
        <div className="dcard dcard-gold">
          <div className="dcard-label">Unique Visitors</div>
          <div className="dcard-num dcard-num-light">{data.summary.totalUniqueIps}</div>
          <div className="dcard-sub" style={{ color: "rgba(255,255,255,.8)" }}>1 record per unique IP</div>
        </div>
        <div className="dcard dcard-dark">
          <div className="dcard-label">Today&apos;s Unique IPs</div>
          <div className="dcard-num dcard-num-gold">{data.summary.todayUniqueIps}</div>
          <div className="dcard-sub" style={{ color: "rgba(255,255,255,.7)" }}>Active today</div>
        </div>
        <div className="dcard">
          <div className="dcard-label">Countries</div>
          <div className="dcard-num">{data.summary.totalCountries}</div>
          <div className="dcard-sub">Unique locations</div>
        </div>
        <div className="dcard">
          <div className="dcard-label">Top Country</div>
          <div className="dcard-num" style={{ fontSize: 22 }}>{data.summary.topCountry}</div>
          <div className="dcard-sub">
            {data.byCountry[0] ? `${data.byCountry[0].uniqueVisitors} unique visitors (${data.byCountry[0].percentage}%)` : "No data yet"}
          </div>
        </div>
      </div>

      <div className="dash-row2">
        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Visitors by Country (Chart)</span>
          </div>
          <div className="chart-box"><canvas ref={countryChartRef} /></div>
        </div>

        <div className="dchart-card">
          <div className="dchart-header">
            <span className="dchart-title">Country Breakdown</span>
          </div>
          <div className="sa-country-list">
            {data.byCountry.map((item) => (
              <div key={item.country} className="sa-country-row">
                <div className="sa-country-meta">
                  <strong>{item.country}</strong>
                  <span>{item.uniqueVisitors} {item.uniqueVisitors === 1 ? "person" : "people"} ({item.percentage}%)</span>
                </div>
                <div className="sa-progress-track">
                  <div className="sa-progress-fill" style={{ width: `${Math.max(4, item.percentage)}%` }} />
                </div>
              </div>
            ))}
            {!data.byCountry.length && <div className="empty">No country data yet</div>}
          </div>
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-actions">
          {table.selected.length > 0 && (
            <button className="btn-delete-selected" onClick={() => table.setPending(table.selected)}>
              ⌫ Delete ({table.selected.length})
            </button>
          )}
        </div>
        <input placeholder="Search by IP, country, city..." value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="panel table-panel">
        <table>
          <thead>
            <tr>
              <th className="select-col">
                <input
                  type="checkbox"
                  className="select-checkbox"
                  checked={table.allSelected}
                  ref={(el) => { if (el) el.indeterminate = table.selected.length > 0 && !table.allSelected; }}
                  onChange={table.toggleAll}
                />
              </th>
              <th>IP Address</th>
              <th>Country</th>
              <th>City / Region</th>
              <th>Device</th>
              <th>First Visit</th>
              <th>Last Visit</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {table.pageRows.map((row) => (
              <tr key={row._id}>
                <td className="select-col">
                  <input
                    type="checkbox"
                    className="select-checkbox"
                    checked={table.selected.includes(row._id)}
                    onChange={() => table.toggleRow(row._id)}
                  />
                </td>
                <td><code>{row.ip}</code></td>
                <td><b>{row.country}</b>{row.countryCode ? ` (${row.countryCode})` : ""}</td>
                <td>{[row.city, row.region].filter(Boolean).join(", ") || "—"}</td>
                <td>{parseDevice(row.userAgent)}</td>
                <td>{formatDate(row.firstVisitedAt)}</td>
                <td>{formatDate(row.lastVisitedAt)}</td>
                <td className="actions">
                  <button className="danger" title="Delete visitor record" onClick={() => table.setPending([row._id])}>⌫</button>
                </td>
              </tr>
            ))}
            {!table.pageRows.length && <tr><td colSpan={8} className="empty">No visitors recorded yet</td></tr>}
          </tbody>
        </table>
        <Pagination page={table.page} totalPages={table.totalPages} total={table.filtered.length} onChange={table.setPage} />
      </div>

      {table.pending && (
        <ConfirmDialog
          count={table.pending.length}
          label={table.pending.length === 1 ? "visitor record" : "visitor records"}
          busy={table.deleting}
          onCancel={() => table.setPending(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </>
  );
}

function UserModal({
  row,
  onClose,
  onSaved,
}: {
  row?: UserRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [username, setUsername] = useState(row?.username ?? "");
  const [displayName, setDisplayName] = useState(row?.displayName ?? "");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(row ? row.isActive : true);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { username, displayName, isActive };
      if (password.trim()) payload.password = password;
      await api(`/api/superadmin/users${row ? `?id=${row._id}` : ""}`, {
        method: row ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      await onSaved();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not save user");
      setSaving(false);
    }
  };

  return (
    <div className="overlay">
      <form className="modal" onSubmit={(e) => void submit(e)}>
        <div className="modal-head">
          <h3>{row ? "Edit User" : "Add New User"}</h3>
          <button disabled={saving} type="button" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <label>
            Username / Email
            <input
              disabled={saving}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. ali_store or user@pos.com"
            />
          </label>
          <label>
            Display Name
            <input
              disabled={saving}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Ali Book Depot"
            />
          </label>
          <label>
            {row ? "New Password (leave blank to keep current)" : "Password"}
            <input
              disabled={saving}
              required={!row}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={row ? "Leave blank to keep unchanged" : "Minimum 4 characters"}
            />
          </label>
          <label className="sa-check-label">
            <input
              disabled={saving}
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            Account Active (can log in)
          </label>
        </div>
        <div className="modal-foot">
          <button disabled={saving} type="button" className="outline-btn" onClick={onClose}>Cancel</button>
          <button disabled={saving} className="gold-btn">{saving ? "Saving..." : "Save"}</button>
        </div>
      </form>
    </div>
  );
}

function DemoEditModal({
  row,
  onClose,
  onSaved,
}: {
  row: DemoRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [username, setUsername] = useState(row.username);
  const [password, setPassword] = useState(row.demoPassword);
  const [extendHours, setExtendHours] = useState("0");
  const [isActive, setIsActive] = useState(row.isActive);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { username, isActive };
      if (password.trim() && password !== row.demoPassword) payload.password = password;
      if (Number(extendHours) > 0) payload.extendHours = Number(extendHours);
      await api(`/api/superadmin/demos?id=${row._id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      await onSaved();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not update demo account");
      setSaving(false);
    }
  };

  return (
    <div className="overlay">
      <form className="modal" onSubmit={(e) => void submit(e)}>
        <div className="modal-head">
          <h3>Edit Demo Account</h3>
          <button disabled={saving} type="button" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <label>
            Demo Username
            <input disabled={saving} required value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label>
            Demo Password
            <input disabled={saving} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label>
            Extend Expiry
            <select disabled={saving} value={extendHours} onChange={(e) => setExtendHours(e.target.value)} className="sa-select">
              <option value="0">No change ({formatRemaining(row.expiresAt)})</option>
              <option value="24">+24 Hours</option>
              <option value="48">+48 Hours</option>
              <option value="168">+7 Days</option>
            </select>
          </label>
          <label className="sa-check-label">
            <input disabled={saving} type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Account Active
          </label>
        </div>
        <div className="modal-foot">
          <button disabled={saving} type="button" className="outline-btn" onClick={onClose}>Cancel</button>
          <button disabled={saving} className="gold-btn">{saving ? "Saving..." : "Save Changes"}</button>
        </div>
      </form>
    </div>
  );
}
