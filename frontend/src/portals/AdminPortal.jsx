import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ClipboardList,
  Clock3,
  Download,
  Filter,
  Info,
  MapPin,
  MoreHorizontal,
  Pencil,
  Power,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  SlidersHorizontal,
  Users,
  WalletCards,
  Wrench,
} from "lucide-react";
import {
  analyticsService,
  auditService,
  bookingService,
  branchService,
  customerService,
  facilityService,
  paymentService,
  settingsService,
  staffService,
} from "../services/platformApi.js";
import { formatCurrency, formatDate, formatTime, localDate } from "../domain/business.js";
import { EmptyState, FormField, LoadingRows, MetricCard, Modal, PageHeading, Pagination, StatusBadge } from "../components/ui.jsx";
import { usePortalData } from "../components/usePortalData.js";

const SPORTS = [
  { id: "football", label: "Football" },
  { id: "cricket", label: "Cricket" },
  { id: "tennis", label: "Tennis" },
  { id: "badminton", label: "Badminton" },
];

function useAdminData() {
  const loader = useCallback(async () => {
    const [summary, bookings, branches, facilities, staff, customers, payments, settings, auditLogs] = await Promise.all([
      analyticsService.summary(),
      bookingService.list(),
      branchService.list(),
      facilityService.list(),
      staffService.list(),
      customerService.list(),
      paymentService.list(),
      settingsService.get(),
      auditService.list(),
    ]);
    return {
      summary: summary.data,
      bookings: bookings.data,
      branches: branches.data,
      facilities: facilities.data,
      staff: staff.data,
      customers: customers.data,
      payments: payments.data,
      settings: settings.data,
      auditLogs: auditLogs.data,
    };
  }, []);
  return usePortalData(loader);
}

