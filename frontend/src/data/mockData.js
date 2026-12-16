import { localDate, ROLES } from "../domain/business.js";

const now = new Date();
const today = localDate();
const tomorrow = localDate(1);
const yesterday = localDate(-1);
const isoAt = (date, time) => `${date}T${time}:00`;
const currentHour = String(now.getHours()).padStart(2, "0");
const currentMinute = String(now.getMinutes()).padStart(2, "0");
const activeStart = new Date(now.getTime() - 25 * 60 * 1000).toISOString();

export const initialState = {
  roles: [
    { id: ROLES.ADMIN, name: "Administrator", permissions: ["company:manage", "branches:manage", "bookings:manage", "finance:manage", "analytics:read"] },
    { id: ROLES.STAFF, name: "Branch staff", permissions: ["branch:read", "bookings:operate", "sessions:manage", "maintenance:create"] },
    { id: ROLES.CUSTOMER, name: "Customer", permissions: ["facilities:read", "bookings:create", "bookings:read:own"] },
  ],
  users: [
    { id: "usr-admin", name: "Aarav Mehta", email: "aarav@playfield.test", role: ROLES.ADMIN, avatar: "AM", active: true },
    { id: "usr-staff-1", name: "Nisha Rao", email: "nisha@playfield.test", role: ROLES.STAFF, avatar: "NR", active: true },
    { id: "usr-staff-2", name: "Kabir Shah", email: "kabir@playfield.test", role: ROLES.STAFF, avatar: "KS", active: true },
    { id: "usr-customer-1", name: "Priya Menon", email: "priya.menon@example.test", role: ROLES.CUSTOMER, avatar: "PM", active: true },
    { id: "usr-customer-2", name: "Rohan Kapoor", email: "rohan.kapoor@example.test", role: ROLES.CUSTOMER, avatar: "RK", active: true },
    { id: "usr-customer-3", name: "Ananya Iyer", email: "ananya.iyer@example.test", role: ROLES.CUSTOMER, avatar: "AI", active: true },
  ],
  branches: [
    { id: "br-koramangala", name: "Koramangala Sports Hub", city: "Bengaluru", address: "80 Feet Road, Koramangala, Bengaluru", phone: "+91 80 4102 1700", timezone: "Asia/Kolkata", active: true },
    { id: "br-indiranagar", name: "Indiranagar Arena", city: "Bengaluru", address: "100 Feet Road, Indiranagar, Bengaluru", phone: "+91 80 4102 1800", timezone: "Asia/Kolkata", active: true },
    { id: "br-hsr", name: "HSR Playgrounds", city: "Bengaluru", address: "27th Main, Sector 2, HSR Layout", phone: "+91 80 4102 1900", timezone: "Asia/Kolkata", active: true },
  ],
  sports: [
    { id: "football", name: "Football", icon: "⚽", accent: "lime" },
    { id: "cricket", name: "Cricket", icon: "🏏", accent: "amber" },
    { id: "tennis", name: "Tennis", icon: "🎾", accent: "blue" },
    { id: "badminton", name: "Badminton", icon: "🏸", accent: "rose" },
  ],
  facilities: [
    { id: "fac-turf-01", branchId: "br-koramangala", name: "The Foundry · Pitch 01", sportId: "football", surface: "FIFA-grade artificial grass", capacity: 14, hourlyRate: 2200, currency: "INR", slotMinutes: 60, bufferMinutes: 15, operatingHours: { open: "06:00", close: "23:00" }, enabled: true },
    { id: "fac-cricket-01", branchId: "br-koramangala", name: "The Nets · Lane 01", sportId: "cricket", surface: "Premium turf wicket", capacity: 8, hourlyRate: 1500, currency: "INR", slotMinutes: 60, bufferMinutes: 10, operatingHours: { open: "06:00", close: "23:00" }, enabled: true },
    { id: "fac-tennis-01", branchId: "br-indiranagar", name: "Baseline · Court 01", sportId: "tennis", surface: "Outdoor hard court", capacity: 4, hourlyRate: 1200, currency: "INR", slotMinutes: 60, bufferMinutes: 10, operatingHours: { open: "06:00", close: "22:00" }, enabled: true },
    { id: "fac-tennis-02", branchId: "br-indiranagar", name: "Baseline · Court 02", sportId: "tennis", surface: "Outdoor hard court", capacity: 4, hourlyRate: 1200, currency: "INR", slotMinutes: 60, bufferMinutes: 10, operatingHours: { open: "06:00", close: "22:00" }, enabled: true },
    { id: "fac-badminton-01", branchId: "br-hsr", name: "The Shuttle · Court 01", sportId: "badminton", surface: "Indoor maple flooring", capacity: 4, hourlyRate: 700, currency: "INR", slotMinutes: 60, bufferMinutes: 10, operatingHours: { open: "06:00", close: "23:00" }, enabled: true },
  ],
  pricingRules: [
    { id: "price-weekday-evening", name: "Weekday evenings", facilityId: "fac-turf-01", days: [1, 2, 3, 4, 5], startTime: "18:00", endTime: "22:00", multiplier: 1.15 },
    { id: "price-weekend", name: "Weekend peak", facilityId: "fac-turf-01", days: [0, 6], startTime: "09:00", endTime: "22:00", multiplier: 1.2 },
  ],
  customers: [
    { id: "cus-priya", userId: "usr-customer-1", name: "Priya Menon", email: "priya.menon@example.test", phone: "+91 98450 23110", joinedAt: yesterday },
    { id: "cus-rohan", userId: "usr-customer-2", name: "Rohan Kapoor", email: "rohan.kapoor@example.test", phone: "+91 99002 40818", joinedAt: localDate(-18) },
    { id: "cus-ananya", userId: "usr-customer-3", name: "Ananya Iyer", email: "ananya.iyer@example.test", phone: "+91 97408 11662", joinedAt: localDate(-46) },
  ],
  bookings: [
    { id: "bk-2601", reference: "PF-2601", customerId: "cus-priya", facilityId: "fac-turf-01", branchId: "br-koramangala", sportId: "football", date: today, scheduledStart: isoAt(today, "18:00"), scheduledEnd: isoAt(today, "19:00"), durationMinutes: 60, actualStart: null, actualEnd: null, status: "confirmed", paymentStatus: "paid", amount: 2200, currency: "INR", createdAt: isoAt(today, "09:15"), source: "online" },
    { id: "bk-2602", reference: "PF-2602", customerId: "cus-rohan", facilityId: "fac-cricket-01", branchId: "br-koramangala", sportId: "cricket", date: today, scheduledStart: isoAt(today, "16:00"), scheduledEnd: isoAt(today, "17:00"), durationMinutes: 60, actualStart: null, actualEnd: null, status: "confirmed", paymentStatus: "paid", amount: 1500, currency: "INR", createdAt: isoAt(today, "10:22"), source: "online" },
    { id: "bk-2603", reference: "PF-2603", customerId: "cus-ananya", facilityId: "fac-tennis-01", branchId: "br-indiranagar", sportId: "tennis", date: today, scheduledStart: isoAt(today, "14:00"), scheduledEnd: isoAt(today, "15:00"), durationMinutes: 60, actualStart: activeStart, actualEnd: null, status: "checked_in", paymentStatus: "paid", amount: 1200, currency: "INR", createdAt: isoAt(today, "08:40"), source: "online" },
    { id: "bk-2604", reference: "PF-2604", customerId: "cus-priya", facilityId: "fac-badminton-01", branchId: "br-hsr", sportId: "badminton", date: yesterday, scheduledStart: isoAt(yesterday, "19:00"), scheduledEnd: isoAt(yesterday, "20:00"), durationMinutes: 60, actualStart: isoAt(yesterday, "19:04"), actualEnd: isoAt(yesterday, "20:01"), status: "completed", paymentStatus: "paid", amount: 700, currency: "INR", createdAt: isoAt(yesterday, "12:02"), source: "online" },
    { id: "bk-2605", reference: "PF-2605", customerId: "cus-rohan", facilityId: "fac-tennis-02", branchId: "br-indiranagar", sportId: "tennis", date: tomorrow, scheduledStart: isoAt(tomorrow, "18:00"), scheduledEnd: isoAt(tomorrow, "19:00"), durationMinutes: 60, actualStart: null, actualEnd: null, status: "confirmed", paymentStatus: "paid", amount: 1200, currency: "INR", createdAt: isoAt(today, "11:05"), source: "online" },
    { id: "bk-2606", reference: "PF-2606", customerId: "cus-ananya", facilityId: "fac-turf-01", branchId: "br-koramangala", sportId: "football", date: tomorrow, scheduledStart: isoAt(tomorrow, "20:00"), scheduledEnd: isoAt(tomorrow, "21:00"), durationMinutes: 60, actualStart: null, actualEnd: null, status: "confirmed", paymentStatus: "paid", amount: 2200, currency: "INR", createdAt: isoAt(today, "11:42"), source: "online" },
  ],
  bookingEvents: [
    { id: "evt-1", bookingId: "bk-2601", type: "confirmed", actorId: "usr-customer-1", occurredAt: isoAt(today, "09:15"), note: "Online booking confirmed." },
    { id: "evt-2", bookingId: "bk-2602", type: "confirmed", actorId: "usr-customer-2", occurredAt: isoAt(today, "10:22"), note: "Online booking confirmed." },
    { id: "evt-3", bookingId: "bk-2603", type: "checked_in", actorId: "usr-staff-2", occurredAt: activeStart, note: "Customer checked in at the desk." },
  ],
  payments: [
    { id: "pay-2601", bookingId: "bk-2601", amount: 2200, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(today, "09:15") },
    { id: "pay-2602", bookingId: "bk-2602", amount: 1500, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(today, "10:22") },
    { id: "pay-2603", bookingId: "bk-2603", amount: 1200, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(today, "08:40") },
    { id: "pay-2604", bookingId: "bk-2604", amount: 700, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(yesterday, "12:02") },
    { id: "pay-2605", bookingId: "bk-2605", amount: 1200, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(today, "11:05") },
    { id: "pay-2606", bookingId: "bk-2606", amount: 2200, currency: "INR", status: "paid", provider: "mock", environment: "development", paidAt: isoAt(today, "11:42") },
  ],
  refunds: [],
  sessions: [
    { id: "ses-01", bookingId: "bk-2603", facilityId: "fac-tennis-01", status: "active", scheduledStart: isoAt(today, "14:00"), scheduledEnd: isoAt(today, "15:00"), actualStart: activeStart, actualEnd: null },
  ],
  staffAssignments: [
    { id: "asg-1", userId: "usr-staff-1", branchId: "br-koramangala", title: "Branch lead" },
    { id: "asg-2", userId: "usr-staff-1", branchId: "br-hsr", title: "Operations associate" },
    { id: "asg-3", userId: "usr-staff-2", branchId: "br-indiranagar", title: "Branch lead" },
  ],
  notifications: [
    { id: "ntf-1", userId: "usr-admin", title: "Today is looking busy", body: "14 sessions are scheduled across your branches.", createdAt: new Date().toISOString(), read: false },
    { id: "ntf-2", userId: "usr-staff-1", title: "New online booking", body: "Priya Menon booked Pitch 01 for 6:00 PM.", createdAt: new Date().toISOString(), read: false },
    { id: "ntf-3", userId: "usr-customer-1", title: "Booking confirmed", body: "Your session at The Foundry is confirmed.", createdAt: new Date().toISOString(), read: false },
  ],
  businessSettings: {
    businessName: "Playfield Sports",
    supportEmail: "hello@playfield.test",
    currency: "INR",
    timezone: "Asia/Kolkata",
    cancellationWindowHours: 12,
    defaultBufferMinutes: 10,
  },
  auditLogs: [
    { id: "aud-1", actorId: "usr-admin", action: "mock_data_initialized", entityType: "system", entityId: "seed", occurredAt: new Date().toISOString(), metadata: { environment: "development" } },
  ],
  holds: [],
  maintenanceBlocks: [
    { id: "mnt-01", facilityId: "fac-tennis-02", branchId: "br-indiranagar", startAt: isoAt(tomorrow, "08:00"), endAt: isoAt(tomorrow, "10:00"), reason: "Court resurfacing", status: "scheduled", createdBy: "usr-admin", createdAt: new Date().toISOString() },
  ],
};

export function createInitialState() {
  return structuredClone(initialState);
}
