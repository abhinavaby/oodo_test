import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CircleCheck,
  Clock3,
  MapPin,
  Plus,
  Search,
  UserRoundCheck,
  Users,
  Wrench,
} from "lucide-react";
import {
  availabilityService,
  bookingService,
  branchService,
  customerService,
  facilityService,
  maintenanceService,
  sessionService,
} from "../services/platformApi.js";
import { formatCurrency, formatDate, formatTime, localDate } from "../domain/business.js";
import { EmptyState, FormField, LoadingRows, Modal, PageHeading, Pagination, StatusBadge } from "../components/ui.jsx";
import { usePortalData } from "../components/usePortalData.js";

function useStaffData() {
  const loader = useCallback(async () => {
    const [bookings, branches, facilities, customers, sessions, maintenance] = await Promise.all([
      bookingService.list(),
      branchService.list(),
      facilityService.list(),
      customerService.list(),
      sessionService.list(),
      maintenanceService.list(),
    ]);
    return {
      bookings: bookings.data,
      branches: branches.data,
      facilities: facilities.data,
      customers: customers.data,
      sessions: sessions.data,
      maintenance: maintenance.data,
    };
  }, []);
  return usePortalData(loader);
}

function StaffBookingList({ bookings, onCheckIn, onNoShow }) {
  if (!bookings.length) return <EmptyState icon={CalendarDays} title="Nothing on the schedule" description="There are no bookings for this date and branch yet." />;
  return (
    <div className="staff-booking-list">
      {bookings.map((booking) => (
        <article className={`staff-booking-row${booking.status === "checked_in" ? " booking-live" : ""}`} key={booking.id}>
          <div className="booking-time"><strong>{formatTime(booking.scheduledStart)}</strong><small>{formatTime(booking.scheduledEnd)}</small></div>
          <span className={`booking-sport-mark sport-${booking.sportId}`}>{booking.sportId === "football" ? "⚽" : booking.sportId === "cricket" ? "🏏" : booking.sportId === "tennis" ? "🎾" : "🏸"}</span>
          <div className="staff-booking-details"><div className="staff-booking-title"><strong>{booking.customer?.name || "Guest"}</strong><StatusBadge status={booking.status} /></div><p>{booking.facility?.name} <span>·</span> {booking.reference}</p><small>{booking.customer?.phone || booking.customer?.email || "Contact details unavailable"} <span>·</span> {booking.source === "walk_in" ? "Walk-in" : "Online booking"}</small></div>
          <div className="staff-booking-side"><strong>{formatCurrency(booking.amount, booking.currency)}</strong>{booking.status === "confirmed" && <div className="row-actions"><button className="button button-primary button-small" onClick={() => onCheckIn(booking)}><UserRoundCheck size={14} /> Check in</button><button className="text-button text-danger" onClick={() => onNoShow(booking)}>No-show</button></div>}</div>
        </article>
      ))}
    </div>
  );
}