function BookingTable({ bookings, onCancel }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [bookings]);
  if (!bookings.length) return <EmptyState icon={CalendarDays} title="No bookings match" description="Try widening your search or clearing the status filter." />;
  const pageSize = 5;
  const pageBookings = bookings.slice((page - 1) * pageSize, page * pageSize);
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr><th>BOOKING</th><th>CUSTOMER</th><th>FACILITY</th><th>DATE & TIME</th><th>AMOUNT</th><th>PAYMENT</th><th>STATUS</th><th /></tr></thead>
        <tbody>
          {pageBookings.map((booking) => (
            <tr key={booking.id}>
              <td><strong className="reference">{booking.reference}</strong><small>{booking.source === "walk_in" ? "Walk-in" : "Online"}</small></td>
              <td><strong>{booking.customer?.name || "Guest"}</strong><small>{booking.customer?.phone || booking.customer?.email || "—"}</small></td>
              <td><strong>{booking.facility?.name}</strong><small>{booking.branch?.name}</small></td>
              <td><strong>{formatDate(booking.date, { day: "numeric", month: "short", year: "numeric" })}</strong><small>{formatTime(booking.scheduledStart)} – {formatTime(booking.scheduledEnd)}</small></td>
              <td className="currency-cell">{formatCurrency(booking.amount, booking.currency)}</td>
              <td><StatusBadge status={booking.paymentStatus} /></td>
              <td><StatusBadge status={booking.status} /></td>
              <td>{booking.status === "confirmed" && <button className="text-button text-danger" onClick={() => onCancel(booking)}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination total={bookings.length} page={page} pageSize={pageSize} onChange={setPage} />
    </div>
  );
}

function DashboardMetric({ label, value, note, icon: Icon, series }) {
  const maxValue = Math.max(1, ...series);
  const bars = series.slice(-5);
  while (bars.length < 5) bars.unshift(0);
  return (
    <article className="dashboard-metric-card">
      <div className="dashboard-metric-heading"><span>{label}</span><Icon size={15} /></div>
      <div className="dashboard-metric-value-row">
        <strong>{value}</strong>
        <div className="metric-sparkline" aria-hidden="true">
          {bars.map((bar, index) => <span key={index} style={{ height: `${Math.max(14, bar / maxValue * 100)}%`, opacity: index < 2 ? 0.4 : 1 }} />)}
        </div>
      </div>
      <div className="dashboard-metric-note"><Info size={12} /><span>{note}</span></div>
    </article>
  );
}

function Overview({ data, navigate, searchQuery = "" }) {
  const summary = data.summary;
  const maxBookings = Math.max(...summary.weekly.map((point) => point.bookings));
  const activeStatuses = new Set(["confirmed", "checked_in"]);
  const branchBookings = data.branches.map((branch) => data.bookings.filter((booking) => booking.branchId === branch.id && activeStatuses.has(booking.status)).length);
  const branchUtilization = data.branches.map((branch) => {
    const capacity = data.facilities.filter((facility) => facility.branchId === branch.id).length * 12;
    const count = data.bookings.filter((booking) => booking.branchId === branch.id && booking.date === localDate()).length;
    return capacity ? Math.min(100, Math.round(count / capacity * 100)) : 0;
  });
  const sports = [
    { id: "football", label: "Football" },
    { id: "cricket", label: "Cricket" },
    { id: "tennis", label: "Tennis" },
    { id: "badminton", label: "Badminton" },
  ];
  const revenueBySport = sports.map((sport) => ({
    ...sport,
    amount: data.payments.reduce((total, payment) => {
      if (payment.booking?.sportId !== sport.id || ["pending", "failed"].includes(payment.status)) return total;
      return total + Math.max(0, payment.amount - (payment.refundAmount || 0));
    }, 0),
  }));
  const totalRevenue = revenueBySport.reduce((total, sport) => total + sport.amount, 0);
  const maxSportRevenue = Math.max(1, ...revenueBySport.map((sport) => sport.amount));
  const peakDay = summary.weekly.reduce((peak, point) => point.bookings > peak.bookings ? point : peak, summary.weekly[0]);
  const filteredTransactions = data.payments.filter((payment) => {
    if (!searchQuery.trim()) return true;
    const facility = data.facilities.find((item) => item.id === payment.booking?.facilityId);
    const query = searchQuery.trim().toLowerCase();
    return [payment.id, payment.booking?.reference, payment.customer?.name, facility?.name, payment.status]
      .some((value) => value?.toLowerCase().includes(query));
  }).slice(0, 8);
  const latestRevenue = data.payments.slice(0, 5).reverse().map((payment) => payment.amount);
  return (
    <div className="dashboard-home">
      <PageHeading eyebrow={`${new Intl.DateTimeFormat("en-IN", { weekday: "long" }).format(new Date()).toUpperCase()} · OPERATIONS AT A GLANCE`} title="Good morning, Aarav." description="Here's how your facilities are performing today." actions={<button className="button button-primary" onClick={() => navigate("/admin/bookings")}><CalendarDays size={16} /> View bookings</button>} />
      <div className="dashboard-metrics-grid">
        <DashboardMetric label="Bookings today" value={summary.todayBookings} note={`${summary.upcomingBookings} active & upcoming`} icon={CalendarDays} series={summary.weekly.map((point) => point.bookings)} />
        <DashboardMetric label="Collected today" value={formatCurrency(summary.paidToday)} note="Payments recorded today" icon={WalletCards} series={latestRevenue} />
        <DashboardMetric label="Facility utilization" value={`${summary.utilization}%`} note={`${summary.facilities} bookable facilities`} icon={ArrowUpRight} series={branchUtilization} />
        <DashboardMetric label="Live sessions" value={summary.activeSessions} note={`${summary.branches} branches operating`} icon={Clock3} series={branchBookings} />
      </div>
      <div className="dashboard-visualizations">
        <section className="panel dashboard-sales-panel">
          <div className="dashboard-panel-heading">
            <div><p className="dashboard-label">BOOKING PULSE</p><h2>Weekly activity</h2><p>Confirmed bookings across your network</p></div>
            <span className="dashboard-period">Last 7 days <SlidersHorizontal size={14} /></span>
          </div>
          <div className="sales-chart" role="img" aria-label="Weekly booking activity chart">
            {summary.weekly.map((point, index) => (
              <div className={`sales-chart-day${index === summary.weekly.length - 1 ? " is-current" : ""}`} key={`${point.day}-${index}`} title={`${point.bookings} bookings`}>
                <span className="sales-chart-tooltip">{point.bookings}</span>
                <div className="sales-chart-track"><span style={{ height: `${Math.max(8, point.bookings / maxBookings * 100)}%` }} /></div>
                <small>{point.day}</small>
              </div>
            ))}
          </div>
          <div className="sales-chart-legend"><span><i /> Daily bookings</span><span><i className="current-day-key" /> Current day</span></div>
        </section>
        <aside className="panel dashboard-revenue-panel">
          <div className="dashboard-panel-heading"><div><p className="dashboard-label">PAYMENT MIX</p><h2>Revenue breakdown</h2><p>Net volume by sport</p></div><WalletCards size={17} /></div>
          <strong className="revenue-total">{formatCurrency(totalRevenue)}</strong>
          <div className="revenue-list">
            {revenueBySport.map((sport, index) => (
              <div className="revenue-item" key={sport.id}>
                <div><span>{sport.label}</span><strong>{formatCurrency(sport.amount)}</strong></div>
                <div className="revenue-track"><span style={{ width: `${sport.amount / maxSportRevenue * 100}%`, opacity: [0.45, 0.62, 0.8, 1][index] }} /></div>
              </div>
            ))}
          </div>
          <div className="dashboard-insight-bar">
            <Sparkles size={16} />
            <span><strong>Trend insight</strong><small>{peakDay.day} is the busiest day in this 7-day sample, with {peakDay.bookings} bookings.</small></span>
            <Settings2 size={15} />
          </div>
        </aside>
      </div>
      <section className="panel dashboard-transactions">
        <div className="dashboard-table-heading">
          <div><p className="dashboard-label">PAYMENTS · ALL BRANCHES</p><h2>Recent transactions</h2><p>{filteredTransactions.length} matching records</p></div>
          <button className="dashboard-secondary-button" onClick={() => navigate("/admin/finance")}>View payments <ArrowUpRight size={14} /></button>
        </div>
        {filteredTransactions.length === 0
          ? <EmptyState icon={WalletCards} title="No transactions found" description="Try a different search term." />
          : <div className="table-scroll">
            <table className="dashboard-transactions-table">
              <thead><tr><th>TRANSACTION</th><th>CUSTOMER</th><th>FACILITY</th><th>STATUS</th><th>DATE</th><th>TOTAL</th><th /></tr></thead>
              <tbody>
                {filteredTransactions.map((payment) => {
                  const booking = payment.booking || data.bookings.find((item) => item.id === payment.bookingId);
                  const facility = data.facilities.find((item) => item.id === booking?.facilityId);
                  const transactionDate = booking?.date || payment.paidAt?.slice(0, 10);
                  return (
                    <tr key={payment.id}>
                      <td><strong>{booking?.reference || payment.id.slice(0, 10)}</strong><small>{payment.id.slice(0, 12)}</small></td>
                      <td><strong>{payment.customer?.name || "Guest"}</strong><small>{payment.customer?.email || "No email on file"}</small></td>
                      <td><strong>{facility?.name || "Facility"}</strong><small>{sports.find((sport) => sport.id === booking?.sportId)?.label || "Sports club"}</small></td>
                      <td><StatusBadge status={payment.status} /></td>
                      <td>{transactionDate ? formatDate(transactionDate, { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                      <td className="transaction-amount">{formatCurrency(payment.amount, payment.currency)}</td>
                      <td><button className="transaction-action" aria-label={`View ${booking?.reference || payment.id}`} onClick={() => navigate("/admin/finance")}><MoreHorizontal size={17} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
      </section>
      <p className="data-disclaimer"><i /> Sample activity is generated locally for product demonstration. No real payments are processed.</p>
    </div>
  );
}

function AdminModal({ modal, data, saving, onClose, act }) {
  const { type } = modal;
  const heading = ({
    facility: () => ["Add a facility", "Create a new bookable space at one of your branches."],
    price: () => ["Update base price", `${modal.facility.name} · Existing confirmed bookings keep their original price.`],
    hours: () => ["Operating hours & reset buffer", `${modal.facility.name} · These settings affect future availability calculations.`],
    branch: () => ["Add a branch", "Add a location to the company-wide network."],
    "edit-branch": () => ["Edit branch", `${modal.branch.name} · Changes apply to new discovery and booking requests.`],
    assignment: () => ["Assign a team member", "Staff can access only their assigned branches."],
    staff: () => ["Add a staff member", "Create a staff account, then assign it to one or more branches."],
    refund: () => ["Issue mock refund", "This changes the development payment record only. Booking status is independent."],
  }[type])?.();
  if (!heading) return null;

  function submit(event, operation, message, normalize = (input) => input) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    act(() => operation(normalize(Object.fromEntries(form.entries()))), message);
  }

  return (
    <Modal title={heading[0]} description={heading[1]} onClose={onClose}>
      {type === "facility" && <form className="modal-form" onSubmit={(event) => submit(event, facilityService.create, "Facility added to the shared availability search.", (input) => ({ ...input, capacity: Number(input.capacity), hourlyRate: Number(input.hourlyRate) }))}>
        <FormField label="Facility name"><input name="name" required maxLength={70} placeholder="e.g. Baseline · Court 03" /></FormField>
        <FormField label="Branch"><select name="branchId" required defaultValue=""><option value="" disabled>Choose a branch</option>{data.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></FormField>
        <FormField label="Sport"><select name="sportId" required defaultValue=""><option value="" disabled>Choose a sport</option>{SPORTS.map((sport) => <option value={sport.id} key={sport.id}>{sport.label}</option>)}</select></FormField>
        <FormField label="Surface"><input name="surface" placeholder="e.g. Outdoor hard court" /></FormField>
        <div className="settings-two-col"><FormField label="Capacity"><input name="capacity" type="number" min="1" max="40" defaultValue="4" required /></FormField><FormField label="Base price / hour (INR)"><input name="hourlyRate" type="number" min="1" step="50" required /></FormField></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Adding…" : "Add facility"}</button></div>
      </form>}
      {type === "price" && <form className="modal-form" onSubmit={(event) => submit(event, (input) => facilityService.update(modal.facility.id, input), "New price applies to future bookings only.", (input) => ({ hourlyRate: Number(input.hourlyRate) }))}>
        <FormField label="Base price / hour (INR)"><input name="hourlyRate" type="number" min="1" step="50" defaultValue={modal.facility.hourlyRate} required /></FormField>
        <div className="mock-payment-note"><Check size={15} /><span>Confirmed booking totals are snapshots. This change only affects new availability quotes.</span></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Update price"}</button></div>
      </form>}
      {type === "hours" && <form className="modal-form" onSubmit={(event) => {
        const form = event.currentTarget;
        const values = new FormData(form);
        const input = {
          operatingHours: { open: values.get("open"), close: values.get("close") },
          slotMinutes: Number(values.get("slotMinutes")),
          bufferMinutes: Number(values.get("bufferMinutes")),
        };
        submit(event, () => facilityService.update(modal.facility.id, input), "Operating hours and buffer updated.", () => input);
      }}>
        <div className="settings-two-col"><FormField label="Opens"><input name="open" type="time" required defaultValue={modal.facility.operatingHours.open} /></FormField><FormField label="Closes"><input name="close" type="time" required defaultValue={modal.facility.operatingHours.close} /></FormField></div>
        <div className="settings-two-col"><FormField label="Slot length (minutes)"><select name="slotMinutes" defaultValue={modal.facility.slotMinutes}>{[30, 45, 60, 90, 120].map((minutes) => <option value={minutes} key={minutes}>{minutes} minutes</option>)}</select></FormField><FormField label="Reset buffer (minutes)"><input name="bufferMinutes" type="number" min="0" max="120" defaultValue={modal.facility.bufferMinutes} required /></FormField></div>
        <div className="mock-payment-note"><Clock3 size={15} /><span>Slots are calculated from opening hours, slot length, bookings, holds and maintenance windows.</span></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save hours"}</button></div>
      </form>}
      {type === "branch" && <form className="modal-form" onSubmit={(event) => submit(event, branchService.create, "New branch added.", (input) => input)}>
        <FormField label="Branch name"><input name="name" required maxLength={80} placeholder="e.g. Whitefield Sports Park" /></FormField>
        <FormField label="City"><input name="city" required placeholder="Bengaluru" /></FormField>
        <FormField label="Address"><input name="address" placeholder="Street address" /></FormField>
        <FormField label="Phone"><input name="phone" placeholder="+91" /></FormField>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Adding…" : "Add branch"}</button></div>
      </form>}
      {type === "edit-branch" && <form className="modal-form" onSubmit={(event) => submit(event, (input) => branchService.update(modal.branch.id, input), "Branch details saved.", (input) => input)}>
        <FormField label="Branch name"><input name="name" required maxLength={100} defaultValue={modal.branch.name} /></FormField>
        <FormField label="City"><input name="city" required defaultValue={modal.branch.city} /></FormField>
        <FormField label="Address"><input name="address" defaultValue={modal.branch.address} /></FormField>
        <FormField label="Phone"><input name="phone" defaultValue={modal.branch.phone} /></FormField>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save branch"}</button></div>
      </form>}
      {type === "assignment" && <form className="modal-form" onSubmit={(event) => submit(event, staffService.assign, "Staff assignment saved.", (input) => input)}>
        <FormField label="Staff member"><select name="userId" required defaultValue=""><option value="" disabled>Choose a team member</option>{data.staff.map((member) => <option value={member.id} key={member.id}>{member.name} · {member.email}</option>)}</select></FormField>
        <FormField label="Branch"><select name="branchId" required defaultValue=""><option value="" disabled>Choose a branch</option>{data.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></FormField>
        <FormField label="Position"><input name="title" placeholder="Operations associate" /></FormField>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Assigning…" : "Save assignment"}</button></div>
      </form>}
      {type === "staff" && <form className="modal-form" onSubmit={(event) => submit(event, staffService.create, "Staff account created. Assign branch access next.", (input) => input)}>
        <FormField label="Full name"><input name="name" required maxLength={100} placeholder="e.g. Maya Desai" /></FormField>
        <FormField label="Work email"><input name="email" type="email" required placeholder="maya@playfield.example" /></FormField>
        <div className="mock-payment-note"><Users size={15} /><span>The account is created without a password. Production onboarding should send a secure invitation from the backend.</span></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Creating…" : "Create staff account"}</button></div>
      </form>}
      {type === "refund" && <form className="modal-form" onSubmit={(event) => submit(event, (input) => paymentService.refund(modal.payment.id, Number(input.amount), input.reason), "Mock refund recorded. No funds were moved.", (input) => input)}>
        <div className="refund-summary"><span><small>PAYMENT</small><strong>{modal.payment.booking?.reference} · {modal.payment.customer?.name}</strong></span><span><small>REMAINING MOCK BALANCE</small><strong>{formatCurrency(modal.payment.amount - (modal.payment.refundAmount || 0), modal.payment.currency)}</strong></span></div>
        <FormField label="Refund amount (INR)"><input name="amount" type="number" min="1" max={modal.payment.amount - (modal.payment.refundAmount || 0)} step="1" defaultValue={modal.payment.amount - (modal.payment.refundAmount || 0)} required /></FormField>
        <FormField label="Reason"><input name="reason" maxLength={120} defaultValue="Customer request" required /></FormField>
        <div className="mock-payment-note"><WalletCards size={15} /><span>This test refund updates payment status only. The booking will not be cancelled automatically.</span></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Recording…" : "Record mock refund"}</button></div>
      </form>}
    </Modal>
  );
}

export default function AdminPortal({ pathname, navigate, notify, dashboardSearch = "" }) {
  const { data, loading, error, refresh } = useAdminData();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [bookingDate, setBookingDate] = useState("all");
  const [bookingSort, setBookingSort] = useState("time");
  const [paymentQuery, setPaymentQuery] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [paymentPage, setPaymentPage] = useState(1);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [activityQuery, setActivityQuery] = useState("");
  const [activityPage, setActivityPage] = useState(1);
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const visibleBookings = useMemo(() => (data?.bookings || [])
    .filter((booking) => statusFilter === "all" || booking.status === statusFilter)
    .filter((booking) => branchFilter === "all" || booking.branchId === branchFilter)
    .filter((booking) => bookingDate === "all" || booking.date === bookingDate)
    .filter((booking) => !query || [booking.reference, booking.customer?.name, booking.facility?.name].some((value) => value?.toLowerCase().includes(query.toLowerCase()))), [data, statusFilter, branchFilter, bookingDate, query]);
  const sortedBookings = useMemo(() => [...visibleBookings].sort((a, b) => {
    if (bookingSort === "amount") return b.amount - a.amount;
    if (bookingSort === "customer") return (a.customer?.name || "").localeCompare(b.customer?.name || "");
    return a.scheduledStart.localeCompare(b.scheduledStart);
  }), [visibleBookings, bookingSort]);
  const visiblePayments = useMemo(() => (data?.payments || [])
    .filter((payment) => paymentStatus === "all" || payment.status === paymentStatus)
    .filter((payment) => !paymentQuery || [payment.id, payment.booking?.reference, payment.customer?.name].some((value) => value?.toLowerCase().includes(paymentQuery.toLowerCase()))), [data, paymentStatus, paymentQuery]);
  useEffect(() => setPaymentPage(1), [paymentStatus, paymentQuery, data?.payments.length]);
  const visibleCustomers = (data?.customers || []).filter((customer) =>
    !peopleQuery || [customer.name, customer.email, customer.phone].some((value) => value?.toLowerCase().includes(peopleQuery.toLowerCase())),
  );
  const visibleActivity = (data?.auditLogs || []).filter((entry) => !activityQuery || [entry.actor?.name, entry.action, entry.entityType, entry.entityId].some((value) => value?.toLowerCase().includes(activityQuery.toLowerCase())));
  useEffect(() => setActivityPage(1), [activityQuery]);

  async function act(operation, successMessage) {
    setSaving(true);
    try {
      await operation();
      notify(successMessage);
      setModal(null);
      refresh();
    } catch (actionError) {
      notify(actionError.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function cancelBooking(booking) {
    if (!window.confirm(`Cancel ${booking.reference}? Payment status will remain separate; issue a refund in Payments if required.`)) return;
    await act(() => bookingService.updateStatus(booking.id, "cancelled", "Cancelled by company administrator."), `${booking.reference} cancelled. Payment status was not changed.`);
  }

  function exportPayments() {
    if (!data) return;
    const rows = [
      ["Payment", "Booking", "Customer", "Amount", "Currency", "Status", "Environment"],
      ...data.payments.map((payment) => [payment.id, payment.booking?.reference, payment.customer?.name, payment.amount, payment.currency, payment.status, "DEVELOPMENT MOCK"]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "playfield-mock-payments.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    notify("Development payment report exported.");
  }

  if (loading) return <div className="portal-loading"><LoadingRows count={5} /></div>;
  if (error || !data) return <div className="error-panel"><h2>Could not load this view</h2><p>{error || "No business data is available."}</p><button className="button button-secondary" onClick={refresh}>Try again</button></div>;

  if (pathname === "/admin/dashboard") return <Overview data={data} navigate={navigate} searchQuery={dashboardSearch} />;

  if (pathname === "/admin/bookings") {
    return (
      <>
        <PageHeading eyebrow="RESERVATIONS · ALL BRANCHES" title="Bookings" description="A single view of every court reservation and its independent payment state." />
        <section className="panel table-panel">
          <div className="table-toolbar">
            <label className="search-control"><Search size={16} /><input placeholder="Search reference, customer or court" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <label className="select-control"><Filter size={15} /><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="confirmed">Confirmed</option><option value="checked_in">In session</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No-show</option></select></label>
            <label className="select-control"><MapPin size={15} /><select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}><option value="all">All branches</option>{data.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></label>
            <label className="select-control"><CalendarDays size={14} /><select aria-label="Booking date filter" value={bookingDate} onChange={(event) => setBookingDate(event.target.value)}><option value="all">All dates</option>{[...new Set(data.bookings.map((booking) => booking.date))].sort().map((date) => <option key={date} value={date}>{formatDate(date, { day: "numeric", month: "short", year: "numeric" })}</option>)}</select></label>
            <label className="select-control"><SlidersHorizontal size={14} /><select aria-label="Sort bookings" value={bookingSort} onChange={(event) => setBookingSort(event.target.value)}><option value="time">Sort: time</option><option value="customer">Sort: customer</option><option value="amount">Sort: amount</option></select></label>
          </div>
          <BookingTable bookings={sortedBookings} onCancel={cancelBooking} />
          <div className="table-footnote">Showing {sortedBookings.length} of {data.bookings.length} bookings · status and payment lifecycle are managed independently.</div>
        </section>
      </>
    );
  }

  if (pathname === "/admin/facilities") {
    return (
      <>
        <PageHeading eyebrow="INVENTORY · PRICING" title="Facilities" description="Manage your bookable spaces. Availability is calculated from hours, reservations and maintenance windows." actions={<button className="button button-primary" onClick={() => setModal({ type: "facility" })}><Plus size={16} /> Add facility</button>} />
        <section className="facility-grid">
          {data.facilities.map((facility) => (
            <article className={`facility-admin-card${facility.enabled ? "" : " facility-disabled"}`} key={facility.id}>
              <div className={`facility-banner sport-${facility.sportId}`}><span className="facility-sport-pill">{facility.sport?.name}</span><span className="facility-banner-glyph">{facility.sportId === "football" ? "⚽" : facility.sportId === "cricket" ? "🏏" : facility.sportId === "tennis" ? "🎾" : "🏸"}</span></div>
              <div className="facility-admin-info"><div className="facility-title-line"><h2>{facility.name}</h2><span className={`online-indicator${facility.enabled ? "" : " offline"}`} title={facility.enabled ? "Bookable" : "Disabled"} /></div><p>{facility.branch?.name}</p><div className="facility-specs"><span>{facility.surface}</span><span>Up to {facility.capacity}</span><span>{facility.operatingHours.open}–{facility.operatingHours.close}</span></div>
                <div className="facility-admin-bottom"><span><strong>{formatCurrency(facility.hourlyRate)}</strong><small>per hour · base</small></span><span className="maint-indicator"><Wrench size={13} /> {facility.maintenanceCount} maintenance</span></div>
                <div className="facility-actions"><button className="button button-secondary button-small" onClick={() => setModal({ type: "price", facility })}>Edit pricing</button><button className="button button-secondary button-small" onClick={() => setModal({ type: "hours", facility })}>Hours & buffer</button><button className="button button-quiet button-small" onClick={() => act(() => facilityService.update(facility.id, { enabled: !facility.enabled }), facility.enabled ? "Facility removed from new search results." : "Facility is bookable again.")}>{facility.enabled ? "Disable" : "Enable"}</button></div>
              </div>
            </article>
          ))}
        </section>
        {modal && <AdminModal modal={modal} data={data} saving={saving} onClose={() => setModal(null)} act={act} />}
      </>
    );
  }

  if (pathname === "/admin/branches") {
    return (
      <>
        <PageHeading eyebrow="LOCATIONS · COMPANY-WIDE" title="Branches" description="Local operations, one connected network." actions={<button className="button button-primary" onClick={() => setModal({ type: "branch" })}><Plus size={16} /> Add branch</button>} />
        <div className="branch-cards">
          {data.branches.map((branch, index) => {
            const facilities = data.facilities.filter((facility) => facility.branchId === branch.id);
            const bookings = data.bookings.filter((booking) => booking.branchId === branch.id && booking.date === localDate()).length;
            return <article className="panel branch-card" key={branch.id}><div className={`branch-card-mark branch-color-${index % 3}`}><MapPin size={19} /></div><div className="branch-card-top"><StatusBadge status={branch.active ? "active" : "inactive"} /></div><h2>{branch.name}</h2><p>{branch.address}</p><div className="branch-card-facts"><span><strong>{facilities.length}</strong><small>facilities</small></span><span><strong>{bookings}</strong><small>today's bookings</small></span><span><strong>{branch.city}</strong><small>city</small></span></div><div className="branch-contact"><span>{branch.phone}</span><span>{branch.timezone}</span></div><div className="branch-card-actions"><button className="button button-secondary button-small" onClick={() => setModal({ type: "edit-branch", branch })}><Pencil size={13} /> Edit</button><button className="button button-quiet button-small" onClick={() => act(() => branchService.update(branch.id, { active: !branch.active }), branch.active ? "Branch closed to new discovery and bookings." : "Branch reopened for new bookings.")}><Power size={13} /> {branch.active ? "Close branch" : "Reopen"}</button></div></article>;
          })}
        </div>
        {modal && <AdminModal modal={modal} data={data} saving={saving} onClose={() => setModal(null)} act={act} />}
      </>
    );
  }

  if (pathname === "/admin/people") {
    return (
      <>
        <PageHeading eyebrow="TEAM · CUSTOMER RELATIONSHIPS" title="People" description="Staff assignments define branch access. Customers are shared across the network." />
        <div className="people-layout">
          <section className="panel table-panel">
            <div className="panel-heading panel-heading-padded"><div><p className="eyebrow">OPERATIONS TEAM</p><h2>Staff assignments</h2></div><div className="panel-action-group"><button className="button button-secondary button-small" onClick={() => setModal({ type: "staff" })}><Plus size={15} /> Add staff</button><button className="button button-secondary button-small" onClick={() => setModal({ type: "assignment" })}><Users size={14} /> Assign</button></div></div>
            <div className="staff-list">{data.staff.map((member) => <div className="staff-row" key={member.id}><span className="staff-avatar">{member.avatar}</span><span className="staff-person"><strong>{member.name}</strong><small>{member.email}</small></span><div className="assignment-pills">{member.assignments.map((assignment) => <span className="assignment-pill" key={assignment.id}>{assignment.branch?.name}<button aria-label={`Remove ${member.name} from ${assignment.branch?.name}`} onClick={() => act(() => staffService.unassign(assignment.id), `${member.name} removed from ${assignment.branch?.name}.`)}>×</button></span>)}</div><StatusBadge status={member.active ? "active" : "inactive"} /><button className="text-button text-danger staff-active-action" onClick={() => act(() => staffService.update(member.id, { active: !member.active }), member.active ? `${member.name} deactivated.` : `${member.name} reactivated.`)}>{member.active ? "Deactivate" : "Reactivate"}</button></div>)}</div>
          </section>
          <section className="panel table-panel">
            <div className="panel-heading panel-heading-padded"><div><p className="eyebrow">CUSTOMER DIRECTORY</p><h2>{visibleCustomers.length} customers</h2></div><Users size={18} className="muted-icon" /></div>
            <div className="directory-search"><label className="search-control"><Search size={14} /><input placeholder="Search customers" value={peopleQuery} onChange={(event) => setPeopleQuery(event.target.value)} /></label></div>
            <div className="customer-directory">{visibleCustomers.map((customer, index) => <div className="customer-row" key={customer.id}><span className={`avatar-circle avatar-tone-${index % 4}`}>{customer.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><span><strong>{customer.name}</strong><small>{customer.email}</small></span><span className="customer-bookings">{customer.bookingCount} bookings</span></div>)}</div>
          </section>
        </div>
        {modal && <AdminModal modal={modal} data={data} saving={saving} onClose={() => setModal(null)} act={act} />}
      </>
    );
  }

  if (pathname === "/admin/finance") {
    const gross = data.payments.reduce((sum, payment) => sum + payment.amount, 0);
    const refunds = data.payments.reduce((sum, payment) => sum + (payment.refundAmount || 0), 0);
    return (
      <>
        <PageHeading eyebrow="MOCK GATEWAY · DEVELOPMENT ONLY" title="Payments" description="These are simulated records for workflow testing. No funds are collected or moved." actions={<button className="button button-secondary" onClick={exportPayments}><Download size={15} /> Export CSV</button>} />
        <div className="metric-grid metric-grid-three">
          <MetricCard label="Recorded payments" value={data.payments.length} note="Development-only records" icon={WalletCards} tone="blue" />
          <MetricCard label="Gross payment value" value={formatCurrency(gross)} note="Before mock refunds" icon={ArrowUpRight} tone="green" />
          <MetricCard label="Refunds issued" value={formatCurrency(refunds)} note="Simulated only" icon={ArrowDownRight} tone="amber" />
        </div>
        <section className="panel table-panel">
          <div className="panel-heading panel-heading-padded"><div><p className="eyebrow">PAYMENT LEDGER</p><h2>Transactions & refunds</h2></div><span className="test-data-label"><i /> ALL TEST DATA</span></div>
          <div className="table-toolbar"><label className="search-control"><Search size={16} /><input placeholder="Search payment, booking or customer" value={paymentQuery} onChange={(event) => setPaymentQuery(event.target.value)} /></label><label className="select-control"><Filter size={15} /><select aria-label="Payment status filter" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}><option value="all">All payment states</option><option value="paid">Paid</option><option value="partially_refunded">Partially refunded</option><option value="refunded">Refunded</option><option value="failed">Failed</option></select></label></div>
          <div className="table-scroll"><table className="data-table"><thead><tr><th>PAYMENT</th><th>BOOKING / CUSTOMER</th><th>CREATED</th><th>AMOUNT</th><th>STATUS</th><th>PROVIDER</th><th /></tr></thead><tbody>
            {visiblePayments.slice((paymentPage - 1) * 5, paymentPage * 5).map((payment) => <tr key={payment.id}><td><strong className="reference">{payment.id.slice(0, 12)}</strong><small>Development record</small></td><td><strong>{payment.booking?.reference}</strong><small>{payment.customer?.name}</small></td><td>{payment.paidAt ? new Date(payment.paidAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}</td><td className="currency-cell">{formatCurrency(payment.amount, payment.currency)}</td><td><StatusBadge status={payment.status} /></td><td><span className="mock-provider">mock · test</span></td><td>{["paid", "partially_refunded"].includes(payment.status) && <button className="text-button" onClick={() => setModal({ type: "refund", payment })}>Refund</button>}</td></tr>)}
          </tbody></table></div>
          <Pagination total={visiblePayments.length} page={paymentPage} pageSize={5} onChange={setPaymentPage} />
          {visiblePayments.length === 0 && <EmptyState title="No payment records match" description="Change the status filter or search terms." />}
        </section>
        <p className="data-disclaimer"><i /> Refunds update the mock payment record only; booking state remains independent. Never use these records for reconciliation.</p>
        {modal && <AdminModal modal={modal} data={data} saving={saving} onClose={() => setModal(null)} act={act} />}
      </>
    );
  }

  if (pathname === "/admin/analytics") {
    const summary = data.summary;
    function exportAnalytics() {
      const rows = [
        ["Metric", "Value", "Environment"],
        ["Bookings today", summary.todayBookings, "DEVELOPMENT MOCK"],
        ["Bookings in pipeline", summary.upcomingBookings, "DEVELOPMENT MOCK"],
        ["Net collected", summary.collected, "DEVELOPMENT MOCK"],
        ["Active sessions", summary.activeSessions, "DEVELOPMENT MOCK"],
        ...summary.weekly.map((point) => [`Bookings ${point.day}`, point.bookings, "DEVELOPMENT MOCK"]),
      ];
      const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "playfield-mock-analytics.csv";
      anchor.click();
      URL.revokeObjectURL(url);
      notify("Development analytics report exported.");
    }
    return (
      <>
        <PageHeading eyebrow="PERFORMANCE · NETWORK-WIDE" title="Analytics" description="A clear read on demand, facility utilization and revenue signals." actions={<button className="button button-secondary" onClick={exportAnalytics}><Download size={15} /> Export report</button>} />
        <div className="metric-grid metric-grid-three"><MetricCard label="Net collected" value={formatCurrency(summary.collected)} note="After simulated refunds" icon={WalletCards} tone="green" /><MetricCard label="Bookings in pipeline" value={summary.upcomingBookings} note="Confirmed and active" icon={CalendarDays} tone="blue" /><MetricCard label="Sessions completed" value={summary.completedSessions} note="Across all branches" icon={Check} tone="violet" /></div>
        <section className="panel trend-panel analytics-chart"><div className="panel-heading"><div><p className="eyebrow">DEMAND SIGNAL</p><h2>Bookings by day</h2></div><span className="report-period">Recent 7-day sample</span></div><div className="chart-area chart-large">{summary.weekly.map((point, index) => <div className="chart-column" key={`${point.day}-${index}`}><span className="chart-value">{point.bookings}</span><div className="chart-track"><span style={{ height: `${point.bookings / Math.max(...summary.weekly.map((item) => item.bookings)) * 100}%` }} /></div><small>{point.day}</small></div>)}</div><div className="chart-legend"><i /> Confirmed bookings <span>Illustrative development data</span></div></section>
        <div className="insight-strip"><span className="insight-icon"><ArrowUpRight size={17} /></span><span><strong>Peak window: 6–9 PM</strong><small>Use branch-level schedule views to balance evening demand. Utilization is a directional estimate based on today's active bookings.</small></span></div>
      </>
    );
  }

  if (pathname === "/admin/activity") {
    return (
      <>
        <PageHeading eyebrow="AUDIT TRAIL · COMPANY-WIDE" title="Activity log" description="A traceable history of admin and branch operations across the network." />
        <section className="panel table-panel">
          <div className="table-toolbar"><label className="search-control"><Search size={16} /><input placeholder="Search action, person or record" value={activityQuery} onChange={(event) => setActivityQuery(event.target.value)} /></label><span className="customer-count"><ClipboardList size={15} /> {visibleActivity.length} events</span></div>
          {visibleActivity.length === 0 ? <EmptyState icon={ClipboardList} title="No activity matches" description="Try another search." /> : <><div className="table-scroll"><table className="data-table"><thead><tr><th>ACTIVITY</th><th>ACTOR</th><th>RECORD</th><th>DETAIL</th><th>TIME</th></tr></thead><tbody>{visibleActivity.slice((activityPage - 1) * 10, activityPage * 10).map((entry) => <tr key={entry.id}><td><strong>{entry.action.replaceAll("_", " ")}</strong><small>{entry.category}</small></td><td>{entry.actor?.name || "System"}</td><td><strong>{entry.entityType}</strong><small>{entry.entityId}</small></td><td className="activity-metadata">{Object.entries(entry.metadata || {}).map(([key, value]) => `${key}: ${String(value)}`).join(" · ") || "—"}</td><td>{new Date(entry.occurredAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td></tr>)}</tbody></table></div><Pagination total={visibleActivity.length} page={activityPage} pageSize={10} onChange={setActivityPage} /></>}
        </section>
      </>
    );
  }

  if (pathname === "/admin/settings") {
    const settings = data.settings;
    if (!settings) {
      return (
        <div className="error-panel" role="alert">
          <div><h2>Business settings are unavailable</h2><p>Refresh the view or check the backend response for this configuration.</p></div>
          <button className="button button-secondary" onClick={refresh}>Try again</button>
        </div>
      );
    }
    return (
      <>
        <PageHeading eyebrow="COMPANY · CONFIGURATION" title="Business settings" description="Company details and booking policy defaults for the prototype environment." />
        <div className="settings-layout">
          <form className="panel settings-form" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const input = Object.fromEntries(form.entries());
            input.cancellationWindowHours = Number(input.cancellationWindowHours);
            input.defaultBufferMinutes = Number(input.defaultBufferMinutes);
            act(() => settingsService.update(input), "Business settings saved.");
          }}>
            <div className="panel-heading"><div><p className="eyebrow">BUSINESS PROFILE</p><h2>Company defaults</h2></div></div>
            <FormField label="Business name"><input name="businessName" defaultValue={settings.businessName} required /></FormField>
            <FormField label="Support email"><input name="supportEmail" type="email" defaultValue={settings.supportEmail} required /></FormField>
            <div className="settings-two-col"><FormField label="Settlement currency"><input value="INR · Indian Rupee" readOnly /></FormField><FormField label="Business timezone"><input value={settings.timezone} readOnly /></FormField></div>
            <div className="section-rule" />
            <div className="panel-heading"><div><p className="eyebrow">BOOKING POLICY</p><h2>Customer experience</h2></div></div>
            <div className="settings-two-col"><FormField label="Cancellation window (hours)"><input name="cancellationWindowHours" type="number" min="0" max="168" defaultValue={settings.cancellationWindowHours} required /></FormField><FormField label="Default reset buffer (minutes)"><input name="defaultBufferMinutes" type="number" min="0" max="120" defaultValue={settings.defaultBufferMinutes} required /></FormField></div>
            <div className="form-footer"><span>Facility-specific rules can override the default buffer.</span><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save settings"}</button></div>
          </form>
          <aside className="panel settings-note"><span className="settings-note-icon"><ShieldCheck size={18} /></span><h2>Prototype safety</h2><p>Customer-facing sign-in and payments are demonstration flows. Live access control, payment credentials, and booking rules must be enforced by your production backend.</p><div className="setting-item"><span>API adapter</span><strong>Mock service</strong></div><div className="setting-item"><span>Data persistence</span><strong>This browser only</strong></div><div className="setting-item"><span>Payment provider</span><strong>Simulated · no charge</strong></div></aside>
        </div>
      </>
    );
  }

  return <EmptyState icon={Filter} title="Page not found" description="Choose a section from the navigation." action={<button className="button button-secondary" onClick={() => navigate("/admin/dashboard")}>Go to overview</button>} />;
}
