import { createInitialState } from "../data/mockData.js";
import {
  ACTIVE_BOOKING_STATUSES,
  AVAILABILITY_HOLD_MINUTES,
  BOOKING_STATUS,
  BOOKING_TRANSITIONS,
  MAX_BOOKING_DURATION_MINUTES,
  PAYMENT_STATUS,
  ROLES,
  localDate,
} from "../domain/business.js";

const STORAGE_KEY = "playfield.mock-business.v1";
const SESSION_KEY = "playfield.demo-session.v1";
const config = import.meta.env || {};
const latency = Math.max(0, Number(config.VITE_MOCK_LATENCY_MS || 180));
const mode = config.VITE_API_MODE || "mock";
if (!["mock", "live"].includes(mode)) throw new Error("VITE_API_MODE must be either 'mock' or 'live'.");

export class ServiceError extends Error {
  constructor(message, status = 400, code = "VALIDATION_ERROR") {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
  }
}

function readSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (raw === "signed_out") return null;
  if (raw) return JSON.parse(raw);
  const defaultSession = { userId: "usr-admin", role: ROLES.ADMIN };
  localStorage.setItem(SESSION_KEY, JSON.stringify(defaultSession));
  return defaultSession;
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const state = createInitialState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return state;
  }
  let storedState;
  try {
    storedState = JSON.parse(raw);
  } catch {
    throw new ServiceError(
      "Saved demo data could not be read. Clear the Playfield demo data in browser storage and reload.",
      500,
      "PERSISTENCE_ERROR",
    );
  }
  if (!storedState || typeof storedState !== "object" || Array.isArray(storedState)) {
    throw new ServiceError(
      "Saved demo data has an unsupported format. Clear the Playfield demo data in browser storage and reload.",
      500,
      "PERSISTENCE_ERROR",
    );
  }
  const defaults = createInitialState();
  const storedSettings = storedState.businessSettings;
  const mergedState = {
    ...defaults,
    ...storedState,
    businessSettings: {
      ...defaults.businessSettings,
      ...(storedSettings && typeof storedSettings === "object" && !Array.isArray(storedSettings) ? storedSettings : {}),
    },
  };
  const serializedState = JSON.stringify(mergedState);
  if (serializedState !== raw) localStorage.setItem(STORAGE_KEY, serializedState);
  return mergedState;
}

let state;
function getState() {
  if (!state) state = loadState();
  return state;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(getState()));
}

function result(data) {
  return {
    data,
    meta: { requestId: crypto.randomUUID(), generatedAt: new Date().toISOString() },
  };
}

async function respond(operation) {
  await new Promise((resolve) => setTimeout(resolve, latency));
  return result(operation());
}

function currentUser() {
  const session = readSession();
  const user = session && getState().users.find((item) => item.id === session.userId);
  if (!user || !user.active) {
    throw new ServiceError("Your demo session has expired. Choose a demo role to continue.", 401, "UNAUTHENTICATED");
  }
  return user;
}

function requireRole(...roles) {
  const user = currentUser();
  if (!roles.includes(user.role)) {
    throw new ServiceError("You do not have permission to perform this action.", 403, "FORBIDDEN");
  }
  return user;
}

function branchScope(user) {
  if (user.role !== ROLES.STAFF) return null;
  return getState().staffAssignments
    .filter((assignment) => assignment.userId === user.id)
    .map((assignment) => assignment.branchId);
}

function assertBranchAccess(user, branchId) {
  const allowed = branchScope(user);
  if (allowed && !allowed.includes(branchId)) {
    throw new ServiceError("This branch is outside your staff assignment.", 403, "BRANCH_FORBIDDEN");
  }
}

function appendAudit(action, entityType, entityId, metadata = {}) {
  const user = currentUser();
  getState().auditLogs.unshift({
    id: crypto.randomUUID(),
    actorId: user.id,
    action,
    entityType,
    entityId,
    occurredAt: new Date().toISOString(),
    metadata,
  });
}

function appendBookingEvent(booking, type, note) {
  getState().bookingEvents.unshift({
    id: crypto.randomUUID(),
    bookingId: booking.id,
    type,
    actorId: currentUser().id,
    occurredAt: new Date().toISOString(),
    note,
  });
}

function toMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function validTime(value) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value || "");
}

function validateDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
    throw new ServiceError("Date must use the YYYY-MM-DD format.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    throw new ServiceError("Enter a valid calendar date.");
  }
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function applicableRate(facility, date, startAt) {
  const day = new Date(`${date}T12:00:00`).getDay();
  const minute = toMinutes(startAt);
  const rules = getState().pricingRules || [];
  const matched = rules.find((rule) =>
    rule.facilityId === facility.id
      && rule.days.includes(day)
      && minute >= toMinutes(rule.startTime)
      && minute < toMinutes(rule.endTime),
  );
  return Math.round(facility.hourlyRate * (matched?.multiplier || 1));
}