function StaffCourtStatus({ data }) {
  const [date, setDate] = useState(localDate());
  const [branchFilter, setBranchFilter] = useState("all");
  const loader = useCallback(async () => {
    const response = await availabilityService.search({
      date,
      ...(branchFilter === "all" ? {} : { branchId: branchFilter }),
    });
    return response.data;
  }, [date, branchFilter]);
  const { data: availability, loading, error, refresh } = usePortalData(loader);
  const now = new Date();
  const today = date === localDate();
  const facilities = data.facilities
    .filter((facility) => branchFilter === "all" || facility.branchId === branchFilter)
    .sort((a, b) => (a.branch?.name || "").localeCompare(b.branch?.name || "") || a.name.localeCompare(b.name));
  const activeStatuses = ["pending", "confirmed", "checked_in"];
  const activeSessions = data.sessions.filter((session) => session.status === "active");
  const onCourt = activeSessions.filter((session) => facilities.some((facility) => facility.id === session.facilityId)).length;
  const bookedToday = data.bookings.filter((booking) => booking.date === date && activeStatuses.includes(booking.status)
    && facilities.some((facility) => facility.id === booking.facilityId)).length;
  const availableSlots = (availability || []).reduce((total, item) => total + item.slots.length, 0);

  function getFacilityStatus(facility, listing) {
    if (!facility.enabled || facility.branch?.active === false) return { status: "offline", label: "Unavailable" };
    const session = activeSessions.find((item) => item.facilityId === facility.id);
    if (session) return { status: "in_session", label: "In session", session };
    const nowBooking = data.bookings.find((booking) => booking.facilityId === facility.id
      && booking.date === date
      && ["confirmed", "checked_in"].includes(booking.status)
      && new Date(booking.scheduledStart) <= now
      && new Date(booking.scheduledEnd) > now);
    if (nowBooking) return { status: "reserved", label: "Reserved now", booking: nowBooking };
    const maintenance = data.maintenance.find((block) => block.facilityId === facility.id
      && block.status === "scheduled"
      && new Date(block.startAt) <= now
      && new Date(block.endAt) > now);
    if (maintenance) return { status: "maintenance", label: "Maintenance", maintenance };
    if (today) {
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (currentTime < facility.operatingHours.open || currentTime >= facility.operatingHours.close) {
        return { status: "closed", label: "Closed now" };
      }
      return { status: "available", label: "Available now" };
    }
    return listing?.slots.length
      ? { status: "available", label: "Slots available" }
      : { status: "fully_booked", label: "No slots available" };
  }

  return (
    <>
      <PageHeading eyebrow="BRANCH FLOOR · FACILITY STATUS" title="Court status" description="See what is in play, what is coming up, and how much bookable time remains." actions={<label className="select-control"><CalendarDays size={14} /><input aria-label="Facility status date" type="date" min={localDate()} value={date} onChange={(event) => setDate(event.target.value)} /></label>} />
      <div className="staff-summary-strip"><span><ActivityIcon /><strong>{onCourt}</strong> sessions in play</span><span><CalendarDays size={16} /><strong>{bookedToday}</strong> active bookings</span><span><CircleCheck size={16} /><strong>{availableSlots}</strong> open slots</span><label className="court-branch-filter"><MapPin size={14} /><select aria-label="Filter court status by branch" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}><option value="all">All assigned branches</option>{data.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></label></div>
      {error && <div className="error-panel"><h2>Could not load availability</h2><p>{error}</p><button className="button button-secondary" onClick={refresh}>Try again</button></div>}
      <section className="court-status-list" aria-label="Facility status">
        {loading && <div className="panel"><LoadingRows count={3} /></div>}
        {!loading && facilities.length === 0 && <div className="panel"><EmptyState icon={MapPin} title="No assigned facilities" description="Facilities at your assigned branches will appear here." /></div>}
        {!loading && !error && facilities.map((facility) => {
          const listing = availability?.find((item) => item.facility.id === facility.id);
          const status = getFacilityStatus(facility, listing);
          const facilityBookings = data.bookings.filter((booking) => booking.facilityId === facility.id && booking.date === date && activeStatuses.includes(booking.status))
            .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart));
          const nextBooking = facilityBookings.find((booking) => new Date(booking.scheduledEnd) > now);
          const detailBooking = status.booking || nextBooking;
          const sessionBooking = status.session && data.bookings.find((booking) => booking.id === status.session.bookingId);
          return (
            <article className="panel court-status-card" key={facility.id}>
              <div className="court-status-main">
                <span className={`court-sport-icon sport-${facility.sportId}`}>{facility.sportId === "football" ? "⚽" : facility.sportId === "cricket" ? "🏏" : facility.sportId === "tennis" ? "🎾" : "🏸"}</span>
                <div className="court-title"><p className="eyebrow">{facility.branch?.name || "Assigned branch"} · {facility.sport?.name || facility.sportId}</p><h2>{facility.name}</h2><p>{facility.operatingHours.open}–{facility.operatingHours.close} · {facility.slotMinutes}-minute slots · {facility.bufferMinutes}-minute reset</p></div>
                <StatusBadge status={status.status} />
              </div>
              <div className="court-status-details">
                {status.session ? <><span><small>PLAYING</small><strong>{sessionBooking?.customer?.name || sessionBooking?.reference || "Active session"}</strong></span><span><small>ACTUAL START</small><strong>{formatTime(status.session.actualStart)}</strong></span><span><small>SCHEDULED END</small><strong>{formatTime(status.session.scheduledEnd)}</strong></span><span><small>BOOKING CHARGE</small><strong>{formatCurrency(sessionBooking?.amount || 0, sessionBooking?.currency)}</strong></span></>
                  : detailBooking ? <><span><small>{status.booking ? "ON COURT" : "NEXT BOOKING"}</small><strong>{detailBooking.customer?.name || "Guest"} · {detailBooking.facility?.name || facility.name}</strong></span><span><small>SCHEDULED TIME</small><strong>{formatTime(detailBooking.scheduledStart)}–{formatTime(detailBooking.scheduledEnd)}</strong></span><span><small>BOOKING STATUS</small><strong>{detailBooking.status.replaceAll("_", " ")}</strong></span><span><small>CHARGE</small><strong>{formatCurrency(detailBooking.amount, detailBooking.currency)}</strong></span></>
                    : status.maintenance ? <><span><small>MAINTENANCE</small><strong>{status.maintenance.reason}</strong></span><span><small>ENDS</small><strong>{formatTime(status.maintenance.endAt)}</strong></span></>
                      : <><span><small>OPENING HOURS</small><strong>{facility.operatingHours.open}–{facility.operatingHours.close}</strong></span><span><small>OPEN SLOTS</small><strong>{listing?.slots.length || 0} available</strong></span><span><small>BASE RATE</small><strong>{formatCurrency(facility.hourlyRate, facility.currency)} / slot</strong></span></>}
              </div>
              {facilityBookings.length > 1 && <p className="court-booking-count">+ {facilityBookings.length - 1} more booking{facilityBookings.length > 2 ? "s" : ""} on this date</p>}
            </article>
          );
        })}
      </section>
      <p className="data-disclaimer"><i /> Availability and payment values are development mock data. Booking schedule and actual session times are tracked separately.</p>
    </>
  );
}

