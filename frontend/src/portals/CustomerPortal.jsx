import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { formatCurrency, formatDate, formatTime, localDate, MAX_BOOKING_DURATION_MINUTES } from "../domain/business.js";
import { EmptyState, FormField, LoadingRows, Modal, PageHeading, StatusBadge } from "../components/ui.jsx";
import SlideCommit from "../components/SlideCommit.jsx";
import PixelCard from "../components/PixelCard.jsx";
import { usePortalData } from "../components/usePortalData.js";

const facilityPhotos = {
  football: {
    src: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a7/20220924_Soccer_match_artificial_turf_field_Bethany_Lutheran_College_Mankato_Minnesota.jpg/960px-20220924_Soccer_match_artificial_turf_field_Bethany_Lutheran_College_Mankato_Minnesota.jpg",
    alt: "Players in a football match on an artificial turf pitch",
    author: "Bethany Lutheran College",
    license: "CC BY-SA 4.0",
    page: "https://commons.wikimedia.org/wiki/File:20220924_Soccer_match_artificial_turf_field_Bethany_Lutheran_College_Mankato_Minnesota.jpg",
  },
  cricket: {
    src: "https://upload.wikimedia.org/wikipedia/commons/e/e8/Ashes_Test_Match_at_Lord%27s_Cricket_Ground_-_geograph.org.uk_-_7528666.jpg",
    alt: "A live cricket match at Lord's Cricket Ground",
    author: "Jonathan Clitheroe",
    license: "CC BY-SA 2.0",
    page: "https://commons.wikimedia.org/wiki/File:Ashes_Test_Match_at_Lord%27s_Cricket_Ground_-_geograph.org.uk_-_7528666.jpg",
  },
  tennis: {
    src: "https://upload.wikimedia.org/wikipedia/commons/f/f4/Doubles_match_on_outside_court_at_Wimbledon_1988_-_geograph.org.uk_-_2473163.jpg",
    alt: "A doubles tennis match on an outdoor court at Wimbledon",
    author: "Barry Shimmon",
    license: "CC BY-SA 2.0",
    page: "https://commons.wikimedia.org/wiki/File:Doubles_match_on_outside_court_at_Wimbledon_1988_-_geograph.org.uk_-_2473163.jpg",
  },
  badminton: {
    src: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e5/Badminton_Asian_Games_2018_-_Individual_Event_Day_3.jpg/960px-Badminton_Asian_Games_2018_-_Individual_Event_Day_3.jpg",
    alt: "A badminton doubles match in an indoor arena",
    author: "Griff88",
    license: "CC BY-SA 4.0",
    page: "https://commons.wikimedia.org/wiki/File:Badminton_Asian_Games_2018_-_Individual_Event_Day_3.jpg",
  },
};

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

function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours && remainingMinutes) return `${hours} hr ${remainingMinutes} min`;
  if (hours) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `${minutes} min`;
}

function getDurationPlans(item, selectedSlot) {
  const { slots } = item;
  const firstSlotIndex = slots.findIndex((slot) => slot.start === selectedSlot.start);
  const slotMinutes = item.facility.slotMinutes;
  const maximumSlots = Math.floor(MAX_BOOKING_DURATION_MINUTES / slotMinutes);
  const plans = [];
  let expectedStart = selectedSlot.start;
  for (let index = 0; index < maximumSlots; index += 1) {
    const slot = slots[firstSlotIndex + index];
    if (!slot || slot.start !== expectedStart) break;
    expectedStart = slot.end;
    plans.push({
      durationMinutes: (index + 1) * slotMinutes,
      end: slot.end,
      amount: selectedSlot.amount * (index + 1),
      currency: selectedSlot.currency,
      slotCount: index + 1,
    });
  }
  return plans;
}