function getAvailability({ date = localDate(), branchId, sportId, facilityId, ignoreHoldId } = {}) {
  validateDate(date);
  const { facilities, branches, sports, bookings, holds, maintenanceBlocks } = getState();
  return facilities
    .filter((facility) => facility.enabled)
    .filter((facility) => branches.some((branch) => branch.id === facility.branchId && branch.active))
    .filter((facility) => !branchId || facility.branchId === branchId)
    .filter((facility) => !sportId || facility.sportId === sportId)
    .filter((facility) => !facilityId || facility.id === facilityId)
    .map((facility) => {
      const slots = [];
      const open = toMinutes(facility.operatingHours.open);
      const close = toMinutes(facility.operatingHours.close);
      for (let startMinute = open; startMinute + facility.slotMinutes <= close; startMinute += facility.slotMinutes) {
        const start = `${String(Math.floor(startMinute / 60)).padStart(2, "0")}:${String(startMinute % 60).padStart(2, "0")}`;
        const endMinute = startMinute + facility.slotMinutes;
        const end = `${String(Math.floor(endMinute / 60)).padStart(2, "0")}:${String(endMinute % 60).padStart(2, "0")}`;
        const startAt = new Date(`${date}T${start}:00`);
        const endAt = new Date(`${date}T${end}:00`);
        const paddedStart = startAt.getTime();
        const paddedEnd = endAt.getTime();
        const isPast = startAt.getTime() <= Date.now();
        const hasBooking = bookings.some((booking) => {
          if (booking.facilityId !== facility.id || !ACTIVE_BOOKING_STATUSES.includes(booking.status)) return false;
          const bookingStart = new Date(booking.scheduledStart).getTime() - facility.bufferMinutes * 60_000;
          const bookingEnd = new Date(booking.scheduledEnd).getTime() + facility.bufferMinutes * 60_000;
          return overlaps(paddedStart, paddedEnd, bookingStart, bookingEnd);
        });
        const hasHold = holds.some((hold) =>
          hold.id !== ignoreHoldId
            && hold.facilityId === facility.id
            && new Date(hold.expiresAt).getTime() > Date.now()
            && overlaps(paddedStart, paddedEnd, new Date(hold.startAt).getTime(), new Date(hold.endAt).getTime()),
        );
        const hasMaintenance = maintenanceBlocks.some((block) =>
          block.facilityId === facility.id
            && block.status === "scheduled"
            && overlaps(paddedStart, paddedEnd, new Date(block.startAt).getTime(), new Date(block.endAt).getTime()),
        );
        if (!isPast && !hasBooking && !hasHold && !hasMaintenance) {
          slots.push({ start, end, amount: applicableRate(facility, date, start), currency: facility.currency });
        }
      }
      return {
        facility,
        branch: branches.find((branch) => branch.id === facility.branchId),
        sport: sports.find((sport) => sport.id === facility.sportId),
        slots,
      };
    });
}

function getAvailableSlotRange({ date, facilityId, start, durationMinutes, ignoreHoldId }) {
  const facility = getState().facilities.find((item) => item.id === facilityId);
  if (!facility) throw new ServiceError("Choose a valid facility.", 404, "FACILITY_NOT_FOUND");
  const requestedDuration = durationMinutes ?? facility.slotMinutes;
  if (
    !Number.isInteger(requestedDuration)
    || requestedDuration < facility.slotMinutes
    || requestedDuration > MAX_BOOKING_DURATION_MINUTES
    || requestedDuration % facility.slotMinutes !== 0
  ) {
    throw new ServiceError(
      `Choose a duration in ${facility.slotMinutes}-minute increments, up to 3 hours.`,
      400,
      "INVALID_DURATION",
    );
  }
  const availableSlots = getAvailability({ date, facilityId, ignoreHoldId })[0]?.slots || [];
  const firstSlotIndex = availableSlots.findIndex((slot) => slot.start === start);
  const slotCount = requestedDuration / facility.slotMinutes;
  const selectedSlots = [];
  let expectedStart = start;
  for (let index = 0; index < slotCount; index += 1) {
    const slot = availableSlots[firstSlotIndex + index];
    if (!slot || slot.start !== expectedStart) {
      throw new ServiceError("The selected duration is no longer available.", 409, "SLOT_UNAVAILABLE");
    }
    selectedSlots.push(slot);
    expectedStart = slot.end;
  }
  return {
    durationMinutes: requestedDuration,
    end: selectedSlots[selectedSlots.length - 1].end,
    amount: selectedSlots[0].amount * slotCount,
    currency: selectedSlots[0].currency,
  };
}

function listBookings(filters = {}) {
  const user = currentUser();
  const scope = branchScope(user);
  return getState().bookings
    .filter((booking) => !scope || scope.includes(booking.branchId))
    .filter((booking) => user.role !== ROLES.CUSTOMER || getState().customers.find((customer) => customer.id === booking.customerId)?.userId === user.id)
    .filter((booking) => !filters.branchId || booking.branchId === filters.branchId)
    .filter((booking) => !filters.facilityId || booking.facilityId === filters.facilityId)
    .filter((booking) => !filters.status || booking.status === filters.status)
    .filter((booking) => !filters.date || booking.date === filters.date)
    .filter((booking) => {
      if (!filters.query) return true;
      const query = filters.query.toLowerCase();
      const customer = getState().customers.find((item) => item.id === booking.customerId);
      const facility = getState().facilities.find((item) => item.id === booking.facilityId);
      return [booking.reference, customer?.name, facility?.name].some((value) => value?.toLowerCase().includes(query));
    })
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map((booking) => ({
      ...booking,
      customer: getState().customers.find((customer) => customer.id === booking.customerId),
      facility: getState().facilities.find((facility) => facility.id === booking.facilityId),
      branch: getState().branches.find((branch) => branch.id === booking.branchId),
    }));
}

function transition(booking, nextStatus, note) {
  if (!BOOKING_TRANSITIONS[booking.status]?.includes(nextStatus)) {
    throw new ServiceError(`A booking cannot move from ${booking.status} to ${nextStatus}.`, 409, "INVALID_TRANSITION");
  }
  booking.status = nextStatus;
  appendBookingEvent(booking, nextStatus, note);
  appendAudit("booking_status_changed", "booking", booking.id, { status: nextStatus });
  return booking;
}