export default function StaffPortal({ user, pathname, navigate, notify }) {
  const { data, loading, error, refresh } = useStaffData();
  const [query, setQuery] = useState("");
  const [customerPage, setCustomerPage] = useState(1);
  const [branchFilter, setBranchFilter] = useState("all");
  const [scheduleDate, setScheduleDate] = useState(localDate());
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [walkIn, setWalkIn] = useState({ facilityId: "", date: localDate(), start: "", customerName: "", customerPhone: "", customerEmail: "" });
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  useEffect(() => {
    if (!walkIn.facilityId || !walkIn.date) {
      setSlots([]);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    availabilityService.search({ facilityId: walkIn.facilityId, date: walkIn.date })
      .then((response) => {
        if (active) setSlots(response.data[0]?.slots || []);
      })
      .catch((availabilityError) => {
        if (active) notify(availabilityError.message, "error");
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });
    return () => { active = false; };
  }, [walkIn.facilityId, walkIn.date, notify]);

  const todayBookings = useMemo(() => (data?.bookings || [])
    .filter((booking) => booking.date === scheduleDate)
    .filter((booking) => branchFilter === "all" || booking.branchId === branchFilter)
    .filter((booking) => !query || [booking.customer?.name, booking.facility?.name, booking.reference].some((value) => value?.toLowerCase().includes(query.toLowerCase())))
    .filter((booking) => booking.status !== "cancelled" && booking.status !== "completed"), [data, branchFilter, query, scheduleDate]);
  const activeSessions = (data?.sessions || []).filter((session) => session.status === "active");
  useEffect(() => setCustomerPage(1), [query]);

  async function act(operation, message) {
    setSaving(true);
    try {
      await operation();
      notify(message);
      setModal(null);
      refresh();
    } catch (actionError) {
      notify(actionError.message, "error");
    } finally {
      setSaving(false);
    }
  }

  function checkIn(booking) {
    act(() => bookingService.checkIn(booking.id), `${booking.customer?.name || "Customer"} checked in. Session started.`);
  }

  function markNoShow(booking) {
    if (!window.confirm(`Mark ${booking.reference} as a no-show?`)) return;
    act(() => bookingService.updateStatus(booking.id, "no_show", "Customer did not arrive for the scheduled session."), "Booking marked as no-show.");
  }

  if (loading) return <div className="portal-loading"><LoadingRows count={5} /></div>;
  if (error || !data) return <div className="error-panel"><h2>Could not load branch operations</h2><p>{error || "No schedule data is available."}</p><button className="button button-secondary" onClick={refresh}>Try again</button></div>;

  if (pathname === "/staff/courts") return <StaffCourtStatus data={data} />;

  if (pathname === "/staff/today") {
    const checkIns = todayBookings.filter((booking) => booking.status === "checked_in").length;
    return (
      <>
        <PageHeading eyebrow={`${new Intl.DateTimeFormat("en-IN", { weekday: "long" }).format(new Date()).toUpperCase()} · BRANCH OPERATIONS`} title="Today's schedule" description="Check the floor, welcome your players and keep every session moving." actions={<button className="button button-primary" onClick={() => { setWalkIn({ facilityId: data.facilities[0]?.id || "", date: localDate(), start: "", customerName: "", customerPhone: "", customerEmail: "" }); setModal({ type: "walkin" }); }}><Plus size={16} /> Walk-in booking</button>} />
        <div className="staff-summary-strip"><span><CalendarDays size={16} /><strong>{todayBookings.length}</strong> bookings on schedule</span><span><ActivityIcon /><strong>{checkIns}</strong> checked in</span><span><Clock3 size={16} /><strong>{activeSessions.length}</strong> active sessions</span><span className="staff-date">{new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${scheduleDate}T12:00:00`))}</span></div>
        <section className="panel schedule-panel">
          <div className="schedule-toolbar"><div><p className="eyebrow">YOUR BRANCHES</p><h2>Floor schedule <span className="live-tag"><i /> LIVE</span></h2></div><div className="table-toolbar-inline"><label className="search-control"><Search size={15} /><input placeholder="Find a player or court" value={query} onChange={(event) => setQuery(event.target.value)} /></label><label className="select-control"><CalendarDays size={14} /><input aria-label="Schedule date" type="date" min={localDate()} value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} /></label><label className="select-control"><MapPin size={14} /><select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}><option value="all">All assigned branches</option>{data.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></label></div></div>
          <StaffBookingList bookings={todayBookings} onCheckIn={checkIn} onNoShow={markNoShow} />
          <div className="schedule-foot"><span><i className="legend-dot confirmed-dot" /> Confirmed</span><span><i className="legend-dot active-dot" /> Playing now</span><span className="schedule-local-date">Showing local branch time · {new Date().toLocaleDateString("en-IN")}</span></div>
        </section>
        <div className="staff-tip"><span className="staff-tip-mark"><CircleCheck size={18} /></span><span><strong>Good service starts at check-in.</strong><small>Check in a confirmed booking to start its session timer. Finish the session when players leave to free up the court.</small></span><button className="text-button" onClick={() => navigate("/staff/sessions")}>See active sessions <ArrowUpRight size={14} /></button></div>
        {modal?.type === "walkin" && (
          <Modal title="Create walk-in booking" description="Availability is checked against active bookings, buffers and maintenance. Payment is recorded as a development mock." onClose={() => setModal(null)}>
            <form className="modal-form" onSubmit={(event) => {
              event.preventDefault();
              act(() => bookingService.createWalkIn(walkIn), "Walk-in booking added to the shared schedule.");
            }}>
              <FormField label="Customer name"><input required value={walkIn.customerName} onChange={(event) => setWalkIn((value) => ({ ...value, customerName: event.target.value }))} placeholder="Name at the front desk" /></FormField>
              <div className="settings-two-col"><FormField label="Phone"><input value={walkIn.customerPhone} onChange={(event) => setWalkIn((value) => ({ ...value, customerPhone: event.target.value }))} placeholder="+91" /></FormField><FormField label="Email"><input type="email" value={walkIn.customerEmail} onChange={(event) => setWalkIn((value) => ({ ...value, customerEmail: event.target.value }))} placeholder="Optional" /></FormField></div>
              <FormField label="Facility"><select required value={walkIn.facilityId} onChange={(event) => setWalkIn((value) => ({ ...value, facilityId: event.target.value, start: "" }))}><option value="">Select a facility</option>{data.facilities.map((facility) => <option value={facility.id} key={facility.id}>{facility.name} · {facility.branch?.name}</option>)}</select></FormField>
              <div className="settings-two-col"><FormField label="Date"><input type="date" min={localDate()} required value={walkIn.date} onChange={(event) => setWalkIn((value) => ({ ...value, date: event.target.value, start: "" }))} /></FormField><FormField label="Available time">{slotsLoading ? <span className="field-loading">Checking availability…</span> : <select required value={walkIn.start} onChange={(event) => setWalkIn((value) => ({ ...value, start: event.target.value }))}><option value="">Choose a slot</option>{slots.map((slot) => <option value={slot.start} key={slot.start}>{slot.start} · {formatCurrency(slot.amount)}</option>)}</select>}</FormField></div>
              <div className="mock-payment-note">MOCK PAYMENT · This creates a test record only. Do not collect or record real card details.</div>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal(null)}>Cancel</button><button className="button button-primary" disabled={saving || !walkIn.start}>{saving ? "Saving…" : "Add booking"}</button></div>
            </form>
          </Modal>
        )}
      </>
    );
  }

  if (pathname === "/staff/sessions") {
    return (
      <>
        <PageHeading eyebrow="ON-COURT · ACTIVE GAMES" title="Live sessions" description="Session timers track actual play separately from the booked slot." />
        <div className="session-board">
          {activeSessions.length === 0 && <div className="panel"><EmptyState icon={Clock3} title="No sessions on court" description="Check in a confirmed booking from today's schedule to start a session." action={<button className="button button-secondary" onClick={() => navigate("/staff/today")}>Open schedule</button>} /></div>}
          {activeSessions.map((session) => (
            <article className="panel live-session-card" key={session.id}>
              <div className="session-live-header"><span className="live-tag"><i /> LIVE SESSION</span><span>{session.booking?.reference}</span></div>
              <span className={`booking-sport-mark sport-${session.booking?.sportId}`}>{session.booking?.sportId === "football" ? "⚽" : session.booking?.sportId === "cricket" ? "🏏" : session.booking?.sportId === "tennis" ? "🎾" : "🏸"}</span>
              <h2>{session.facility?.name}</h2><p>{session.booking?.customer?.name} · {session.facility?.branch?.name || data.branches.find((branch) => branch.id === session.booking?.branchId)?.name}</p>
              <div className="session-time-pair"><span><small>SCHEDULED SLOT</small><strong>{formatTime(session.scheduledStart)} – {formatTime(session.scheduledEnd)}</strong></span><span><small>ACTUAL START</small><strong>{new Date(session.actualStart).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</strong></span></div>
              <div className="session-card-footer"><span><Clock3 size={14} /> On court since check-in</span><button className="button button-primary" onClick={() => act(() => sessionService.complete(session.id), "Session completed. The facility is available for future slots.")} disabled={saving}><Check size={15} /> Finish session</button></div>
            </article>
          ))}
          <aside className="session-policy-card"><span className="settings-note-icon"><Clock3 size={18} /></span><h2>Schedule vs. actual</h2><p>Booked start and end times stay fixed on the reservation. Check-in and session completion record actual play time independently.</p></aside>
        </div>
      </>
    );
  }

  if (pathname === "/staff/maintenance") {
    return (
      <>
        <PageHeading eyebrow="COURT CARE · AVAILABILITY" title="Maintenance" description="Scheduled work blocks a facility from new bookings. Existing reservations are checked for conflicts." actions={<button className="button button-primary" onClick={() => setModal({ type: "maintenance" })}><Plus size={16} /> Schedule maintenance</button>} />
        <section className="panel table-panel">
          <div className="panel-heading panel-heading-padded"><div><p className="eyebrow">ASSIGNED BRANCHES</p><h2>Maintenance windows</h2></div><Wrench size={17} className="muted-icon" /></div>
          {!data.maintenance.length ? <EmptyState icon={Wrench} title="No maintenance planned" description="Schedule a window to keep the surface in great shape." /> : <div className="maintenance-list">{data.maintenance.map((block) => <div className="maintenance-row" key={block.id}><span className="maintenance-symbol"><Wrench size={17} /></span><span className="maintenance-details"><strong>{block.facility?.name}</strong><small>{block.facility?.branch?.name || data.branches.find((branch) => branch.id === block.branchId)?.name} · {block.reason}</small><small>{new Date(block.startAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} – {new Date(block.endAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</small></span><StatusBadge status={block.status} />{block.status === "scheduled" && <button className="text-button text-danger" onClick={() => act(() => maintenanceService.cancel(block.id), "Maintenance block cancelled; future availability recalculated.")}>Cancel block</button>}</div>)}</div>}
          <p className="table-footnote">Availability is calculated from business hours, active bookings, temporary holds, maintenance and each facility's reset buffer.</p>
        </section>
        {modal?.type === "maintenance" && (
          <Modal title="Schedule maintenance" description="The window will block new bookings. Active and confirmed booking conflicts cannot be saved." onClose={() => setModal(null)}>
            <form className="modal-form" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              act(() => maintenanceService.create(Object.fromEntries(form.entries())), "Maintenance window scheduled and removed from availability.");
            }}>
              <FormField label="Facility"><select name="facilityId" required defaultValue=""><option value="" disabled>Select facility</option>{data.facilities.map((facility) => <option key={facility.id} value={facility.id}>{facility.name} · {facility.branch?.name}</option>)}</select></FormField>
              <FormField label="Reason"><input name="reason" required maxLength={120} placeholder="e.g. Surface inspection" /></FormField>
              <div className="settings-two-col"><FormField label="Starts"><input name="startAt" type="datetime-local" required min={new Date().toISOString().slice(0, 16)} /></FormField><FormField label="Ends"><input name="endAt" type="datetime-local" required /></FormField></div>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setModal(null)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Scheduling…" : "Schedule window"}</button></div>
            </form>
          </Modal>
        )}
      </>
    );
  }

  if (pathname === "/staff/customers") {
    const filtered = data.customers.filter((customer) => !query || [customer.name, customer.email, customer.phone].some((value) => value?.toLowerCase().includes(query.toLowerCase())));
    return (
      <>
        <PageHeading eyebrow="PLAYER CARE · YOUR BRANCHES" title="Customers" description="A shared customer directory, scoped to your assigned branches." />
        <section className="panel table-panel">
          <div className="table-toolbar"><label className="search-control"><Search size={16} /><input placeholder="Search name, email or phone" value={query} onChange={(event) => setQuery(event.target.value)} /></label><span className="customer-count"><Users size={15} /> {filtered.length} customers</span></div>
          {filtered.length === 0 ? <EmptyState title="No customers found" description="Try a different search." /> : <><div className="table-scroll"><table className="data-table"><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>FIRST SEEN</th><th>BOOKINGS</th><th>STATUS</th></tr></thead><tbody>{filtered.slice((customerPage - 1) * 5, customerPage * 5).map((customer, index) => <tr key={customer.id}><td><span className="customer-cell"><span className={`avatar-circle avatar-tone-${index % 4}`}>{customer.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><span><strong>{customer.name}</strong><small>{customer.email || "No email on file"}</small></span></span></td><td>{customer.phone || "—"}</td><td>{formatDate(customer.joinedAt, { day: "numeric", month: "short", year: "numeric" })}</td><td>{customer.bookingCount}</td><td><StatusBadge status="active" /></td></tr>)}</tbody></table></div><Pagination total={filtered.length} page={customerPage} pageSize={5} onChange={setCustomerPage} /></>}
        </section>
        <p className="data-disclaimer"><i /> Customer contact details are sample data stored only in this browser.</p>
      </>
    );
  }

  return <EmptyState icon={CalendarDays} title="Page not found" description="Choose a section from your branch navigation." action={<button className="button button-secondary" onClick={() => navigate("/staff/today")}>Open today's schedule</button>} />;
}

function ActivityIcon() {
  return <span className="activity-icon" aria-hidden="true">↗</span>;
}