function CustomerHeader({ user, pathname, navigate, onRoleChange, demoMode }) {
  return (
    <header className="customer-header">
      <button className="customer-brand" onClick={() => navigate("/")}><span className="brand-symbol">P</span><span>playfield<small>SPORTS CLUBS</small></span></button>
      <nav className="customer-nav" aria-label="Customer navigation">
        <button className={pathname === "/" ? "active" : ""} onClick={() => navigate("/")}>Find a court</button>
        <button className={pathname === "/my-bookings" ? "active" : ""} onClick={() => navigate("/my-bookings")}>My bookings</button>
      </nav>
      <div className={`customer-header-right${demoMode ? " customer-header-demo" : ""}`}>
        <div className="customer-user"><span className="customer-avatar">{user.avatar}</span><span><strong>Hi, {user.name.split(" ")[0]}</strong><small>Player account</small></span></div>
        {demoMode && <label className="role-picker role-picker-compact customer-role"><span className="sr-only">Switch demo role</span><select aria-label="Switch demo role" value={user.role} onChange={(event) => onRoleChange(event.target.value)}><option value="customer">Customer</option><option value="staff">Branch staff</option><option value="admin">Administrator</option></select><ChevronDown size={14} /></label>}
      </div>
    </header>
  );
}
function FacilityCard({ item, onChoose }) {
  const { facility, branch, sport, slots } = item;
  const firstSlots = slots.slice(0, 3);
  const photo = facilityPhotos[facility.sportId] || facilityPhotos.football;
  return (
    <article className="customer-facility-card">
      <div className={`customer-facility-art sport-${facility.sportId}`}>
        <img className="facility-photo" src={photo.src} alt={photo.alt} loading="lazy" decoding="async" />
        <span className="facility-photo-shade" />
        <div className="art-topline"><span className="facility-sport-pill">{sport?.name}</span><span className="open-label"><i /> {slots.length} open slots</span></div>
        <div className="facility-photo-caption"><SportGlyph sportId={facility.sportId} /><span><small>PLAYFIELD COLLECTION</small><strong>{branch?.city || "Local courts"}</strong></span></div>
        <a className="photo-credit" href={photo.page} target="_blank" rel="noreferrer" aria-label={`Photo by ${photo.author}, licensed ${photo.license}`} onClick={(event) => event.stopPropagation()}>{photo.author} · {photo.license}</a>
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
  const checkoutFormRef = useRef(null);
  const completionTimer = useRef(null);
  const { data, loading, error, refresh } = useCustomerData(pathname, date, branchId, sportId);

  const upcoming = useMemo(() => (data?.bookings || []).filter((booking) => ["pending", "confirmed", "checked_in"].includes(booking.status)).sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)), [data]);
  const past = useMemo(() => (data?.bookings || []).filter((booking) => ["completed", "cancelled", "no_show"].includes(booking.status)).sort((a, b) => b.scheduledStart.localeCompare(a.scheduledStart)), [data]);

  function tiltSnapshot(event) {
    if (event.pointerType === "touch" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    event.currentTarget.style.setProperty("--snapshot-tilt-x", `${(0.5 - y) * 7}deg`);
    event.currentTarget.style.setProperty("--snapshot-tilt-y", `${(x - 0.5) * 8}deg`);
    event.currentTarget.style.setProperty("--snapshot-light-x", `${x * 100}%`);
    event.currentTarget.style.setProperty("--snapshot-light-y", `${y * 100}%`);
  }

  function resetSnapshotTilt(event) {
    event.currentTarget.style.setProperty("--snapshot-tilt-x", "0deg");
    event.currentTarget.style.setProperty("--snapshot-tilt-y", "0deg");
    event.currentTarget.style.setProperty("--snapshot-light-x", "50%");
    event.currentTarget.style.setProperty("--snapshot-light-y", "50%");
  }

  async function chooseSlot(item, slot) {
    window.clearTimeout(completionTimer.current);
    setSaving(true);
    try {
      const response = await availabilityService.createHold({
        facilityId: item.facility.id,
        date,
        start: slot.start,
        durationMinutes: item.facility.slotMinutes,
      });
      setSelected({ ...item, slot, holdId: response.data.id, durationMinutes: item.facility.slotMinutes });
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

  async function chooseDuration(plan) {
    if (!selected || plan.durationMinutes === selected.durationMinutes || saving) return;
    setSaving(true);
    try {
      const response = await availabilityService.createHold({
        facilityId: selected.facility.id,
        date,
        start: selected.slot.start,
        durationMinutes: plan.durationMinutes,
        replaceHoldId: selected.holdId,
      });
      setSelected((current) => current ? {
        ...current,
        holdId: response.data.id,
        durationMinutes: plan.durationMinutes,
      } : current);
      refresh();
    } catch (holdError) {
      notify(holdError.message, "error");
      refresh();
    } finally {
      setSaving(false);
    }
  }

  async function closeDialog() {
    if (saving) return;
    window.clearTimeout(completionTimer.current);
    completionTimer.current = null;
    const holdId = modal === "checkout" && !ticket ? selected?.holdId : null;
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

  async function completeBooking() {
    const formElement = checkoutFormRef.current;
    if (!selected || !formElement) throw new Error("Checkout is no longer available. Please select a slot again.");
    if (!formElement.reportValidity()) throw new Error("Please complete the required player details.");
    const phoneField = formElement.elements.namedItem("customerPhone");
    const phone = phoneField?.value || "";
    if (phone.replace(/\D/g, "").length < 8) {
      phoneField?.setCustomValidity("Enter a phone number with at least 8 digits.");
      formElement.reportValidity();
      phoneField?.setCustomValidity("");
      throw new Error("Please enter a phone number with at least 8 digits.");
    }
    setSaving(true);
    try {
      const form = new FormData(formElement);
      const response = await bookingService.create({
        facilityId: selected.facility.id,
        date,
        start: selected.slot.start,
        durationMinutes: selected.durationMinutes,
        holdId: selected.holdId,
        customerName: form.get("customerName"),
        customerEmail: form.get("customerEmail"),
        customerPhone: form.get("customerPhone"),
      });
      setTicket(response.data);
      refresh();
      notify("Test booking confirmed. Your digital pass is ready.");
      return response.data;
    } finally {
      setSaving(false);
    }
  }

  function showTicketAfterConfirmation() {
    window.clearTimeout(completionTimer.current);
    completionTimer.current = window.setTimeout(() => {
      setModal((current) => current === "checkout" ? "ticket" : current);
      completionTimer.current = null;
    }, 900);
  }

  function reportCheckoutError(reason) {
    notify(reason instanceof Error ? reason.message : "The test booking could not be completed. Please try again.", "error");
  }

  useEffect(() => () => window.clearTimeout(completionTimer.current), []);

  const activeTab = pathname === "/my-bookings";
  const openSpaces = data?.availability.filter((item) => item.slots.length > 0).length ?? "—";
  const durationPlans = selected ? getDurationPlans(selected, selected.slot) : [];
  const selectedPlan = durationPlans.find((plan) => plan.durationMinutes === selected?.durationMinutes);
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
              <div className="hero-copy">
                <span className="hero-kicker"><Sparkles size={14} /> PLAYFIELD SPORTS CLUBS · BENGALURU</span>
                <h1>Make time<br />for <em>the good game.</em></h1>
                <p>Find a court worth showing up for.<br />The rest is just play.</p>
                <div className="hero-trust"><span><Check size={14} /> Instant confirmation</span><span><Check size={14} /> Simple, secure checkout</span></div>
                <button className="hero-cta" onClick={() => document.querySelector(".discovery-section")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Explore courts <ArrowRight size={16} /></button>
              </div>
              <aside
                className="hero-snapshot"
                aria-label="Playfield availability overview"
                onPointerMove={tiltSnapshot}
                onPointerLeave={resetSnapshotTilt}
                onPointerCancel={resetSnapshotTilt}
              >
                <div className="hero-snapshot-heading"><span>THE LOCAL GAME BOARD</span><span>PLAYFIELD · 01</span></div>
                <div className="hero-snapshot-feature">
                  <strong>{openSpaces}</strong>
                  <span>courts with<br />openings</span>
                  <div className="hero-pitch-scene" aria-hidden="true">
                    <span className="hero-pitch-orbit" />
                    <div className="hero-pitch-platform">
                      <div className="hero-pitch-base" />
                      <div className="hero-pitch-surface">
                        <span className="hero-pitch-center" />
                        <span className="hero-pitch-box hero-pitch-box-left" />
                        <span className="hero-pitch-box hero-pitch-box-right" />
                      </div>
                    </div>
                    <span className="hero-pitch-ball" />
                  </div>
                </div>
                <div className="hero-snapshot-divider" />
                <div className="hero-snapshot-details">
                  <div><strong>{data?.sports.length ?? "—"}</strong><span>sports to play</span></div>
                  <div><strong>{data?.branches.length ?? "—"}</strong><span>neighbourhood clubs</span></div>
                </div>
                <div className="hero-snapshot-footer"><span className="hero-snapshot-dot" /> Find a time that works for you <MapPin size={14} /></div>
              </aside>
              <div className="hero-bottom-line"><span>GOOD GAMES HAPPEN HERE</span><span>MADE FOR YOUR NEXT GAME</span></div>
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
        <Modal title="One last thing." description="Choose your game plan, then confirm with a simulated test payment." onClose={closeDialog} wide>
          <form className="checkout-layout" ref={checkoutFormRef} onSubmit={(event) => event.preventDefault()}>
            <div className="checkout-content">
              <div className="checkout-summary">
                <div className={`checkout-art sport-${selected.facility.sportId}`}><SportGlyph sportId={selected.facility.sportId} /></div>
                <span className="eyebrow">{selected.sport?.name} · {selected.branch?.city}</span>
                <h3>{selected.facility.name}</h3>
                <p><MapPin size={14} /> {selected.branch?.name}</p>
                <p><CalendarDays size={14} /> {formatDate(date, { weekday: "long", day: "numeric", month: "long" })}</p>
                <p><Clock3 size={14} /> {selected.slot.start} – {selectedPlan?.end || selected.slot.end}</p>
                <div className="checkout-line"><span>{selectedPlan ? formatDuration(selectedPlan.durationMinutes) : "Selected duration"}</span><strong>{formatCurrency(selectedPlan?.amount ?? selected.slot.amount, selectedPlan?.currency ?? selected.slot.currency)}</strong></div>
                <div className="checkout-total"><span>Total</span><strong>{formatCurrency(selectedPlan?.amount ?? selected.slot.amount, selectedPlan?.currency ?? selected.slot.currency)}</strong></div>
              </div>
              <div className="checkout-form">
                <section className="duration-plan-section" aria-label="Choose a booking duration">
                  <div className="duration-plan-heading"><span className="eyebrow">YOUR GAME PLAN</span><small>Up to 3 hours · start-time rate · consecutive availability</small></div>
                  <div className="duration-plan-grid" role="radiogroup" aria-label="Booking duration">
                    {durationPlans.map((plan) => {
                      const isSelected = plan.durationMinutes === selected.durationMinutes;
                      return (
                        <PixelCard
                          key={plan.durationMinutes}
                          className={`duration-card${isSelected ? " duration-card-selected" : ""}`}
                          theme="light"
                          colors={["#dce8c5", "#c5d4ad", "#e7dcc1"]}
                          glowColor="#b6c997"
                          gap={7}
                          pixelSize={2}
                          speed={24}
                          revealDuration={500}
                          spotlight={0.35}
                          glow={0.3}
                          opacity={0.55}
                          fade={0.25}
                          trigger="hover"
                          clickPulse={false}
                          intro={false}
                          noFocus
                          radius={13}
                        >
                          <button
                            type="button"
                            className="duration-plan-option"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={saving}
                            onClick={() => chooseDuration(plan)}
                          >
                            <span className="duration-plan-top"><Clock3 size={15} /><strong>{formatDuration(plan.durationMinutes)}</strong></span>
                            <span className="duration-plan-price">{formatCurrency(plan.amount, plan.currency)}</span>
                            <span className="duration-plan-caption">{plan.slotCount} consecutive {plan.slotCount === 1 ? "slot" : "slots"}</span>
                          </button>
                        </PixelCard>
                      );
                    })}
                  </div>
                  {!durationPlans.length && <p className="duration-plan-empty">No consecutive duration plans are available for this start time.</p>}
                </section>
                <p className="eyebrow">PLAYER DETAILS</p>
                <FormField label="Name"><input name="customerName" defaultValue={user.name} required /></FormField>
                <FormField label="Email"><input name="customerEmail" type="email" defaultValue={user.email} required /></FormField>
                <FormField label="Phone"><input name="customerPhone" defaultValue="+91 " required minLength={8} /></FormField>
                <div className="mock-payment-note"><ShieldCheck size={16} /><span><strong>DEVELOPMENT MOCK PAYMENT</strong><small>This confirms a test booking only. No card is charged and no payment credentials are collected.</small></span></div>
              </div>
            </div>
            <div className="checkout-actions">
              <div className="checkout-slide-region">
                <SlideCommit className="checkout-slide-control" label="Slide to confirm test booking" doneLabel="Confirmed" errorLabel="Please try again" trackColor="#e8e7dc" handleColor="#244b38" successColor="#c6d1a6" dangerColor="#c96459" width={280} height={56} radius={28} disabled={saving || !selectedPlan} onConfirm={completeBooking} onDone={showTicketAfterConfirmation} onError={reportCheckoutError} />
                <small className="checkout-terms">This demo does not charge a payment method.</small>
              </div>
            </div>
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
