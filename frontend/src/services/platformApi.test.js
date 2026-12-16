import assert from "node:assert/strict";
import test from "node:test";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

globalThis.localStorage = new MemoryStorage();

const {
  analyticsService,
  authService,
  availabilityService,
  branchService,
  bookingService,
  facilityService,
  maintenanceService,
  paymentService,
  sessionService,
  ServiceError,
} = await import("./platformApi.js");
const { localDate, ROLES } = await import("../domain/business.js");
const { createInitialState } = await import("../data/mockData.js");

test("customer booking, branch operations, price snapshots and mock refunds stay consistent", async () => {
  const tomorrow = localDate(1);
  const maintenanceAvailability = await availabilityService.search({ facilityId: "fac-tennis-02", date: tomorrow });
  const tennisSlots = maintenanceAvailability.data[0].slots.map((slot) => slot.start);
  assert.equal(tennisSlots.includes("08:00"), false, "scheduled maintenance should block court slots");
  assert.equal(tennisSlots.includes("10:00"), true, "availability should resume after maintenance");

  await authService.login({ role: ROLES.CUSTOMER });
  const footballSlots = await availabilityService.search({ facilityId: "fac-turf-01", date: tomorrow });
  const expiringSlot = footballSlots.data[0].slots.find((item) => item.start === "07:00");
  assert.ok(expiringSlot);
  const expiringHold = await availabilityService.createHold({ facilityId: "fac-turf-01", date: tomorrow, start: expiringSlot.start });
  const expiredAt = new Date(Date.now() - 1_000).toISOString();
  expiringHold.data.expiresAt = expiredAt;
  const storedState = JSON.parse(localStorage.getItem("playfield.mock-business.v1"));
  storedState.holds.find((item) => item.id === expiringHold.data.id).expiresAt = expiredAt;
  localStorage.setItem("playfield.mock-business.v1", JSON.stringify(storedState));
  const afterExpiry = await availabilityService.search({ facilityId: "fac-turf-01", date: tomorrow });
  assert.ok(afterExpiry.data[0].slots.some((item) => item.start === expiringSlot.start), `expired holds should not block a slot: ${afterExpiry.data[0].slots.map((item) => item.start).join(", ")}`);
  const slots = footballSlots.data[0].slots;
  const slotIndex = slots.findIndex((item, index) => index < slots.length - 1 && item.end === slots[index + 1].start);
  assert.notEqual(slotIndex, -1, "fixture should expose at least two consecutive slots");
  const slot = slots[slotIndex];
  const nextSlot = slots[slotIndex + 1];
  assert.ok(slot);
  const conflictingHold = await availabilityService.createHold({ facilityId: "fac-turf-01", date: tomorrow, start: nextSlot.start });
  await assert.rejects(
    availabilityService.createHold({ facilityId: "fac-turf-01", date: tomorrow, start: slot.start, durationMinutes: 120 }),
    (error) => error instanceof ServiceError && error.code === "SLOT_UNAVAILABLE",
  );
  await availabilityService.releaseHold(conflictingHold.data.id);
  await assert.rejects(
    availabilityService.createHold({ facilityId: "fac-turf-01", date: tomorrow, start: slot.start, durationMinutes: 240 }),
    (error) => error instanceof ServiceError && error.code === "INVALID_DURATION",
  );
  const initialHold = await availabilityService.createHold({ facilityId: "fac-turf-01", date: tomorrow, start: slot.start });
  const hold = await availabilityService.createHold({
    facilityId: "fac-turf-01",
    date: tomorrow,
    start: slot.start,
    durationMinutes: 120,
    replaceHoldId: initialHold.data.id,
  });
  assert.equal(hold.data.durationMinutes, 120);
  assert.equal(hold.data.amount, slot.amount * 2);
  const heldAvailability = await availabilityService.search({ facilityId: "fac-turf-01", date: tomorrow });
  assert.equal(heldAvailability.data[0].slots.some((item) => item.start === slot.start), false);
  assert.equal(heldAvailability.data[0].slots.some((item) => item.start === nextSlot.start), false);
  const created = await bookingService.create({
    facilityId: "fac-turf-01",
    date: tomorrow,
    start: slot.start,
    durationMinutes: 120,
    holdId: hold.data.id,
    customerName: "Priya Menon",
    customerEmail: "priya.menon@example.test",
  });
  assert.equal(created.data.booking.status, "confirmed");
  assert.equal(created.data.booking.paymentStatus, "paid");
  assert.equal(created.data.booking.durationMinutes, 120);
  assert.equal(created.data.booking.scheduledEnd.slice(11, 16), nextSlot.end);
  assert.equal(created.data.booking.amount, slot.amount * 2);
  assert.equal(created.data.payment.amount, slot.amount * 2);
  assert.equal(created.data.payment.provider, "mock");
  assert.equal(created.data.payment.environment, "development");
  await assert.rejects(
    bookingService.create({ facilityId: "fac-turf-01", date: tomorrow, start: slot.start }),
    (error) => error instanceof ServiceError && error.code === "SLOT_UNAVAILABLE",
  );
  await assert.rejects(
    bookingService.updateStatus(created.data.booking.id, "cancelled"),
    (error) => error instanceof ServiceError && error.code === "FORBIDDEN",
  );

  await authService.login({ role: ROLES.STAFF });
  const staffFacilities = await facilityService.list();
  assert.equal(staffFacilities.data.some((facility) => facility.branchId === "br-indiranagar"), false, "staff must not see facilities outside assigned branches");
  const staffSchedule = await bookingService.list({ date: tomorrow });
  const visibleBooking = staffSchedule.data.find((item) => item.id === created.data.booking.id);
  assert.ok(visibleBooking, "assigned branch staff should see the customer's new booking");
  assert.equal(visibleBooking.customer.name, "Priya Menon");
  const checkedIn = await bookingService.checkIn(visibleBooking.id);
  assert.equal(checkedIn.data.booking.status, "checked_in");
  assert.ok(checkedIn.data.booking.actualStart);
  assert.notEqual(checkedIn.data.booking.actualStart, checkedIn.data.booking.scheduledStart);
  await assert.rejects(
    bookingService.updateStatus(visibleBooking.id, "completed"),
    (error) => error instanceof ServiceError && error.code === "DEDICATED_TRANSITION_REQUIRED",
  );
  const activeSessions = await sessionService.list();
  const session = activeSessions.data.find((item) => item.bookingId === visibleBooking.id);
  assert.equal(session.status, "active");
  await sessionService.complete(session.id);
  const completed = (await bookingService.list()).data.find((item) => item.id === visibleBooking.id);
  assert.equal(completed.status, "completed");
  assert.ok(completed.actualEnd);
  const reopenedSlot = await availabilityService.search({ facilityId: "fac-turf-01", date: tomorrow });
  assert.ok(reopenedSlot.data[0].slots.some((item) => item.start === "06:00"));

  await authService.login({ role: ROLES.ADMIN });
  await branchService.update("br-indiranagar", { active: false });
  assert.equal((await availabilityService.search({ facilityId: "fac-tennis-02", date: tomorrow })).data.length, 0, "inactive branches must not expose bookable availability");
  await branchService.update("br-indiranagar", { active: true });
  await assert.rejects(
    maintenanceService.create({ facilityId: "fac-tennis-02", startAt: `${tomorrow}T17:30`, endAt: `${tomorrow}T18:30`, reason: "Inspection" }),
    (error) => error instanceof ServiceError && error.code === "MAINTENANCE_CONFLICT",
  );
  await facilityService.update("fac-turf-01", { hourlyRate: 2500 });
  await assert.rejects(
    facilityService.update("fac-turf-01", { operatingHours: { open: "23:00", close: "06:00" } }),
    (error) => error instanceof ServiceError && error.status === 400,
  );
  const newPrice = await availabilityService.search({ facilityId: "fac-turf-01", date: tomorrow });
  assert.equal(newPrice.data[0].slots.find((item) => item.start === "07:00").amount, 2500);
  const frozenBooking = (await bookingService.list()).data.find((item) => item.id === visibleBooking.id);
  assert.equal(frozenBooking.amount, slot.amount * 2, "a historical confirmed booking keeps its quoted price");

  const payment = (await paymentService.list()).data.find((item) => item.bookingId === visibleBooking.id);
  await assert.rejects(
    paymentService.refund(payment.id, payment.amount + 1, "Exceeds refundable balance"),
    (error) => error instanceof ServiceError,
  );
  const refund = await paymentService.refund(payment.id, payment.amount, "Prototype refund test");
  assert.equal(refund.data.environment, "development");
  const refunded = (await bookingService.list()).data.find((item) => item.id === visibleBooking.id);
  assert.equal(refunded.status, "completed", "refunds do not change booking state");
  assert.equal(refunded.paymentStatus, "refunded");
  assert.equal((await analyticsService.summary()).data.completedSessions, 1);
});

test("legacy persisted state is upgraded with missing business settings", async () => {
  const legacyState = createInitialState();
  delete legacyState.businessSettings;
  localStorage.clear();
  localStorage.setItem("playfield.mock-business.v1", JSON.stringify(legacyState));
  localStorage.setItem("playfield.demo-session.v1", JSON.stringify({ userId: "usr-admin", role: ROLES.ADMIN }));

  const { settingsService: legacySettingsService } = await import("./platformApi.js?legacy-settings-test");
  const response = await legacySettingsService.get();

  assert.equal(response.data.businessName, "Playfield Sports");
  assert.equal(response.data.timezone, "Asia/Kolkata");
  assert.deepEqual(
    JSON.parse(localStorage.getItem("playfield.mock-business.v1")).businessSettings,
    response.data,
  );
});
