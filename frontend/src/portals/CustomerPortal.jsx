import { useCallback, useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { availabilityService, bookingService, branchService, sportService } from "../services/platformApi.js";
import { formatCurrency, formatDate, formatTime, localDate } from "../domain/business.js";
import { EmptyState, FormField, LoadingRows, Modal, PageHeading, StatusBadge } from "../components/ui.jsx";
import { usePortalData } from "../components/usePortalData.js";

function useCustomerData(pathname, date, branchId, sportId) {
  const loader = useCallback(async () => {
    const [branches, sports, bookings, availability] = await Promise.all([
      branchService.list(),
      sportService.list(),
      bookingService.list(),
      availabilityService.search({ date, branchId: branchId === "all" ? undefined : branchId, sportId: sportId === "all" ? undefined : sportId }),
    ]);
    return { branches: branches.data, sports: sports.data, bookings: bookings.data, availability: availability.data };
  }, [pathname, date, branchId, sportId]);
  return usePortalData(loader);
}

function SportGlyph({ sportId }) {
  const glyph = sportId === "football" ? "⚽" : sportId === "cricket" ? "🏏" : sportId === "tennis" ? "🎾" : "🏸";
  return <span className={`sport-glyph-large sport-${sportId}`}>{glyph}</span>;
}

function CustomerHeader({ user, pathname, navigate, onRoleChange, demoMode }) {
  return (
    <header className="customer-header">
      <button className="customer-brand" onClick={() => navigate("/")}><span className="brand-symbol">P</span><span>playfield<small>SPORTS CLUBS</small></span></button>
      <nav className="customer-nav" aria-label="Customer navigation">
        <button className={pathname === "/" ? "active" : ""} onClick={() => navigate("/")}>Find a court</button>
        <button className={pathname === "/my-bookings" ? "active" : ""} onClick={() => navigate("/my-bookings")}>My bookings</button>
      </nav>
      <div className="customer-header-right">
        <div className="customer-user"><span className="customer-avatar">{user.avatar}</span><span><strong>Hi, {user.name.split(" ")[0]}</strong><small>Player account</small></span></div>
        {demoMode && <label className="role-picker role-picker-compact customer-role"><span className="sr-only">Switch demo role</span><select aria-label="Switch demo role" value={user.role} onChange={(event) => onRoleChange(event.target.value)}><option value="customer">Customer</option><option value="staff">Branch staff</option><option value="admin">Administrator</option></select><ChevronDown size={14} /></label>}
      </div>
    </header>
  );
}

function FacilityCard({ item, onChoose }) {
  const { facility, branch, sport, slots } = item;
  const firstSlots = slots.slice(0, 3);
  return (
    <article className="customer-facility-card">
      <div className={`customer-facility-art sport-${facility.sportId}`}>
        <div className="art-topline"><span className="facility-sport-pill">{sport?.name}</span><span className="open-label"><i /> {slots.length} open slots</span></div>
        <SportGlyph sportId={facility.sportId} />
        <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
      </div>
      <div className="customer-facility-info">
        <div className="facility-location"><MapPin size={13} /> {branch?.name} <span>·</span> {branch?.city}</div>
        <h2>{facility.name}</h2><p>{facility.surface} <span>·</span> up to {facility.capacity} players</p>
        <div className="customer-card-bottom"><span className="customer-price"><strong>{formatCurrency(slots[0]?.amount ?? facility.hourlyRate)}</strong><small> / hour{slots[0]?.amount !== facility.hourlyRate ? " · peak rate" : ""}</small></span><span className="time-zone-note">{facility.operatingHours.open}–{facility.operatingHours.close}</span></div>
        <div className="quick-slots"><span>Popular times</span><div>{firstSlots.length
          ? firstSlots.map((slot) => <button key={slot.start} onClick={() => onChoose(item, slot)}>{slot.start}</button>)
          : <span className="no-slots">No open times for this date</span>}</div></div>
        <button className="facility-view-button" disabled={!slots.length} onClick={() => slots.length && onChoose(item, slots[0])}>{slots.length ? "Choose a time" : "Fully booked"} <ArrowRight size={15} /></button>
      </div>
    </article>
  );
}

export default function CustomerPortal({ user, pathname, navigate, notify, onRoleChange, demoMode }) {
  const [date, setDate] = useState(localDate(1));
  const [branchId, setBranchId] = useState("all");
  const [sportId, setSportId] = useState("all");
  const [modal, setModal] = useState(null);
  const [selected, setSelected] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [saving, setSaving] = useState(false);
  const { data, loading, error, refresh } = useCustomerData(pathname, date, branchId, sportId);

  const upcoming = useMemo(() => (data?.bookings || []).filter((booking) => ["pending", "confirmed", "checked_in"].includes(booking.status)).sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)), [data]);
  const past = useMemo(() => (data?.bookings || []).filter((booking) => ["completed", "cancelled", "no_show"].includes(booking.status)).sort((a, b) => b.scheduledStart.localeCompare(a.scheduledStart)), [data]);

  async function chooseSlot(item, slot) {
    setSaving(true);
    try {
      const response = await availabilityService.createHold({
        facilityId: item.facility.id,
        date,
        start: slot.start,
      });
      setSelected({ ...item, slot, holdId: response.data.id });
      setTicket(null);
      setModal("checkout");
      refresh();
    } catch (holdError) {
      notify(holdError.message, "error");
      refresh();
    } finally {
      setSaving(false);
    }
  }

  async function closeDialog() {
    const holdId = modal === "checkout" ? selected?.holdId : null;
    setModal(null);
    if (holdId) {
      try {
        await availabilityService.releaseHold(holdId);
        refresh();
      } catch (releaseError) {
        notify(releaseError.message, "error");
      }
    }
  }

  async function completeBooking(event) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await bookingService.create({
        facilityId: selected.facility.id,
        date,
        start: selected.slot.start,
        holdId: selected.holdId,
        customerName: form.get("customerName"),
        customerEmail: form.get("customerEmail"),
        customerPhone: form.get("customerPhone"),
      });
      setTicket(response.data);
      setModal("ticket");
      refresh();
      notify("Booking confirmed. Your digital pass is ready.");
    } catch (bookingError) {
      notify(bookingError.message, "error");
    } finally {
      setSaving(false);
    }
  }

  const activeTab = pathname === "/my-bookings";
  return (
    <div className="customer-site">
      <CustomerHeader user={user} pathname={pathname} navigate={navigate} onRoleChange={onRoleChange} demoMode={demoMode} />
      <main>
        {activeTab ? (
          <div className="customer-account-page">
            <PageHeading eyebrow="PLAYER ACCOUNT" title="Your bookings" description="Every reservation in one place. Your digital pass is ready when you are." actions={<button className="button button-primary" onClick={() => navigate("/")}><Search size={16} /> Find a court</button>} />
            {loading ? <LoadingRows count={4} /> : error ? <div className="error-panel"><p>{error}</p><button className="button button-secondary" onClick={refresh}>Try again</button></div> : (
              <>
                <section className="account-booking-section"><div className="section-title-row"><div><p className="eyebrow">UP NEXT</p><h2>Upcoming sessions <span>{upcoming.length}</span></h2></div></div>
                  {upcoming.length ? <div className="account-bookings-grid">{upcoming.map((booking) => <article className="account-booking-card" key={booking.id}><div className="account-booking-top"><span className="booking-reference">{booking.reference}</span><StatusBadge status={booking.status} /></div><div className="account-booking-sport"><SportGlyph sportId={booking.sportId} /><span><strong>{booking.facility?.name}</strong><small>{booking.branch?.name}</small></span></div><div className="account-booking-facts"><span><CalendarDays size={15} />{formatDate(booking.date, { weekday: "short", day: "numeric", month: "short" })}</span><span><Clock3 size={15} />{formatTime(booking.scheduledStart)} – {formatTime(booking.scheduledEnd)}</span></div><div className="account-booking-bottom"><span>{formatCurrency(booking.amount, booking.currency)} <small> · {booking.paymentStatus === "paid" ? "paid" : booking.paymentStatus}</small></span><button className="text-button" onClick={() => { setTicket({ booking, facility: booking.facility, customer: booking.customer }); setModal("ticket"); }}>View pass <ArrowUpRight size={14} /></button></div></article>)}</div> : <EmptyState icon={CalendarDays} title="Nothing booked yet" description="Find a nearby court and get your next game on the calendar." action={<button className="button button-primary" onClick={() => navigate("/")}>Explore courts</button>} />}
                </section>
                {past.length > 0 && <section className="account-booking-section past-bookings"><div className="section-title-row"><div><p className="eyebrow">YOUR HISTORY</p><h2>Past bookings</h2></div></div><div className="past-booking-list">{past.map((booking) => <div className="past-booking-row" key={booking.id}><span className="past-date">{formatDate(booking.date, { day: "numeric", month: "short" })}</span><span className="past-facility"><strong>{booking.facility?.name}</strong><small>{booking.branch?.name} · {booking.reference}</small></span><span>{formatTime(booking.scheduledStart)}</span><StatusBadge status={booking.status} /><strong>{formatCurrency(booking.amount, booking.currency)}</strong></div>)}</div></section>}
              </>
            )}
          </div>
        ) : (
          <>
            <section className="customer-hero">
              <div className="hero-copy"><span className="hero-kicker"><Sparkles size={14} /> YOUR NEXT GAME STARTS HERE</span><h1>Make room<br />for <em>play.</em></h1><p>Find your court. Bring your people.<br />We'll take care of the rest.</p><div className="hero-trust"><span><Check size={14} /> Instant confirmation</span><span><Check size={14} /> No booking fees</span></div></div>
              <div className="hero-art" aria-hidden="true"><div className="hero-sun" /><div className="hero-court"><span className="court-line court-center" /><span className="court-line court-box-left" /><span className="court-line court-box-right" /><span className="court-circle" /></div><span className="hero-ball">◉</span><span className="hero-caption">BENGALURU · BUILT FOR GAME DAY</span></div>
              <div className="hero-bottom-line"><span>01 — GET OUTSIDE</span><span>GOOD GAMES HAPPEN HERE <ArrowDownIcon /></span></div>
            </section>
            <section className="discovery-section">
              <div className="discovery-heading"><div><p className="eyebrow">THE PLAYFIELD COLLECTION</p><h2>Find your kind of game.</h2><p>Hand-picked courts, a few taps away.</p></div><div className="discovery-count"><strong>{data?.availability?.length ?? "—"}</strong><small>spaces to play</small></div></div>
              <div className="search-panel">
                <label className="discovery-filter"><span>WHERE</span><span className="filter-field-icon"><MapPin size={16} /><select aria-label="Branch" value={branchId} onChange={(event) => setBranchId(event.target.value)}><option value="all">All Bengaluru</option>{data?.branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select><ChevronDown size={14} /></span></label>
                <label className="discovery-filter"><span>SPORT</span><span className="filter-field-icon"><span className="filter-sport-icon">{sportId === "all" ? "✦" : data?.sports.find((sport) => sport.id === sportId)?.icon}</span><select aria-label="Sport" value={sportId} onChange={(event) => setSportId(event.target.value)}><option value="all">Any sport</option>{data?.sports.map((sport) => <option value={sport.id} key={sport.id}>{sport.name}</option>)}</select><ChevronDown size={14} /></span></label>
                <label className="discovery-filter"><span>WHEN</span><span className="filter-field-icon"><CalendarDays size={16} /><input type="date" aria-label="Date" min={localDate()} value={date} onChange={(event) => setDate(event.target.value)} /><ChevronDown size={14} /></span></label>
                <button className="discover-button" onClick={() => refresh()}><Search size={17} /> Find a court</button>
              </div>
              {loading ? <LoadingRows count={3} /> : error ? <div className="error-panel"><p>{error}</p><button className="button button-secondary" onClick={refresh}>Try again</button></div> : (
                <div className="customer-facility-grid">
                  {data.availability.length ? data.availability.map((item) => <FacilityCard item={item} onChoose={chooseSlot} key={item.facility.id} />) : <div className="panel"><EmptyState icon={Search} title="No courts match those filters" description="Try another sport, branch or day." /></div>}
                </div>
              )}
              <div className="customer-assurance"><span><ShieldCheck size={18} /><strong>Easy, secure checkout</strong><small>Checkout is a prototype. No real payment details are requested or charged.</small></span><span className="assurance-divider" /><span><Clock3 size={18} /><strong>Plans change</strong><small>Your booking details and mock payment state stay together in your account.</small></span></div>
            </section>
          </>
        )}
      </main>
      <footer className="customer-footer"><span className="customer-brand footer-brand"><span className="brand-symbol">P</span><span>playfield<small>SPORTS CLUBS</small></span></span><span>Local courts. Better weekends.</span><span>© {new Date().getFullYear()} Playfield Sports · Prototype</span></footer>

      {modal === "checkout" && selected && (
        <Modal title="One last thing." description="Review your slot, then confirm with a simulated test payment." onClose={closeDialog} wide>
          <form className="checkout-layout" onSubmit={completeBooking}>
            <div className="checkout-summary"><div className={`checkout-art sport-${selected.facility.sportId}`}><SportGlyph sportId={selected.facility.sportId} /></div><span className="eyebrow">{selected.sport?.name} · {selected.branch?.city}</span><h3>{selected.facility.name}</h3><p><MapPin size={14} /> {selected.branch?.name}</p><p><CalendarDays size={14} /> {formatDate(date, { weekday: "long", day: "numeric", month: "long" })}</p><p><Clock3 size={14} /> {selected.slot.start} – {selected.slot.end}</p><div className="checkout-line"><span>One hour court booking</span><strong>{formatCurrency(selected.slot.amount)}</strong></div><div className="checkout-total"><span>Total</span><strong>{formatCurrency(selected.slot.amount)}</strong></div></div>
            <div className="checkout-form"><p className="eyebrow">PLAYER DETAILS</p><FormField label="Name"><input name="customerName" defaultValue={user.name} required /></FormField><FormField label="Email"><input name="customerEmail" type="email" defaultValue={user.email} required /></FormField><FormField label="Phone"><input name="customerPhone" defaultValue="+91 " required minLength={8} /></FormField><div className="mock-payment-note"><ShieldCheck size={16} /><span><strong>DEVELOPMENT MOCK PAYMENT</strong><small>This confirms a test booking only. No card is charged and no payment credentials are collected.</small></span></div><button className="button button-primary checkout-confirm" disabled={saving}>{saving ? "Confirming…" : `Confirm & pay ${formatCurrency(selected.slot.amount)}`}</button><small className="checkout-terms">By continuing, you agree to the facility's demo booking policy.</small></div>
          </form>
        </Modal>
      )}
      {modal === "ticket" && (ticket?.booking || ticket?.booking?.id) && (
        <Modal title="You're all set." description="Your Playfield pass is ready. This is a local demo booking." onClose={closeDialog}>
          <div className="digital-ticket">
            <div className="ticket-check"><Check size={22} /></div><span className="eyebrow">BOOKING CONFIRMED</span><h3>{ticket.booking.reference}</h3>
            <div className="ticket-dashed" />
            <div className="ticket-facts"><span><small>COURT</small><strong>{ticket.facility?.name || ticket.booking.facility?.name}</strong></span><span><small>DATE</small><strong>{formatDate(ticket.booking.date, { weekday: "short", day: "numeric", month: "short" })}</strong></span><span><small>TIME</small><strong>{formatTime(ticket.booking.scheduledStart)} – {formatTime(ticket.booking.scheduledEnd)}</strong></span><span><small>PAYMENT</small><strong className="ticket-payment">TEST · {formatCurrency(ticket.booking.amount, ticket.booking.currency)}</strong></span></div>
            <div className="ticket-code"><span className="ticket-code-bars">▥▥▤▥▤▥▥▤</span><small>Show this pass at the front desk</small></div>
            <div className="mock-payment-note"><ShieldCheck size={15} /><span>DEVELOPMENT DATA · no real payment was processed</span></div>
            <div className="modal-actions"><button className="button button-secondary" onClick={closeDialog}>Done</button><button className="button button-primary" onClick={() => { setModal(null); navigate("/my-bookings"); }}>View my bookings <ArrowRight size={15} /></button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ArrowDownIcon() {
  return <ArrowUpRight size={14} />;
}