function makeReference() {
  return `PF-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function createBooking({ facilityId, date, start, durationMinutes, customerName, customerEmail, customerPhone, holdId }) {
  const user = requireRole(ROLES.CUSTOMER);
  if (!facilityId || !date || !start) throw new ServiceError("Choose a facility, date and available time.");
  const hold = holdId && getState().holds.find((item) => item.id === holdId);
  if (holdId && (!hold || hold.userId !== user.id || new Date(hold.expiresAt).getTime() <= Date.now())) {
    throw new ServiceError("Your slot hold expired. Choose an available time again.", 409, "HOLD_EXPIRED");
  }
  if (hold && (hold.facilityId !== facilityId || hold.date !== date || hold.start !== start)) {
    throw new ServiceError("The slot hold does not match your selected booking.", 409, "HOLD_MISMATCH");
  }
  const facility = getState().facilities.find((item) => item.id === facilityId);
  if (!facility) throw new ServiceError("Choose a valid facility.", 404, "FACILITY_NOT_FOUND");
  const range = getAvailableSlotRange({
    date,
    facilityId,
    start,
    durationMinutes: durationMinutes ?? facility.slotMinutes,
    ignoreHoldId: hold?.id,
  });
  const expectedStartAt = new Date(`${date}T${start}:00`).getTime();
  const expectedEndAt = new Date(`${date}T${range.end}:00`).getTime();
  if (hold && (
    (hold.durationMinutes ?? facility.slotMinutes) !== range.durationMinutes
    || new Date(hold.startAt).getTime() !== expectedStartAt
    || new Date(hold.endAt).getTime() !== expectedEndAt
  )) {
    throw new ServiceError("The slot hold does not match your selected duration.", 409, "HOLD_MISMATCH");
  }
  let customer = getState().customers.find((item) => item.userId === user.id);
  if (!customer) {
    customer = {
      id: crypto.randomUUID(),
      userId: user.id,
      name: customerName?.trim() || user.name,
      email: customerEmail?.trim() || user.email,
      phone: customerPhone?.trim() || "",
      joinedAt: localDate(),
    };
    getState().customers.push(customer);
  }
  const booking = {
    id: crypto.randomUUID(),
    reference: makeReference(),
    customerId: customer.id,
    facilityId,
    branchId: facility.branchId,
    sportId: facility.sportId,
    date,
    scheduledStart: `${date}T${start}:00`,
    scheduledEnd: `${date}T${range.end}:00`,
    durationMinutes: range.durationMinutes,
    actualStart: null,
    actualEnd: null,
    status: BOOKING_STATUS.CONFIRMED,
    paymentStatus: PAYMENT_STATUS.PAID,
    amount: range.amount,
    currency: range.currency,
    createdAt: new Date().toISOString(),
    source: "online",
  };
  getState().bookings.push(booking);
  const payment = {
    id: crypto.randomUUID(),
    bookingId: booking.id,
    amount: booking.amount,
    currency: booking.currency,
    status: PAYMENT_STATUS.PAID,
    provider: "mock",
    environment: "development",
    paidAt: new Date().toISOString(),
  };
  getState().payments.push(payment);
  appendBookingEvent(booking, "confirmed", "Confirmed with a simulated development payment.");
  appendAudit("booking_created", "booking", booking.id, { source: "online", paymentEnvironment: "development" });
  getState().notifications.unshift({
    id: crypto.randomUUID(),
    userId: "usr-admin",
    title: "New online booking",
    body: `${customer.name} booked ${facility.name}.`,
    createdAt: new Date().toISOString(),
    read: false,
  });
  const staffIds = new Set(getState().staffAssignments
    .filter((assignment) => assignment.branchId === facility.branchId)
    .map((assignment) => assignment.userId));
  for (const staffId of staffIds) {
    getState().notifications.unshift({
      id: crypto.randomUUID(),
      userId: staffId,
      title: "New online booking",
      body: `${customer.name} booked ${facility.name}.`,
      createdAt: new Date().toISOString(),
      read: false,
    });
  }
  if (hold) getState().holds = getState().holds.filter((item) => item.id !== hold.id);
  saveState();
  return { booking, payment, customer, facility };
}

const mockAdapter = {
  auth: {
    session: () => respond(() => {
      const session = readSession();
      const user = session && getState().users.find((item) => item.id === session.userId);
      return user ? { ...user, role: session.role, branchIds: branchScope(user) || [] } : null;
    }),
    login: ({ role, email }) => respond(() => {
      if (!Object.values(ROLES).includes(role)) throw new ServiceError("Select a valid demo role.");
      const user = getState().users.find((item) => item.role === role && (!email || item.email === email));
      if (!user) throw new ServiceError("No demo account is available for that role.", 404, "USER_NOT_FOUND");
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id, role: user.role }));
      return { ...user, branchIds: branchScope(user) || [] };
    }),
    logout: () => respond(() => {
      localStorage.setItem(SESSION_KEY, "signed_out");
      return { signedOut: true };
    }),
  },
  branches: {
    list: () => respond(() => {
      const user = currentUser();
      const scope = branchScope(user);
      return getState().branches
        .filter((branch) => !scope || scope.includes(branch.id))
        .filter((branch) => user.role !== ROLES.CUSTOMER || branch.active)
        .map((branch) => ({
          ...branch,
          facilityCount: getState().facilities.filter((facility) => facility.branchId === branch.id).length,
        }));
    }),
    create: (input) => respond(() => {
      requireRole(ROLES.ADMIN);
      if (!input.name?.trim() || !input.city?.trim()) throw new ServiceError("Branch name and city are required.");
      const branch = { id: crypto.randomUUID(), name: input.name.trim(), city: input.city.trim(), address: input.address?.trim() || "", phone: input.phone?.trim() || "", timezone: "Asia/Kolkata", active: true };
      getState().branches.push(branch);
      appendAudit("branch_created", "branch", branch.id);
      saveState();
      return branch;
    }),
    update: (id, patch) => respond(() => {
      requireRole(ROLES.ADMIN);
      const branch = getState().branches.find((item) => item.id === id);
      if (!branch) throw new ServiceError("Branch not found.", 404, "NOT_FOUND");
      const allowed = ["name", "city", "address", "phone", "timezone", "active"];
      const safePatch = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)));
      if (safePatch.name !== undefined && !safePatch.name.trim()) throw new ServiceError("Branch name is required.");
      if (safePatch.city !== undefined && !safePatch.city.trim()) throw new ServiceError("Branch city is required.");
      if (safePatch.active !== undefined && typeof safePatch.active !== "boolean") throw new ServiceError("Branch active status must be true or false.");
      Object.assign(branch, safePatch);
      appendAudit("branch_updated", "branch", branch.id, safePatch);
      saveState();
      return branch;
    }),
  },
  sports: {
    list: () => respond(() => getState().sports),
  },
  facilities: {
    list: (filters = {}) => respond(() => {
      const user = currentUser();
      const scope = branchScope(user);
      return getState().facilities
        .filter((facility) => !scope || scope.includes(facility.branchId))
        .filter((facility) => user.role !== ROLES.CUSTOMER || getState().branches.some((branch) => branch.id === facility.branchId && branch.active))
        .filter((facility) => !filters.branchId || facility.branchId === filters.branchId)
        .filter((facility) => !filters.sportId || facility.sportId === filters.sportId)
        .map((facility) => ({
          ...facility,
          branch: getState().branches.find((branch) => branch.id === facility.branchId),
          sport: getState().sports.find((sport) => sport.id === facility.sportId),
          maintenanceCount: getState().maintenanceBlocks.filter((block) => block.facilityId === facility.id && block.status === "scheduled").length,
        }));
    }),
    create: (input) => respond(() => {
      requireRole(ROLES.ADMIN);
      if (!input.name?.trim() || !input.branchId || !input.sportId) throw new ServiceError("Facility name, branch and sport are required.");
      const rate = Number(input.hourlyRate);
      if (!Number.isFinite(rate) || rate <= 0) throw new ServiceError("Hourly price must be greater than zero.");
      const facility = {
        id: crypto.randomUUID(),
        branchId: input.branchId,
        sportId: input.sportId,
        name: input.name.trim(),
        surface: input.surface?.trim() || "Multi-purpose surface",
        capacity: Number(input.capacity) || 4,
        hourlyRate: rate,
        currency: "INR",
        slotMinutes: 60,
        bufferMinutes: 10,
        operatingHours: { open: "06:00", close: "23:00" },
        enabled: true,
      };
      getState().facilities.push(facility);
      appendAudit("facility_created", "facility", facility.id);
      saveState();
      return facility;
    }),
    update: (id, patch) => respond(() => {
      requireRole(ROLES.ADMIN);
      const facility = getState().facilities.find((item) => item.id === id);
      if (!facility) throw new ServiceError("Facility not found.", 404, "NOT_FOUND");
      if (patch.hourlyRate !== undefined && (!Number.isFinite(Number(patch.hourlyRate)) || Number(patch.hourlyRate) <= 0)) {
        throw new ServiceError("Hourly price must be greater than zero.");
      }
      const allowed = ["name", "surface", "capacity", "hourlyRate", "enabled", "bufferMinutes", "slotMinutes", "operatingHours"];
      const safePatch = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)));
      if (safePatch.hourlyRate !== undefined) safePatch.hourlyRate = Number(safePatch.hourlyRate);
      if (safePatch.enabled !== undefined && typeof safePatch.enabled !== "boolean") throw new ServiceError("Facility enabled status must be true or false.");
      if (safePatch.capacity !== undefined && (!Number.isInteger(Number(safePatch.capacity)) || Number(safePatch.capacity) < 1)) throw new ServiceError("Capacity must be a positive whole number.");
      if (safePatch.slotMinutes !== undefined && (!Number.isInteger(Number(safePatch.slotMinutes)) || Number(safePatch.slotMinutes) < 15 || Number(safePatch.slotMinutes) > 360)) throw new ServiceError("Slot length must be between 15 and 360 minutes.");
      if (safePatch.bufferMinutes !== undefined && (!Number.isInteger(Number(safePatch.bufferMinutes)) || Number(safePatch.bufferMinutes) < 0 || Number(safePatch.bufferMinutes) > 120)) throw new ServiceError("Reset buffer must be between 0 and 120 minutes.");
      if (safePatch.operatingHours !== undefined) {
        const { open, close } = safePatch.operatingHours;
        if (!validTime(open) || !validTime(close) || toMinutes(open) >= toMinutes(close)) {
          throw new ServiceError("Facility opening time must be earlier than its closing time.");
        }
      }
      Object.assign(facility, safePatch);
      if (patch.hourlyRate !== undefined) {
        getState().pricingRules = getState().pricingRules.filter((rule) => rule.facilityId !== id);
        getState().pricingRules.push({ id: crypto.randomUUID(), facilityId: id, name: "Standard hourly rate", days: [0, 1, 2, 3, 4, 5, 6], startTime: "00:00", endTime: "23:59", multiplier: 1 });
      }
      appendAudit("facility_updated", "facility", id, patch);
      saveState();
      return facility;
    }),
  },
  availability: {
    search: (filters) => respond(() => getAvailability(filters)),
    createHold: (input) => respond(() => {
      const user = requireRole(ROLES.CUSTOMER);
      if (!input.facilityId || !input.date || !input.start) throw new ServiceError("Choose a facility, date and time to hold.");
      const facility = getState().facilities.find((item) => item.id === input.facilityId);
      if (!facility) throw new ServiceError("Choose a valid facility.", 404, "FACILITY_NOT_FOUND");
      const replacingHold = input.replaceHoldId && getState().holds.find((item) => item.id === input.replaceHoldId);
      if (input.replaceHoldId && (!replacingHold || replacingHold.userId !== user.id || new Date(replacingHold.expiresAt).getTime() <= Date.now())) {
        throw new ServiceError("Your slot hold expired. Choose an available time again.", 409, "HOLD_EXPIRED");
      }
      if (replacingHold && (replacingHold.facilityId !== input.facilityId || replacingHold.date !== input.date || replacingHold.start !== input.start)) {
        throw new ServiceError("The slot hold does not match your selected time.", 409, "HOLD_MISMATCH");
      }
      const range = getAvailableSlotRange({
        date: input.date,
        facilityId: input.facilityId,
        start: input.start,
        durationMinutes: input.durationMinutes ?? facility.slotMinutes,
        ignoreHoldId: replacingHold?.id,
      });
      const startAt = new Date(`${input.date}T${input.start}:00`);
      const endAt = new Date(`${input.date}T${range.end}:00`);
      const hold = {
        id: crypto.randomUUID(),
        facilityId: facility.id,
        branchId: facility.branchId,
        userId: user.id,
        date: input.date,
        start: input.start,
        durationMinutes: range.durationMinutes,
        amount: range.amount,
        currency: range.currency,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        expiresAt: new Date(Date.now() + AVAILABILITY_HOLD_MINUTES * 60_000).toISOString(),
      };
      if (replacingHold) getState().holds = getState().holds.filter((item) => item.id !== replacingHold.id);
      getState().holds.push(hold);
      saveState();
      return hold;
    }),
    releaseHold: (id) => respond(() => {
      const user = currentUser();
      const hold = getState().holds.find((item) => item.id === id);
      if (!hold) return { released: false };
      if (user.role !== ROLES.ADMIN && hold.userId !== user.id) {
        throw new ServiceError("This slot hold belongs to another customer.", 403, "HOLD_FORBIDDEN");
      }
      getState().holds = getState().holds.filter((item) => item.id !== id);
      saveState();
      return { released: true };
    }),
  },
  bookings: {
    list: (filters) => respond(() => listBookings(filters)),
    create: (input) => respond(() => createBooking(input)),
    createWalkIn: (input) => respond(() => {
      const user = requireRole(ROLES.STAFF, ROLES.ADMIN);
      const facility = getState().facilities.find((item) => item.id === input.facilityId);
      if (!facility) throw new ServiceError("Choose a valid facility.");
      assertBranchAccess(user, facility.branchId);
      if (!input.customerName?.trim() || !input.date || !input.start) throw new ServiceError("Customer name, date and time are required.");
      const slot = getAvailability({ date: input.date, facilityId: facility.id })[0]?.slots.find((item) => item.start === input.start);
      if (!slot) throw new ServiceError("That time is no longer available.", 409, "SLOT_UNAVAILABLE");
      const customer = {
        id: crypto.randomUUID(),
        userId: null,
        name: input.customerName.trim(),
        email: input.customerEmail?.trim() || "",
        phone: input.customerPhone?.trim() || "",
        joinedAt: localDate(),
      };
      getState().customers.push(customer);
      const created = createBookingForStaff({ facility, customer, input, slot });
      saveState();
      return { booking: created, customer };
    }),
    updateStatus: (id, status, note = "") => respond(() => {
      const user = requireRole(ROLES.STAFF, ROLES.ADMIN);
      const booking = getState().bookings.find((item) => item.id === id);
      if (!booking) throw new ServiceError("Booking not found.", 404, "NOT_FOUND");
      assertBranchAccess(user, booking.branchId);
      if ([BOOKING_STATUS.CHECKED_IN, BOOKING_STATUS.COMPLETED].includes(status)) {
        throw new ServiceError("Use the check-in or session completion action for this transition.", 409, "DEDICATED_TRANSITION_REQUIRED");
      }
      const updated = transition(booking, status, note || `Booking marked ${status}.`);
      saveState();
      return updated;
    }),
    checkIn: (id) => respond(() => {
      const user = requireRole(ROLES.STAFF, ROLES.ADMIN);
      const booking = getState().bookings.find((item) => item.id === id);
      if (!booking) throw new ServiceError("Booking not found.", 404, "NOT_FOUND");
      assertBranchAccess(user, booking.branchId);
      transition(booking, BOOKING_STATUS.CHECKED_IN, "Customer checked in; session started.");
      booking.actualStart = new Date().toISOString();
      const session = {
        id: crypto.randomUUID(),
        bookingId: booking.id,
        facilityId: booking.facilityId,
        status: "active",
        scheduledStart: booking.scheduledStart,
        scheduledEnd: booking.scheduledEnd,
        actualStart: booking.actualStart,
        actualEnd: null,
      };
      getState().sessions.push(session);
      saveState();
      return { booking, session };
    }),
  },
  customers: {
    list: (query = "") => respond(() => {
      requireRole(ROLES.ADMIN, ROLES.STAFF);
      const user = currentUser();
      const scope = branchScope(user);
      const search = query.toLowerCase();
      return getState().customers
        .filter((customer) => {
          if (!scope) return true;
          const customerBookings = getState().bookings.filter((booking) => booking.customerId === customer.id);
          return customerBookings.some((booking) => scope.includes(booking.branchId));
        })
        .filter((customer) => !search || [customer.name, customer.email, customer.phone].some((value) => value?.toLowerCase().includes(search)))
        .map((customer) => ({ ...customer, bookingCount: getState().bookings.filter((booking) => booking.customerId === customer.id).length }));
    }),
  },
  staff: {
    list: () => respond(() => {
      requireRole(ROLES.ADMIN);
      return getState().users.filter((user) => user.role === ROLES.STAFF).map((user) => ({
        ...user,
        assignments: getState().staffAssignments
          .filter((assignment) => assignment.userId === user.id)
          .map((assignment) => ({ ...assignment, branch: getState().branches.find((branch) => branch.id === assignment.branchId) })),
      }));
    }),
    create: (input) => respond(() => {
      requireRole(ROLES.ADMIN);
      const email = input.email?.trim().toLowerCase();
      if (!input.name?.trim() || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new ServiceError("A staff name and valid email address are required.");
      }
      if (getState().users.some((user) => user.email.toLowerCase() === email)) {
        throw new ServiceError("An account already uses that email address.", 409, "DUPLICATE_EMAIL");
      }
      const name = input.name.trim();
      const user = {
        id: crypto.randomUUID(),
        name,
        email,
        role: ROLES.STAFF,
        avatar: name.split(/\s+/).slice(0, 2).map((part) => part[0].toUpperCase()).join(""),
        active: true,
      };
      getState().users.push(user);
      appendAudit("staff_created", "user", user.id, { email });
      saveState();
      return user;
    }),
    update: (id, patch) => respond(() => {
      requireRole(ROLES.ADMIN);
      const user = getState().users.find((item) => item.id === id && item.role === ROLES.STAFF);
      if (!user) throw new ServiceError("Staff member not found.", 404, "NOT_FOUND");
      if (patch.active !== undefined && typeof patch.active !== "boolean") throw new ServiceError("Staff active status must be true or false.");
      if (patch.active === false && readSession()?.userId === id) throw new ServiceError("You cannot deactivate the currently signed-in demo user.");
      const safePatch = { ...(patch.active === undefined ? {} : { active: patch.active }) };
      Object.assign(user, safePatch);
      appendAudit("staff_updated", "user", user.id, safePatch);
      saveState();
      return user;
    }),
    assign: (input) => respond(() => {
      requireRole(ROLES.ADMIN);
      if (!getState().users.some((user) => user.id === input.userId && user.role === ROLES.STAFF)) throw new ServiceError("Choose a valid staff member.");
      if (!getState().branches.some((branch) => branch.id === input.branchId)) throw new ServiceError("Choose a valid branch.");
      const existing = getState().staffAssignments.find((item) => item.userId === input.userId && item.branchId === input.branchId);
      if (existing) throw new ServiceError("That staff member is already assigned to this branch.", 409, "DUPLICATE_ASSIGNMENT");
      const assignment = { id: crypto.randomUUID(), userId: input.userId, branchId: input.branchId, title: input.title?.trim() || "Operations associate" };
      getState().staffAssignments.push(assignment);
      appendAudit("staff_assigned", "staff_assignment", assignment.id, input);
      saveState();
      return assignment;
    }),
    unassign: (id) => respond(() => {
      requireRole(ROLES.ADMIN);
      const index = getState().staffAssignments.findIndex((assignment) => assignment.id === id);
      if (index < 0) throw new ServiceError("Staff assignment not found.", 404, "NOT_FOUND");
      const [assignment] = getState().staffAssignments.splice(index, 1);
      appendAudit("staff_unassigned", "staff_assignment", id, { userId: assignment.userId, branchId: assignment.branchId });
      saveState();
      return assignment;
    }),
  },
  payments: {
    list: (filters = {}) => respond(() => {
      requireRole(ROLES.ADMIN);
      return getState().payments
        .filter((payment) => !filters.status || payment.status === filters.status)
        .map((payment) => {
          const booking = getState().bookings.find((item) => item.id === payment.bookingId);
          const refundAmount = getState().refunds
            .filter((refund) => refund.paymentId === payment.id && refund.status === "succeeded")
            .reduce((sum, refund) => sum + refund.amount, 0);
          return {
            ...payment,
            refundAmount,
            refunds: getState().refunds.filter((refund) => refund.paymentId === payment.id),
            booking,
            customer: getState().customers.find((item) => item.id === booking?.customerId),
          };
        })
        .sort((a, b) => (b.paidAt || "").localeCompare(a.paidAt || ""));
    }),
    refund: (paymentId, amount, reason = "Customer request") => respond(() => {
      requireRole(ROLES.ADMIN);
      const payment = getState().payments.find((item) => item.id === paymentId);
      if (!payment || payment.status === PAYMENT_STATUS.FAILED || payment.status === PAYMENT_STATUS.PENDING) {
        throw new ServiceError("A completed payment is required before a refund.", 409, "PAYMENT_NOT_REFUNDABLE");
      }
      const refundAmount = Number(amount);
      const refundedSoFar = getState().refunds.filter((refund) => refund.paymentId === paymentId && refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
      if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundedSoFar + refundAmount > payment.amount) {
        throw new ServiceError("Refund amount must be positive and cannot exceed the remaining payment balance.");
      }
      const refund = {
        id: crypto.randomUUID(),
        paymentId,
        bookingId: payment.bookingId,
        amount: refundAmount,
        currency: payment.currency,
        reason: reason.trim() || "Customer request",
        status: "succeeded",
        provider: "mock",
        environment: "development",
        createdAt: new Date().toISOString(),
      };
      getState().refunds.push(refund);
      payment.status = refundedSoFar + refundAmount === payment.amount ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.PARTIALLY_REFUNDED;
      const booking = getState().bookings.find((item) => item.id === payment.bookingId);
      if (booking) booking.paymentStatus = payment.status;
      appendAudit("mock_refund_created", "refund", refund.id, { amount: refundAmount, environment: "development" });
      saveState();
      return refund;
    }),
  },
  sessions: {
    list: () => respond(() => {
      const user = currentUser();
      const scope = branchScope(user);
      return getState().sessions
        .filter((session) => !scope || scope.includes(getState().facilities.find((facility) => facility.id === session.facilityId)?.branchId))
        .map((session) => ({ ...session, booking: getState().bookings.find((booking) => booking.id === session.bookingId), facility: getState().facilities.find((facility) => facility.id === session.facilityId) }));
    }),
    complete: (sessionId) => respond(() => {
      const user = requireRole(ROLES.STAFF, ROLES.ADMIN);
      const session = getState().sessions.find((item) => item.id === sessionId);
      if (!session) throw new ServiceError("Session not found.", 404, "NOT_FOUND");
      const facility = getState().facilities.find((item) => item.id === session.facilityId);
      assertBranchAccess(user, facility.branchId);
      if (session.status !== "active") throw new ServiceError("Only active sessions can be completed.", 409, "INVALID_TRANSITION");
      session.status = "completed";
      session.actualEnd = new Date().toISOString();
      const booking = getState().bookings.find((item) => item.id === session.bookingId);
      booking.actualEnd = session.actualEnd;
      transition(booking, BOOKING_STATUS.COMPLETED, "Session completed by branch staff.");
      saveState();
      return { session, booking };
    }),
  },
  maintenance: {
    list: () => respond(() => {
      const user = currentUser();
      const scope = branchScope(user);
      return getState().maintenanceBlocks
        .filter((block) => !scope || scope.includes(block.branchId))
        .map((block) => ({ ...block, facility: getState().facilities.find((facility) => facility.id === block.facilityId) }));
    }),
    create: (input) => respond(() => {
      const user = requireRole(ROLES.ADMIN, ROLES.STAFF);
      const facility = getState().facilities.find((item) => item.id === input.facilityId);
      if (!facility || !input.startAt || !input.endAt || !input.reason?.trim()) throw new ServiceError("Facility, start, end and reason are required.");
      assertBranchAccess(user, facility.branchId);
      const startAt = new Date(input.startAt);
      const endAt = new Date(input.endAt);
      if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt >= endAt) throw new ServiceError("Maintenance end must be after its start.");
      const conflict = getState().bookings.some((booking) =>
        booking.facilityId === facility.id
          && ACTIVE_BOOKING_STATUSES.includes(booking.status)
          && overlaps(startAt.getTime(), endAt.getTime(), new Date(booking.scheduledStart).getTime(), new Date(booking.scheduledEnd).getTime()),
      );
      if (conflict) throw new ServiceError("This maintenance window conflicts with a confirmed or active booking.", 409, "MAINTENANCE_CONFLICT");
      const block = {
        id: crypto.randomUUID(),
        facilityId: facility.id,
        branchId: facility.branchId,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        reason: input.reason.trim(),
        status: "scheduled",
        createdBy: user.id,
        createdAt: new Date().toISOString(),
      };
      getState().maintenanceBlocks.push(block);
      appendAudit("maintenance_scheduled", "maintenance", block.id, { facilityId: facility.id });
      saveState();
      return block;
    }),
    cancel: (id) => respond(() => {
      const user = requireRole(ROLES.ADMIN, ROLES.STAFF);
      const block = getState().maintenanceBlocks.find((item) => item.id === id);
      if (!block) throw new ServiceError("Maintenance block not found.", 404, "NOT_FOUND");
      assertBranchAccess(user, block.branchId);
      block.status = "cancelled";
      appendAudit("maintenance_cancelled", "maintenance", id);
      saveState();
      return block;
    }),
  },
  notifications: {
    list: () => respond(() => getState().notifications.filter((notification) => notification.userId === currentUser().id)),
    markRead: (id) => respond(() => {
      const notification = getState().notifications.find((item) => item.id === id && item.userId === currentUser().id);
      if (!notification) throw new ServiceError("Notification not found.", 404, "NOT_FOUND");
      notification.read = true;
      saveState();
      return notification;
    }),
  },
  analytics: {
    summary: () => respond(() => {
      requireRole(ROLES.ADMIN);
      const todayBookings = getState().bookings.filter((booking) => booking.date === localDate());
      const paidToday = getState().payments.filter((payment) => payment.status === PAYMENT_STATUS.PAID && todayBookings.some((booking) => booking.id === payment.bookingId)).reduce((sum, payment) => sum + payment.amount, 0);
      const collected = getState().payments.filter((payment) => [PAYMENT_STATUS.PAID, PAYMENT_STATUS.PARTIALLY_REFUNDED, PAYMENT_STATUS.REFUNDED].includes(payment.status)).reduce((sum, payment) => sum + payment.amount, 0);
      const refunded = getState().refunds.filter((refund) => refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
      const activeFacilities = getState().facilities.filter((facility) => facility.enabled).length;
      return {
        todayBookings: todayBookings.length,
        upcomingBookings: getState().bookings.filter((booking) => ACTIVE_BOOKING_STATUSES.includes(booking.status)).length,
        completedSessions: getState().sessions.filter((session) => session.status === "completed").length,
        activeSessions: getState().sessions.filter((session) => session.status === "active").length,
        branches: getState().branches.filter((branch) => branch.active).length,
        facilities: activeFacilities,
        utilization: activeFacilities ? Math.round((todayBookings.filter((booking) => ACTIVE_BOOKING_STATUSES.includes(booking.status)).length / (activeFacilities * 12)) * 100) : 0,
        paidToday,
        collected: collected - refunded,
        weekly: [32, 45, 37, 61, 53, 78, 64].map((bookings, index) => ({ day: ["M", "T", "W", "T", "F", "S", "S"][index], bookings })),
        recentBookings: listBookings({ date: localDate() }).slice(0, 5),
      };
    }),
  },
  audit: {
    list: (filters = {}) => respond(() => {
      requireRole(ROLES.ADMIN);
      const query = filters.query?.toLowerCase();
      return getState().auditLogs
        .map((entry) => ({
          ...entry,
          actor: getState().users.find((user) => user.id === entry.actorId),
          category: "audit",
        }))
        .filter((entry) => !query || [entry.action, entry.entityType, entry.actor?.name, JSON.stringify(entry.metadata)].some((value) => value?.toLowerCase().includes(query)))
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    }),
  },
  settings: {
    get: () => respond(() => {
      requireRole(ROLES.ADMIN);
      return getState().businessSettings;
    }),
    update: (input) => respond(() => {
      requireRole(ROLES.ADMIN);
      const settings = getState().businessSettings;
      if (input.businessName !== undefined && !input.businessName.trim()) throw new ServiceError("Business name is required.");
      if (input.supportEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.supportEmail)) throw new ServiceError("Enter a valid support email.");
      if (input.currency !== undefined && !/^[A-Z]{3}$/.test(input.currency)) throw new ServiceError("Currency must be a three-letter uppercase code.");
      if (input.timezone !== undefined && !input.timezone.trim()) throw new ServiceError("Timezone is required.");
      if (input.cancellationWindowHours !== undefined && (!Number.isInteger(Number(input.cancellationWindowHours)) || Number(input.cancellationWindowHours) < 0 || Number(input.cancellationWindowHours) > 168)) {
        throw new ServiceError("The cancellation window must be between 0 and 168 hours.");
      }
      if (input.defaultBufferMinutes !== undefined && (!Number.isInteger(Number(input.defaultBufferMinutes)) || Number(input.defaultBufferMinutes) < 0 || Number(input.defaultBufferMinutes) > 120)) {
        throw new ServiceError("The default buffer must be between 0 and 120 minutes.");
      }
      const allowed = ["businessName", "supportEmail", "currency", "timezone", "cancellationWindowHours", "defaultBufferMinutes"];
      const safeInput = Object.fromEntries(Object.entries(input).filter(([key]) => allowed.includes(key)));
      Object.assign(settings, safeInput);
      appendAudit("business_settings_updated", "business_settings", "company", safeInput);
      saveState();
      return settings;
    }),
  },
};

function createBookingForStaff({ facility, customer, input, slot }) {
  const endDate = new Date(`${input.date}T${input.start}:00`);
  endDate.setMinutes(endDate.getMinutes() + facility.slotMinutes);
  const end = `${String(endDate.getHours()).padStart(2, "0")}:${String(endDate.getMinutes()).padStart(2, "0")}`;
  const booking = {
    id: crypto.randomUUID(),
    reference: makeReference(),
    customerId: customer.id,
    facilityId: facility.id,
    branchId: facility.branchId,
    sportId: facility.sportId,
    date: input.date,
    scheduledStart: `${input.date}T${input.start}:00`,
    scheduledEnd: `${input.date}T${end}:00`,
    durationMinutes: facility.slotMinutes,
    actualStart: null,
    actualEnd: null,
    status: BOOKING_STATUS.CONFIRMED,
    paymentStatus: PAYMENT_STATUS.PAID,
    amount: slot.amount,
    currency: slot.currency,
    createdAt: new Date().toISOString(),
    source: "walk_in",
  };
  getState().bookings.push(booking);
  getState().payments.push({ id: crypto.randomUUID(), bookingId: booking.id, amount: booking.amount, currency: booking.currency, status: PAYMENT_STATUS.PAID, provider: "mock", environment: "development", paidAt: new Date().toISOString() });
  appendBookingEvent(booking, "confirmed", "Walk-in booking recorded; payment is simulated.");
  appendAudit("walk_in_booking_created", "booking", booking.id, { source: "walk_in", environment: "development" });
  return booking;
}

const liveAdapter = {
  async request(method, path, body, requestOptions = {}) {
    await new Promise((resolve) => setTimeout(resolve, latency));
    const response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...requestOptions.headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new ServiceError(payload.error?.message || payload.message || "The API request failed.", response.status, payload.error?.code || "API_ERROR");
    }
    return payload;
  },
};

const paths = {
  "auth.session": ["GET", "/auth/session"],
  "auth.login": ["POST", "/auth/demo-login"],
  "auth.logout": ["POST", "/auth/logout"],
  "branches.list": ["GET", "/branches"],
  "sports.list": ["GET", "/sports"],
  "branches.create": ["POST", "/branches"],
  "facilities.list": ["GET", "/facilities"],
  "facilities.create": ["POST", "/facilities"],
  "availability.search": ["GET", "/availability"],
  "bookings.list": ["GET", "/bookings"],
  "bookings.create": ["POST", "/bookings"],
  "customers.list": ["GET", "/customers"],
  "staff.list": ["GET", "/staff"],
  "payments.list": ["GET", "/payments"],
  "sessions.list": ["GET", "/sessions"],
  "maintenance.list": ["GET", "/maintenance"],
  "notifications.list": ["GET", "/notifications"],
  "audit.list": ["GET", "/audit-logs"],
  "analytics.summary": ["GET", "/analytics/summary"],
  "settings.get": ["GET", "/settings"],
  "settings.update": ["PATCH", "/settings"],
};

function liveMethod(service, method) {
  const custom = {
    "auth.session": () => liveAdapter.request("GET", "/auth/session"),
    "auth.login": async ([input]) => {
      const path = input.role ? "/auth/demo-login" : "/auth/login";
      const payload = await liveAdapter.request("POST", path, input);
      return { ...payload, data: payload.data?.user || payload.data };
    },
    "auth.logout": () => liveAdapter.request("POST", "/auth/logout", {}),
    "branches.update": ([id, patch]) => liveAdapter.request("PATCH", `/branches/${encodeURIComponent(id)}`, patch),
    "facilities.update": ([id, patch]) => liveAdapter.request("PATCH", `/facilities/${encodeURIComponent(id)}`, patch),
    "availability.createHold": ([input]) => liveAdapter.request("POST", "/availability/holds", input),
    "availability.releaseHold": ([id]) => liveAdapter.request("DELETE", `/availability/holds/${encodeURIComponent(id)}`),
    "bookings.create": ([input]) => liveAdapter.request("POST", "/bookings", input, { headers: { "Idempotency-Key": input.holdId || crypto.randomUUID() } }),
    "bookings.createWalkIn": ([input]) => liveAdapter.request("POST", "/bookings/walk-ins", input, { headers: { "Idempotency-Key": crypto.randomUUID() } }),
    "bookings.updateStatus": ([id, status, note]) => liveAdapter.request("PATCH", `/bookings/${encodeURIComponent(id)}`, { status, note }),
    "bookings.checkIn": ([id]) => liveAdapter.request("POST", `/bookings/${encodeURIComponent(id)}/check-in`, {}),
    "staff.assign": ([input]) => liveAdapter.request("POST", "/staff/assignments", input),
    "staff.unassign": ([id]) => liveAdapter.request("DELETE", `/staff/assignments/${encodeURIComponent(id)}`),
    "staff.create": ([input]) => liveAdapter.request("POST", "/staff", input),
    "staff.update": ([id, patch]) => liveAdapter.request("PATCH", `/staff/${encodeURIComponent(id)}`, patch),
    "payments.refund": ([id, amount, reason]) => liveAdapter.request("POST", `/payments/${encodeURIComponent(id)}/refunds`, { amount, reason }, { headers: { "Idempotency-Key": crypto.randomUUID() } }),
    "sessions.complete": ([id]) => liveAdapter.request("POST", `/sessions/${encodeURIComponent(id)}/complete`, {}),
    "maintenance.cancel": ([id]) => liveAdapter.request("POST", `/maintenance/${encodeURIComponent(id)}/cancel`, {}),
    "notifications.markRead": ([id]) => liveAdapter.request("PATCH", `/notifications/${encodeURIComponent(id)}`, { read: true }),
    "settings.get": () => liveAdapter.request("GET", "/settings"),
    "settings.update": ([input]) => liveAdapter.request("PATCH", "/settings", input),
    "customers.list": ([query]) => {
      const params = new URLSearchParams(query ? { query } : {});
      return liveAdapter.request("GET", `/customers${params.size ? `?${params}` : ""}`);
    },
    "maintenance.create": ([input]) => liveAdapter.request("POST", "/maintenance", input),
  }[`${service}.${method}`];
  if (custom) return (...args) => custom(args);
  return (...args) => {
    const [verb, path] = paths[`${service}.${method}`] || ["POST", `/${service}/${method}`];
    if (verb === "GET" && args[0] && typeof args[0] === "object") {
      const query = new URLSearchParams(Object.entries(args[0]).filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => [key, String(value)]));
      return liveAdapter.request(verb, `${path}${query.size ? `?${query}` : ""}`);
    }
    if (verb === "GET") return liveAdapter.request(verb, path);
    return liveAdapter.request(verb, path, args[0]);
  };
}

const selectedAdapter = mode === "live" ? null : mockAdapter;

function service(name, methods) {
  return Object.fromEntries(methods.map((method) => [
    method,
    selectedAdapter
      ? (...args) => selectedAdapter[name][method](...args)
      : liveMethod(name, method),
  ]));
}

export const authService = service("auth", ["session", "login", "logout"]);
export const branchService = service("branches", ["list", "create", "update"]);
export const sportService = service("sports", ["list"]);
export const facilityService = service("facilities", ["list", "create", "update"]);
export const availabilityService = service("availability", ["search", "createHold", "releaseHold"]);
export const bookingService = service("bookings", ["list", "create", "createWalkIn", "updateStatus", "checkIn"]);
export const customerService = service("customers", ["list"]);
export const staffService = service("staff", ["list", "create", "update", "assign", "unassign"]);
export const paymentService = service("payments", ["list", "refund"]);
export const sessionService = service("sessions", ["list", "complete"]);
export const maintenanceService = service("maintenance", ["list", "create", "cancel"]);
export const notificationService = service("notifications", ["list", "markRead"]);
export const analyticsService = service("analytics", ["summary"]);
export const auditService = service("audit", ["list"]);
export const settingsService = service("settings", ["get", "update"]);

export function getApiMode() {
  return mode;
}
