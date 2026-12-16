import secrets
import uuid
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models.playfield import (
    AuditLog,
    Booking,
    BookingEvent,
    BookingSession,
    Branch,
    BusinessSetting,
    Customer,
    Facility,
    MaintenanceBlock,
    Notification,
    Payment,
    PricingRule,
    Sport,
    StaffAssignment,
)
from app.models.user import User, UserRole, UserStatus

DEMO_NAMESPACE = uuid.UUID("196ce789-0353-4f98-b37e-ef3d59f043ef")
BUSINESS_TIMEZONE = ZoneInfo("Asia/Kolkata")


def demo_id(kind: str, fixture_id: str) -> uuid.UUID:
    return uuid.uuid5(DEMO_NAMESPACE, f"{kind}:{fixture_id}")


def local_datetime(day: date, clock: str) -> datetime:
    return datetime.combine(day, time.fromisoformat(clock), tzinfo=BUSINESS_TIMEZONE)


def _insert_if_missing(db: Session, model: type, row_id: uuid.UUID | str, **values: object) -> None:
    if db.get(model, row_id) is None:
        db.add(model(id=row_id, **values))


def seed_demo_data(db: Session, demo_password: str | None = None) -> dict[str, int]:
    if db.scalar(select(User.id).limit(1)) is not None:
        raise ValueError("Demo seed requires an empty users table; refusing to modify existing data.")

    today = datetime.now(BUSINESS_TIMEZONE).date()
    yesterday = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    active_start = datetime.now(BUSINESS_TIMEZONE) - timedelta(minutes=25)
    password_hash = hash_password(demo_password or secrets.token_urlsafe(32))

    user_rows = [
        ("usr-admin", "Aarav Mehta", "aarav@playfield.test", UserRole.ADMIN, "AM"),
        ("usr-staff-1", "Nisha Rao", "nisha@playfield.test", UserRole.STAFF, "NR"),
        ("usr-staff-2", "Kabir Shah", "kabir@playfield.test", UserRole.STAFF, "KS"),
        ("usr-customer-1", "Priya Menon", "priya.menon@example.test", UserRole.CUSTOMER, "PM"),
        ("usr-customer-2", "Rohan Kapoor", "rohan.kapoor@example.test", UserRole.CUSTOMER, "RK"),
        ("usr-customer-3", "Ananya Iyer", "ananya.iyer@example.test", UserRole.CUSTOMER, "AI"),
    ]
    for fixture_id, name, email, role, avatar in user_rows:
        _insert_if_missing(
            db,
            User,
            demo_id("user", fixture_id),
            name=name,
            email=email,
            phone=None,
            avatar=avatar,
            password_hash=password_hash,
            role=role,
            status=UserStatus.ACTIVE,
        )
    # Persist users before seeding rows that reference them. These models use
    # explicit foreign keys but intentionally avoid ORM relationships.
    db.flush()

    branch_rows = [
        ("br-koramangala", "Koramangala Sports Hub", "80 Feet Road, Koramangala, Bengaluru", "+91 80 4102 1700"),
        ("br-indiranagar", "Indiranagar Arena", "100 Feet Road, Indiranagar, Bengaluru", "+91 80 4102 1800"),
        ("br-hsr", "HSR Playgrounds", "27th Main, Sector 2, HSR Layout", "+91 80 4102 1900"),
    ]
    for fixture_id, name, address, phone in branch_rows:
        _insert_if_missing(
            db,
            Branch,
            demo_id("branch", fixture_id),
            name=name,
            city="Bengaluru",
            address=address,
            phone=phone,
            timezone="Asia/Kolkata",
            active=True,
        )
    db.flush()

    sport_rows = [
        ("football", "Football", "⚽", "lime"),
        ("cricket", "Cricket", "🏏", "amber"),
        ("tennis", "Tennis", "🎾", "blue"),
        ("badminton", "Badminton", "🏸", "rose"),
    ]
    for fixture_id, name, icon, accent in sport_rows:
        _insert_if_missing(db, Sport, demo_id("sport", fixture_id), name=name, icon=icon, accent=accent, active=True)
    db.flush()

    facility_rows = [
        ("fac-turf-01", "br-koramangala", "football", "The Foundry · Pitch 01", "FIFA-grade artificial grass", 14, 2200, 15, "23:00"),
        ("fac-cricket-01", "br-koramangala", "cricket", "The Nets · Lane 01", "Premium turf wicket", 8, 1500, 10, "23:00"),
        ("fac-tennis-01", "br-indiranagar", "tennis", "Baseline · Court 01", "Outdoor hard court", 4, 1200, 10, "22:00"),
        ("fac-tennis-02", "br-indiranagar", "tennis", "Baseline · Court 02", "Outdoor hard court", 4, 1200, 10, "22:00"),
        ("fac-badminton-01", "br-hsr", "badminton", "The Shuttle · Court 01", "Indoor maple flooring", 4, 700, 10, "23:00"),
    ]
    for fixture_id, branch_id, sport_id, name, surface, capacity, rate, buffer, close in facility_rows:
        _insert_if_missing(
            db,
            Facility,
            demo_id("facility", fixture_id),
            branch_id=demo_id("branch", branch_id),
            sport_id=demo_id("sport", sport_id),
            name=name,
            surface=surface,
            capacity=capacity,
            hourly_rate=Decimal(rate),
            currency="INR",
            slot_minutes=60,
            buffer_minutes=buffer,
            operating_hours={"open": "06:00", "close": close},
            enabled=True,
        )
    db.flush()

    pricing_rows = [
        ("price-weekday-evening", "fac-turf-01", "Weekday evenings", [1, 2, 3, 4, 5], "18:00", "22:00", "1.15"),
        ("price-weekend", "fac-turf-01", "Weekend peak", [0, 6], "09:00", "22:00", "1.20"),
    ]
    for fixture_id, facility_id, name, days, start, end, multiplier in pricing_rows:
        _insert_if_missing(
            db,
            PricingRule,
            demo_id("pricing", fixture_id),
            facility_id=demo_id("facility", facility_id),
            name=name,
            days=days,
            start_time=start,
            end_time=end,
            multiplier=Decimal(multiplier),
        )

    customer_rows = [
        ("cus-priya", "usr-customer-1", "Priya Menon", "priya.menon@example.test", "+91 98450 23110", yesterday),
        ("cus-rohan", "usr-customer-2", "Rohan Kapoor", "rohan.kapoor@example.test", "+91 99002 40818", today - timedelta(days=18)),
        ("cus-ananya", "usr-customer-3", "Ananya Iyer", "ananya.iyer@example.test", "+91 97408 11662", today - timedelta(days=46)),
    ]
    for fixture_id, user_id, name, email, phone, joined_at in customer_rows:
        _insert_if_missing(
            db,
            Customer,
            demo_id("customer", fixture_id),
            user_id=demo_id("user", user_id),
            name=name,
            email=email,
            phone=phone,
            joined_at=joined_at,
        )
    db.flush()

    booking_rows = [
        ("bk-2601", "cus-priya", "fac-turf-01", "br-koramangala", "football", 0, "18:00", "19:00", None, None, "confirmed", "paid", 2200, "09:15", "online"),
        ("bk-2602", "cus-rohan", "fac-cricket-01", "br-koramangala", "cricket", 0, "16:00", "17:00", None, None, "confirmed", "paid", 1500, "10:22", "online"),
        ("bk-2603", "cus-ananya", "fac-tennis-01", "br-indiranagar", "tennis", 0, "14:00", "15:00", active_start, None, "checked_in", "paid", 1200, "08:40", "online"),
        ("bk-2604", "cus-priya", "fac-badminton-01", "br-hsr", "badminton", -1, "19:00", "20:00", local_datetime(yesterday, "19:04"), local_datetime(yesterday, "20:01"), "completed", "paid", 700, "12:02", "online"),
        ("bk-2605", "cus-rohan", "fac-tennis-02", "br-indiranagar", "tennis", 1, "18:00", "19:00", None, None, "confirmed", "paid", 1200, "11:05", "online"),
        ("bk-2606", "cus-ananya", "fac-turf-01", "br-koramangala", "football", 1, "20:00", "21:00", None, None, "confirmed", "paid", 2200, "11:42", "online"),
    ]
    for fixture_id, customer_id, facility_id, branch_id, sport_id, day_offset, start, end, actual_start, actual_end, status, payment_status, amount, created_clock, source in booking_rows:
        booking_day = today + timedelta(days=day_offset)
        _insert_if_missing(
            db,
            Booking,
            demo_id("booking", fixture_id),
            reference=fixture_id.replace("bk-", "PF-"),
            customer_id=demo_id("customer", customer_id),
            facility_id=demo_id("facility", facility_id),
            branch_id=demo_id("branch", branch_id),
            sport_id=demo_id("sport", sport_id),
            date=booking_day,
            scheduled_start=local_datetime(booking_day, start),
            scheduled_end=local_datetime(booking_day, end),
            actual_start=actual_start,
            actual_end=actual_end,
            status=status,
            payment_status=payment_status,
            amount=int(amount),
            currency="INR",
            created_at=local_datetime(today, created_clock),
            source=source,
            idempotency_key=f"demo-seed:{fixture_id}",
        )
    db.flush()

    event_rows = [
        ("evt-1", "bk-2601", "confirmed", "usr-customer-1", local_datetime(today, "09:15"), "Online booking confirmed."),
        ("evt-2", "bk-2602", "confirmed", "usr-customer-2", local_datetime(today, "10:22"), "Online booking confirmed."),
        ("evt-3", "bk-2603", "checked_in", "usr-staff-2", active_start, "Customer checked in at the desk."),
    ]
    for fixture_id, booking_id, event_type, actor_id, occurred_at, note in event_rows:
        _insert_if_missing(
            db,
            BookingEvent,
            demo_id("booking-event", fixture_id),
            booking_id=demo_id("booking", booking_id),
            type=event_type,
            actor_id=demo_id("user", actor_id),
            occurred_at=occurred_at,
            note=note,
        )

    payment_rows = [
        ("pay-2601", "bk-2601", 2200, "09:15"),
        ("pay-2602", "bk-2602", 1500, "10:22"),
        ("pay-2603", "bk-2603", 1200, "08:40"),
        ("pay-2604", "bk-2604", 700, "12:02"),
        ("pay-2605", "bk-2605", 1200, "11:05"),
        ("pay-2606", "bk-2606", 2200, "11:42"),
    ]
    for fixture_id, booking_id, amount, paid_clock in payment_rows:
        paid_day = yesterday if booking_id == "bk-2604" else today
        _insert_if_missing(
            db,
            Payment,
            demo_id("payment", fixture_id),
            booking_id=demo_id("booking", booking_id),
            amount=int(amount),
            currency="INR",
            status="paid",
            provider="mock",
            environment="development",
            paid_at=local_datetime(paid_day, paid_clock),
            idempotency_key=f"demo-seed:{fixture_id}",
        )

    session_id = demo_id("session", "ses-01")
    _insert_if_missing(
        db,
        BookingSession,
        session_id,
        booking_id=demo_id("booking", "bk-2603"),
        facility_id=demo_id("facility", "fac-tennis-01"),
        status="active",
        scheduled_start=local_datetime(today, "14:00"),
        scheduled_end=local_datetime(today, "15:00"),
        actual_start=active_start,
        actual_end=None,
    )

    assignment_rows = [
        ("asg-1", "usr-staff-1", "br-koramangala", "Branch lead"),
        ("asg-2", "usr-staff-1", "br-hsr", "Operations associate"),
        ("asg-3", "usr-staff-2", "br-indiranagar", "Branch lead"),
    ]
    for fixture_id, user_id, branch_id, title in assignment_rows:
        _insert_if_missing(
            db,
            StaffAssignment,
            demo_id("assignment", fixture_id),
            user_id=demo_id("user", user_id),
            branch_id=demo_id("branch", branch_id),
            title=title,
        )

    notification_rows = [
        ("ntf-1", "usr-admin", "Today is looking busy", "14 sessions are scheduled across your branches."),
        ("ntf-2", "usr-staff-1", "New online booking", "Priya Menon booked Pitch 01 for 6:00 PM."),
        ("ntf-3", "usr-customer-1", "Booking confirmed", "Your session at The Foundry is confirmed."),
    ]
    for fixture_id, user_id, title, body in notification_rows:
        _insert_if_missing(
            db,
            Notification,
            demo_id("notification", fixture_id),
            user_id=demo_id("user", user_id),
            title=title,
            body=body,
            created_at=datetime.now(BUSINESS_TIMEZONE),
            read=False,
        )

    _insert_if_missing(
        db,
        BusinessSetting,
        "company",
        business_name="Playfield Sports",
        support_email="hello@playfield.test",
        currency="INR",
        timezone="Asia/Kolkata",
        cancellation_window_hours=12,
        default_buffer_minutes=10,
    )
    _insert_if_missing(
        db,
        AuditLog,
        demo_id("audit", "aud-1"),
        actor_id=demo_id("user", "usr-admin"),
        action="mock_data_initialized",
        entity_type="system",
        entity_id="seed",
        occurred_at=datetime.now(BUSINESS_TIMEZONE),
        metadata_json={"environment": "development"},
    )
    _insert_if_missing(
        db,
        MaintenanceBlock,
        demo_id("maintenance", "mnt-01"),
        facility_id=demo_id("facility", "fac-tennis-02"),
        branch_id=demo_id("branch", "br-indiranagar"),
        start_at=local_datetime(tomorrow, "08:00"),
        end_at=local_datetime(tomorrow, "10:00"),
        reason="Court resurfacing",
        status="scheduled",
        created_by=demo_id("user", "usr-admin"),
        created_at=datetime.now(BUSINESS_TIMEZONE),
    )

    db.flush()
    return {
        "users": len(user_rows),
        "branches": len(branch_rows),
        "sports": len(sport_rows),
        "facilities": len(facility_rows),
        "bookings": len(booking_rows),
        "payments": len(payment_rows),
    }


def main() -> None:
    password = (
        settings.playfield_demo_password.get_secret_value()
        if settings.playfield_demo_password is not None
        else None
    )
    with SessionLocal.begin() as db:
        counts = seed_demo_data(db, password)
    print(f"Inserted Playfield demo data: {counts}")


if __name__ == "__main__":
    main()
