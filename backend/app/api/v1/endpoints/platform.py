from __future__ import annotations

import secrets
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import DbSession, get_current_user, require_roles
from app.api.v1.ids import api_id, db_id
from app.api.v1.presenters import user_payload
from app.core.config import settings
from app.core.responses import success
from app.models.playfield import (
    AuditLog,
    AvailabilityHold,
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
    Refund,
    Sport,
    StaffAssignment,
)
from app.core.security import hash_password
from app.models.user import User, UserRole, UserStatus

router = APIRouter()
ACTIVE_BOOKINGS = ("pending", "confirmed", "checked_in")
LOCAL_DATA_TZ = ZoneInfo("Asia/Kolkata")


def problem(code: str, message: str, status_code: int = 400):
    raise HTTPException(status_code=status_code, detail={"code": code, "message": message})


def role_required(user: User, *roles: UserRole) -> None:
    if user.role not in roles:
        problem("FORBIDDEN", "You do not have permission to do this.", 403)


def to_iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def branch_data(row: Branch) -> dict:
    return {"id": api_id("branch", row.id), "name": row.name, "city": row.city,
            "address": row.address, "phone": row.phone, "timezone": row.timezone,
            "active": row.active}


def sport_data(row: Sport) -> dict:
    return {"id": api_id("sport", row.id), "name": row.name, "icon": row.icon,
            "accent": row.accent, "active": row.active}


def facility_data(row: Facility) -> dict:
    return {"id": api_id("facility", row.id), "branchId": api_id("branch", row.branch_id),
            "sportId": api_id("sport", row.sport_id), "name": row.name,
            "surface": row.surface, "capacity": row.capacity,
            "hourlyRate": int(row.hourly_rate), "currency": row.currency,
            "slotMinutes": row.slot_minutes, "bufferMinutes": row.buffer_minutes,
            "operatingHours": row.operating_hours, "enabled": row.enabled}


def customer_data(row: Customer, booking_count: int | None = None) -> dict:
    data = {"id": api_id("customer", row.id), "userId": api_id("user", row.user_id) if row.user_id else None,
            "name": row.name, "email": row.email, "phone": row.phone,
            "joinedAt": row.joined_at.isoformat()}
    if booking_count is not None:
        data["bookingCount"] = booking_count
    return data


def booking_data(db: Session, row: Booking, nested: bool = False,
                 related: tuple[Customer, Facility, Branch] | None = None) -> dict:
    result = {"id": api_id("booking", row.id), "reference": row.reference,
              "customerId": api_id("customer", row.customer_id),
              "facilityId": api_id("facility", row.facility_id),
              "branchId": api_id("branch", row.branch_id), "sportId": api_id("sport", row.sport_id),
              "date": row.date.isoformat(), "scheduledStart": to_iso(row.scheduled_start),
              "scheduledEnd": to_iso(row.scheduled_end), "actualStart": to_iso(row.actual_start),
              "actualEnd": to_iso(row.actual_end), "status": row.status,
              "paymentStatus": row.payment_status, "amount": row.amount,
              "currency": row.currency, "createdAt": to_iso(row.created_at), "source": row.source}
    if nested:
        customer, facility, branch = related or (
            db.get(Customer, row.customer_id),
            db.get(Facility, row.facility_id),
            db.get(Branch, row.branch_id),
        )
        result["customer"] = customer_data(customer)
        result["facility"] = facility_data(facility)
        result["branch"] = branch_data(branch)
    return result


def payment_data(row: Payment, booking: Booking | None = None) -> dict:
    value = {"id": api_id("payment", row.id), "bookingId": api_id("booking", row.booking_id),
             "amount": row.amount, "currency": row.currency, "status": row.status,
             "provider": row.provider, "environment": row.environment,
             "paidAt": to_iso(row.paid_at)}
    if booking:
        value["booking"] = booking_data(None, booking)
    return value


def hold_data(row: AvailabilityHold) -> dict:
    return {"id": str(row.id), "facilityId": api_id("facility", row.facility_id),
            "branchId": api_id("branch", row.branch_id), "userId": api_id("user", row.user_id),
            "date": row.date.isoformat(), "start": row.start, "startAt": to_iso(row.start_at),
            "endAt": to_iso(row.end_at), "expiresAt": to_iso(row.expires_at), "status": row.status}


def maintenance_data(row: MaintenanceBlock) -> dict:
    return {"id": api_id("maintenance", row.id), "facilityId": api_id("facility", row.facility_id),
            "branchId": api_id("branch", row.branch_id), "startAt": to_iso(row.start_at),
            "endAt": to_iso(row.end_at), "reason": row.reason, "status": row.status,
            "createdBy": api_id("user", row.created_by), "createdAt": to_iso(row.created_at)}


def assignment_data(row: StaffAssignment) -> dict:
    return {"id": api_id("assignment", row.id), "userId": api_id("user", row.user_id),
            "branchId": api_id("branch", row.branch_id), "title": row.title}


def event(db: Session, actor: User | None, action: str, entity_type: str, entity_id: str, metadata: dict | None = None) -> None:
    db.add(AuditLog(actor_id=actor.id if actor else None, action=action,
                    entity_type=entity_type, entity_id=entity_id,
                    occurred_at=datetime.now(timezone.utc), metadata_json=metadata or {}))


def branch_scope(db: Session, user: User) -> list[UUID] | None:
    if user.role == UserRole.ADMIN:
        return None
    if user.role == UserRole.STAFF:
        return db.scalars(select(StaffAssignment.branch_id).where(StaffAssignment.user_id == user.id)).all()
    return None


@router.get("/branches")
def list_branches(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    scope = branch_scope(db, user)
    query = select(Branch).order_by(Branch.name)
    if user.role == UserRole.CUSTOMER:
        query = query.where(Branch.active.is_(True))
    elif scope is not None:
        query = query.where(Branch.id.in_(scope))
    return success([branch_data(row) for row in db.scalars(query)], request)


@router.post("/branches", status_code=status.HTTP_201_CREATED)
def create_branch(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = Branch(name=str(payload.get("name", "")).strip(), city=str(payload.get("city", "")).strip(),
                 address=str(payload.get("address", "")).strip(), phone=str(payload.get("phone", "")).strip(),
                 timezone=str(payload.get("timezone", "Asia/Kolkata")), active=bool(payload.get("active", True)))
    if not row.name or not row.city:
        problem("VALIDATION_ERROR", "Branch name and city are required.")
    db.add(row)
    db.flush()
    event(db, user, "branch_created", "branch", str(row.id))
    db.commit()
    return success(branch_data(row), request)


@router.patch("/branches/{branch_id}")
def update_branch(branch_id: str, payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(Branch, db_id("branch", branch_id))
    if row is None:
        problem("NOT_FOUND", "Branch not found.", 404)
    fields = {"name", "city", "address", "phone", "timezone", "active"}
    for key in fields.intersection(payload):
        setattr(row, key, payload[key])
    event(db, user, "branch_updated", "branch", str(row.id), payload)
    db.commit()
    return success(branch_data(row), request)


@router.get("/sports")
def list_sports(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    return success([sport_data(row) for row in db.scalars(select(Sport).where(Sport.active.is_(True)).order_by(Sport.name))], request)


@router.get("/facilities")
def list_facilities(request: Request, db: DbSession, user: User = Depends(get_current_user),
                    branch_id: str | None = Query(default=None, alias="branchId"),
                    sport_id: str | None = Query(default=None, alias="sportId")):
    scope = branch_scope(db, user)
    query = select(Facility).order_by(Facility.name)
    if user.role == UserRole.CUSTOMER:
        query = query.where(Facility.enabled.is_(True))
    if branch_id:
        query = query.where(Facility.branch_id == db_id("branch", branch_id))
    if sport_id:
        query = query.where(Facility.sport_id == db_id("sport", sport_id))
    if scope is not None:
        query = query.where(Facility.branch_id.in_(scope))
    return success([facility_data(row) for row in db.scalars(query)], request)


@router.post("/facilities", status_code=status.HTTP_201_CREATED)
def create_facility(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    required = ("branchId", "sportId", "name", "hourlyRate")
    if any(payload.get(key) in (None, "") for key in required):
        problem("VALIDATION_ERROR", "Branch, sport, name, and hourly rate are required.")
    row = Facility(branch_id=db_id("branch", payload["branchId"]), sport_id=db_id("sport", payload["sportId"]),
                   name=str(payload["name"]).strip(), surface=str(payload.get("surface", "")),
                   capacity=int(payload.get("capacity", 4)), hourly_rate=Decimal(str(payload["hourlyRate"])),
                   currency=str(payload.get("currency", "INR")), slot_minutes=int(payload.get("slotMinutes", 60)),
                   buffer_minutes=int(payload.get("bufferMinutes", 10)),
                   operating_hours=payload.get("operatingHours") or {"open": "06:00", "close": "23:00"},
                   enabled=bool(payload.get("enabled", True)))
    db.add(row)
    db.flush()
    event(db, user, "facility_created", "facility", str(row.id))
    db.commit()
    return success(facility_data(row), request)


@router.patch("/facilities/{facility_id}")
def update_facility(facility_id: str, payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(Facility, db_id("facility", facility_id))
    if row is None:
        problem("NOT_FOUND", "Facility not found.", 404)
    mapping = {"name": "name", "surface": "surface", "capacity": "capacity", "hourlyRate": "hourly_rate",
               "currency": "currency", "slotMinutes": "slot_minutes", "bufferMinutes": "buffer_minutes",
               "operatingHours": "operating_hours", "enabled": "enabled", "branchId": "branch_id", "sportId": "sport_id"}
    for source, target in mapping.items():
        if source in payload:
            value = payload[source]
            if source == "hourlyRate": value = Decimal(str(value))
            elif source in {"capacity", "slotMinutes", "bufferMinutes"}: value = int(value)
            elif source == "branchId": value = db_id("branch", value)
            elif source == "sportId": value = db_id("sport", value)
            setattr(row, target, value)
    event(db, user, "facility_updated", "facility", str(row.id), payload)
    db.commit()
    return success(facility_data(row), request)


def at_local(day: date, clock: str, zone: str) -> datetime:
    return datetime.combine(day, time.fromisoformat(clock), tzinfo=ZoneInfo(zone))


def overlaps(start_a: datetime, end_a: datetime, start_b: datetime, end_b: datetime) -> bool:
    return start_a < end_b and start_b < end_a


def available_for_many(db: Session, day: date, facilities: list[Facility],
                       ignore_holds: dict[UUID, UUID] | None = None) -> list[dict]:
    if not facilities:
        return []

    facility_ids = {facility.id for facility in facilities}
    branch_ids = {facility.branch_id for facility in facilities}
    sport_ids = {facility.sport_id for facility in facilities}
    branches = {row.id: row for row in db.scalars(select(Branch).where(Branch.id.in_(branch_ids)))}
    sports = {row.id: row for row in db.scalars(select(Sport).where(Sport.id.in_(sport_ids)))}
    rules_by_facility: dict[UUID, list[PricingRule]] = {}
    for row in db.scalars(select(PricingRule).where(PricingRule.facility_id.in_(facility_ids))):
        rules_by_facility.setdefault(row.facility_id, []).append(row)
    bookings_by_facility: dict[UUID, list[Booking]] = {}
    for row in db.scalars(select(Booking).where(
        Booking.facility_id.in_(facility_ids),
        Booking.status.in_(ACTIVE_BOOKINGS),
        Booking.date == day,
    )):
        bookings_by_facility.setdefault(row.facility_id, []).append(row)
    now = datetime.now(timezone.utc)
    holds_by_facility: dict[UUID, list[AvailabilityHold]] = {}
    for row in db.scalars(select(AvailabilityHold).where(
        AvailabilityHold.facility_id.in_(facility_ids),
        AvailabilityHold.status == "active",
        AvailabilityHold.expires_at > now,
    )):
        holds_by_facility.setdefault(row.facility_id, []).append(row)
    maintenance_by_facility: dict[UUID, list[MaintenanceBlock]] = {}
    for row in db.scalars(select(MaintenanceBlock).where(
        MaintenanceBlock.facility_id.in_(facility_ids),
        MaintenanceBlock.status == "scheduled",
    )):
        maintenance_by_facility.setdefault(row.facility_id, []).append(row)

    results = []
    for facility in facilities:
        branch = branches.get(facility.branch_id)
        sport = sports.get(facility.sport_id)
        if not branch or not sport or not branch.active or not facility.enabled:
            continue
        zone = branch.timezone or LOCAL_DATA_TZ.key
        opening = time.fromisoformat(facility.operating_hours["open"])
        closing = time.fromisoformat(facility.operating_hours["close"])
        start_min = opening.hour * 60 + opening.minute
        close_min = closing.hour * 60 + closing.minute
        rules = rules_by_facility.get(facility.id, [])
        bookings = bookings_by_facility.get(facility.id, [])
        holds = holds_by_facility.get(facility.id, [])
        maintenance = maintenance_by_facility.get(facility.id, [])
        ignore_hold = (ignore_holds or {}).get(facility.id)
        slots = []
        while start_min + facility.slot_minutes <= close_min:
            start = f"{start_min // 60:02d}:{start_min % 60:02d}"
            end_min = start_min + facility.slot_minutes
            end = f"{end_min // 60:02d}:{end_min % 60:02d}"
            start_at, end_at = at_local(day, start, zone), at_local(day, end, zone)
            if start_at > datetime.now(ZoneInfo(zone)):
                padded_start = start_at - timedelta(minutes=facility.buffer_minutes)
                padded_end = end_at + timedelta(minutes=facility.buffer_minutes)
                blocked = any(overlaps(padded_start, padded_end, item.scheduled_start - timedelta(minutes=facility.buffer_minutes), item.scheduled_end + timedelta(minutes=facility.buffer_minutes)) for item in bookings)
                blocked = blocked or any(item.id != ignore_hold and overlaps(start_at, end_at, item.start_at, item.end_at) for item in holds)
                blocked = blocked or any(overlaps(start_at, end_at, item.start_at, item.end_at) for item in maintenance)
                if not blocked:
                    weekday = (day.weekday() + 1) % 7
                    rule = next((r for r in rules if weekday in r.days and r.start_time <= start < r.end_time), None)
                    amount = round(float(facility.hourly_rate) * float(rule.multiplier if rule else 1))
                    slots.append({"start": start, "end": end, "amount": amount, "currency": facility.currency})
            start_min += facility.slot_minutes
        results.append({"facility": facility_data(facility), "branch": branch_data(branch),
                        "sport": sport_data(sport), "slots": slots})
    return results


def available_for(db: Session, day: date, facility: Facility, ignore_hold: UUID | None = None) -> list[dict]:
    ignore_holds = {facility.id: ignore_hold} if ignore_hold else None
    return available_for_many(db, day, [facility], ignore_holds)


@router.get("/availability")
def search_availability(request: Request, db: DbSession, user: User = Depends(get_current_user),
                        date_value: date = Query(alias="date"), branch_id: str | None = Query(default=None, alias="branchId"),
                        sport_id: str | None = Query(default=None, alias="sportId"), facility_id: str | None = Query(default=None, alias="facilityId")):
    scope = branch_scope(db, user)
    query = select(Facility).order_by(Facility.name)
    if branch_id: query = query.where(Facility.branch_id == db_id("branch", branch_id))
    if sport_id: query = query.where(Facility.sport_id == db_id("sport", sport_id))
    if facility_id: query = query.where(Facility.id == db_id("facility", facility_id))
    if scope is not None: query = query.where(Facility.branch_id.in_(scope))
    facilities = db.scalars(query).all()
    return success(available_for_many(db, date_value, facilities), request)


@router.post("/availability/holds", status_code=status.HTTP_201_CREATED)
def create_hold(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.CUSTOMER)
    facility = db.get(Facility, db_id("facility", payload.get("facilityId", "")))
    if not facility:
        problem("NOT_FOUND", "Facility not found.", 404)
    day = date.fromisoformat(payload.get("date", ""))
    start = payload.get("start", "")
    slot = next((item for result in available_for(db, day, facility) for item in result["slots"] if item["start"] == start), None)
    if not slot:
        problem("SLOT_UNAVAILABLE", "That time is no longer available.", 409)
    branch = db.get(Branch, facility.branch_id)
    start_at = at_local(day, start, branch.timezone)
    end_at = at_local(day, slot["end"], branch.timezone)
    row = AvailabilityHold(facility_id=facility.id, branch_id=facility.branch_id, user_id=user.id,
                           date=day, start=start, start_at=start_at, end_at=end_at,
                           expires_at=datetime.now(timezone.utc) + timedelta(minutes=5), status="active")
    db.add(row)
    db.commit()
    return success(hold_data(row), request)


@router.delete("/availability/holds/{hold_id}")
def release_hold(hold_id: str, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    row = db.get(AvailabilityHold, UUID(hold_id))
    if not row:
        return success({"released": False}, request)
    if user.role != UserRole.ADMIN and row.user_id != user.id:
        problem("HOLD_FORBIDDEN", "This slot hold belongs to another customer.", 403)
    row.status = "released"
    db.commit()
    return success({"released": True}, request)


@router.get("/bookings")
def list_bookings(request: Request, db: DbSession, user: User = Depends(get_current_user),
                  branch_id: str | None = Query(default=None, alias="branchId"),
                  facility_id: str | None = Query(default=None, alias="facilityId"),
                  status_filter: str | None = Query(default=None, alias="status"),
                  date_filter: date | None = Query(default=None, alias="date"),
                  query: str | None = None):
    statement = (
        select(Booking, Customer, Facility, Branch)
        .join(Customer, Booking.customer_id == Customer.id)
        .join(Facility, Booking.facility_id == Facility.id)
        .join(Branch, Booking.branch_id == Branch.id)
        .order_by(Booking.scheduled_start)
    )
    if user.role == UserRole.STAFF:
        scope = branch_scope(db, user) or []
        statement = statement.where(Booking.branch_id.in_(scope))
    elif user.role == UserRole.CUSTOMER:
        customer_identity = [Customer.user_id == user.id]
        if user.email:
            customer_identity.append(func.lower(Customer.email) == user.email.lower())
        statement = statement.where(or_(*customer_identity))
    if branch_id:
        statement = statement.where(Booking.branch_id == db_id("branch", branch_id))
    if facility_id:
        statement = statement.where(Booking.facility_id == db_id("facility", facility_id))
    if status_filter:
        statement = statement.where(Booking.status == status_filter)
    if date_filter:
        statement = statement.where(Booking.date == date_filter)
    needle = str(query or "").strip().lower()
    if needle:
        statement = statement.where(or_(
            func.lower(Booking.reference).contains(needle),
            func.lower(Customer.name).contains(needle),
            func.lower(Facility.name).contains(needle),
        ))
    rows = db.execute(statement).all()
    payload = [booking_data(db, booking, nested=True, related=(customer, facility, branch))
               for booking, customer, facility, branch in rows]
    return success(payload, request)


def create_booking(db: Session, request: Request, user: User, payload: dict,
                   idempotency_key: str | None, source: str = "online", walk_in: bool = False) -> dict:
    facility_id = db_id("facility", payload.get("facilityId", ""))
    facility = db.get(Facility, facility_id)
    if not facility:
        problem("NOT_FOUND", "Facility not found.", 404)
    try:
        booking_day = date.fromisoformat(payload.get("date", ""))
        start = payload.get("start", "")
        time.fromisoformat(start)
    except (TypeError, ValueError):
        problem("VALIDATION_ERROR", "Choose a valid date and start time.")
    branch = db.get(Branch, facility.branch_id)
    hold = None
    if payload.get("holdId"):
        try:
            hold = db.get(AvailabilityHold, UUID(payload["holdId"]))
        except (ValueError, TypeError):
            hold = None
        if not hold or hold.user_id != user.id or hold.status != "active" or hold.expires_at <= datetime.now(timezone.utc):
            problem("HOLD_EXPIRED", "Your slot hold expired. Choose an available time again.", 409)
        if hold.facility_id != facility.id or hold.date != booking_day or hold.start != start:
            problem("HOLD_MISMATCH", "The slot hold does not match your selected booking.", 409)
    slot = next((item for result in available_for(db, booking_day, facility, hold.id if hold else None)
                 for item in result["slots"] if item["start"] == start), None)
    if not slot:
        problem("SLOT_UNAVAILABLE", "That time is no longer available. Choose another slot.", 409)
    if idempotency_key:
        existing = db.scalar(select(Booking).where(Booking.idempotency_key == idempotency_key))
        if existing:
            return {"booking": booking_data(db, existing),
                    "payment": payment_data(db.scalar(select(Payment).where(Payment.booking_id == existing.id))),
                    "customer": customer_data(db.get(Customer, existing.customer_id)),
                    "facility": facility_data(facility)}
    if walk_in:
        customer = Customer(name=str(payload.get("customerName", "")).strip(),
                            email=str(payload.get("customerEmail", "")).strip().lower(),
                            phone=str(payload.get("customerPhone", "")).strip(), joined_at=booking_day)
        if not customer.name:
            problem("VALIDATION_ERROR", "Customer name is required.")
        db.add(customer)
        db.flush()
    else:
        customer = db.scalar(select(Customer).where(Customer.user_id == user.id))
        if not customer:
            customer = Customer(user_id=user.id, name=user.name, email=user.email,
                                phone=user.phone or "", joined_at=booking_day)
            db.add(customer)
            db.flush()
        customer_name = str(payload.get("customerName", user.name)).strip()
        customer_email = str(payload.get("customerEmail", user.email)).strip().lower()
        customer_phone = str(payload.get("customerPhone", user.phone or "")).strip()
        if not customer_name or "@" not in customer_email or not customer_phone:
            problem("VALIDATION_ERROR", "Enter a name, valid email, and phone number to book.")
        customer.name = customer_name
        customer.email = customer_email
        customer.phone = customer_phone
    end_minute = time.fromisoformat(start).hour * 60 + time.fromisoformat(start).minute + facility.slot_minutes
    end = f"{end_minute // 60:02d}:{end_minute % 60:02d}"
    start_at, end_at = at_local(booking_day, start, branch.timezone), at_local(booking_day, end, branch.timezone)
    key = idempotency_key or str(uuid4())
    booking = Booking(id=uuid4(), reference=f"PF-{secrets.token_hex(3).upper()}",
                      customer_id=customer.id, facility_id=facility.id, branch_id=facility.branch_id,
                      sport_id=facility.sport_id, date=booking_day, scheduled_start=start_at,
                      scheduled_end=end_at, status="confirmed", payment_status="paid",
                      amount=slot["amount"], currency=slot["currency"], source=source,
                      created_at=datetime.now(timezone.utc), idempotency_key=key)
    payment = Payment(booking_id=booking.id, amount=booking.amount, currency=booking.currency,
                      status="paid", provider="mock", environment="development",
                      paid_at=datetime.now(timezone.utc), idempotency_key=f"{key}:payment")
    db.add_all([booking, payment])
    try:
        db.flush()
        db.add(BookingEvent(booking_id=booking.id, type="confirmed", actor_id=user.id,
                            occurred_at=datetime.now(timezone.utc),
                            note="Confirmed with a simulated development payment."))
        event(db, user, "booking_created", "booking", str(booking.id), {"source": source, "paymentEnvironment": "development"})
        recipient_ids = set(db.scalars(select(User.id).where(User.role == UserRole.ADMIN)).all())
        recipient_ids.update(db.scalars(select(StaffAssignment.user_id).where(StaffAssignment.branch_id == facility.branch_id)).all())
        notice_time = datetime.now(timezone.utc)
        for recipient_id in recipient_ids:
            db.add(Notification(user_id=recipient_id, title="New online booking",
                                body=f"{customer.name} booked {facility.name}.",
                                created_at=notice_time, read=False))
        if hold:
            hold.status = "consumed"
        db.flush()
        result = {"booking": booking_data(db, booking), "payment": payment_data(payment),
                  "customer": customer_data(customer), "facility": facility_data(facility)}
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        problem("SLOT_UNAVAILABLE", "That time was just booked. Choose another slot.", 409)
    return result


@router.post("/bookings", status_code=status.HTTP_201_CREATED)
def create_customer_booking(payload: dict, request: Request, db: DbSession,
                            idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
                            user: User = Depends(get_current_user)):
    role_required(user, UserRole.CUSTOMER)
    return success(create_booking(db, request, user, payload, idempotency_key), request)


@router.post("/bookings/walk-ins", status_code=status.HTTP_201_CREATED)
def create_walk_in(payload: dict, request: Request, db: DbSession,
                   idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
                   user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    facility = db.get(Facility, db_id("facility", payload.get("facilityId", "")))
    scope = branch_scope(db, user)
    if scope is not None and facility and facility.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    result = create_booking(db, request, user, payload, idempotency_key, source="walk_in", walk_in=True)
    return success({"booking": result["booking"], "customer": result["customer"]}, request)


@router.patch("/bookings/{booking_id}")
def update_booking(booking_id: str, payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    row = db.get(Booking, db_id("booking", booking_id))
    if not row:
        problem("NOT_FOUND", "Booking not found.", 404)
    scope = branch_scope(db, user)
    if scope is not None and row.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    new_status = payload.get("status")
    allowed = {"pending": {"confirmed", "cancelled"}, "confirmed": {"checked_in", "cancelled", "no_show"},
               "checked_in": {"completed"}, "completed": set(), "cancelled": set(), "no_show": set()}
    if new_status not in allowed.get(row.status, set()):
        problem("INVALID_TRANSITION", f"A booking cannot move from {row.status} to {new_status}.", 409)
    row.status = new_status
    db.add(BookingEvent(booking_id=row.id, type=new_status, actor_id=user.id,
                        occurred_at=datetime.now(timezone.utc), note=str(payload.get("note", ""))))
    event(db, user, "booking_status_updated", "booking", str(row.id), {"status": new_status})
    db.commit()
    return success(booking_data(db, row), request)


@router.post("/bookings/{booking_id}/check-in")
def check_in_booking(booking_id: str, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    row = db.get(Booking, db_id("booking", booking_id))
    if not row:
        problem("NOT_FOUND", "Booking not found.", 404)
    scope = branch_scope(db, user)
    if scope is not None and row.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    if row.status != "confirmed":
        problem("INVALID_TRANSITION", "Only a confirmed booking can be checked in.", 409)
    row.status = "checked_in"
    row.actual_start = datetime.now(timezone.utc)
    session = BookingSession(booking_id=row.id, facility_id=row.facility_id, status="active",
                            scheduled_start=row.scheduled_start, scheduled_end=row.scheduled_end,
                            actual_start=row.actual_start)
    db.add_all([session, BookingEvent(booking_id=row.id, type="checked_in", actor_id=user.id,
                                      occurred_at=row.actual_start, note="Customer checked in.")])
    db.commit()
    return success({"booking": booking_data(db, row), "session": {"id": str(session.id),
        "bookingId": api_id("booking", row.id), "facilityId": api_id("facility", row.facility_id),
        "status": session.status, "scheduledStart": to_iso(session.scheduled_start),
        "scheduledEnd": to_iso(session.scheduled_end), "actualStart": to_iso(session.actual_start), "actualEnd": None}}, request)


@router.get("/customers")
def list_customers(request: Request, db: DbSession, user: User = Depends(get_current_user), query: str | None = None):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    scope = branch_scope(db, user)
    rows = db.scalars(select(Customer).order_by(Customer.name)).all()
    result = []
    for row in rows:
        bookings = db.scalars(select(Booking).where(Booking.customer_id == row.id)).all()
        if scope is not None and not any(booking.branch_id in scope for booking in bookings):
            continue
        if query and query.lower() not in f"{row.name} {row.email} {row.phone}".lower():
            continue
        result.append(customer_data(row, len(bookings)))
    return success(result, request)


@router.get("/staff")
def list_staff(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    users = db.scalars(select(User).where(User.role == UserRole.STAFF).order_by(User.name)).all()
    result = []
    for staff in users:
        value = user_payload(staff, db)
        assignments = db.scalars(select(StaffAssignment).where(StaffAssignment.user_id == staff.id)).all()
        value["assignments"] = [{**assignment_data(row), "branch": branch_data(db.get(Branch, row.branch_id))} for row in assignments]
        result.append(value)
    return success(result, request)


@router.post("/staff", status_code=status.HTTP_201_CREATED)
def create_staff(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    name = str(payload.get("name", "")).strip()
    email = str(payload.get("email", "")).strip().lower()
    if not name or "@" not in email:
        problem("VALIDATION_ERROR", "A staff name and valid email address are required.")
    if db.scalar(select(User.id).where(User.email == email)):
        problem("DUPLICATE_EMAIL", "An account already uses that email address.", 409)
    row = User(name=name, email=email, phone=payload.get("phone"),
               password_hash=hash_password(secrets.token_urlsafe(32)), role=UserRole.STAFF,
               status=UserStatus.ACTIVE)
    db.add(row)
    db.flush()
    event(db, user, "staff_created", "user", str(row.id), {"email": email})
    db.commit()
    result = user_payload(row, db)
    result["assignments"] = []
    return success(result, request)


@router.patch("/staff/{staff_id}")
def update_staff(staff_id: str, payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(User, db_id("user", staff_id))
    if not row or row.role != UserRole.STAFF:
        problem("NOT_FOUND", "Staff member not found.", 404)
    if "active" in payload:
        row.status = UserStatus.ACTIVE if payload["active"] else UserStatus.SUSPENDED
    event(db, user, "staff_updated", "user", str(row.id), payload)
    db.commit()
    result = user_payload(row, db)
    result["assignments"] = []
    return success(result, request)


@router.post("/staff/assignments", status_code=status.HTTP_201_CREATED)
def assign_staff(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    staff = db.get(User, db_id("user", payload.get("userId", "")))
    branch = db.get(Branch, db_id("branch", payload.get("branchId", "")))
    if not staff or staff.role != UserRole.STAFF or not branch:
        problem("VALIDATION_ERROR", "Choose a valid staff member and branch.")
    exists = db.scalar(select(StaffAssignment).where(StaffAssignment.user_id == staff.id, StaffAssignment.branch_id == branch.id))
    if exists:
        problem("DUPLICATE_ASSIGNMENT", "That staff member is already assigned to this branch.", 409)
    row = StaffAssignment(user_id=staff.id, branch_id=branch.id,
                          title=str(payload.get("title", "Operations associate")).strip())
    db.add(row)
    db.flush()
    event(db, user, "staff_assigned", "staff_assignment", str(row.id), payload)
    db.commit()
    return success(assignment_data(row), request)


@router.delete("/staff/assignments/{assignment_id}")
def unassign_staff(assignment_id: str, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(StaffAssignment, db_id("assignment", assignment_id))
    if not row:
        problem("NOT_FOUND", "Staff assignment not found.", 404)
    event(db, user, "staff_unassigned", "staff_assignment", str(row.id))
    db.delete(row)
    db.commit()
    return success({"removed": True}, request)


@router.get("/payments")
def list_payments(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    payments = db.scalars(select(Payment).order_by(Payment.paid_at.desc())).all()
    return success([payment_data(row, db.get(Booking, row.booking_id)) for row in payments], request)


@router.post("/payments/{payment_id}/refunds", status_code=status.HTTP_201_CREATED)
def create_refund(payment_id: str, payload: dict, request: Request, db: DbSession,
                  idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
                  user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    payment = db.get(Payment, db_id("payment", payment_id))
    if not payment:
        problem("NOT_FOUND", "Payment not found.", 404)
    key = idempotency_key or str(uuid4())
    prior = db.scalar(select(Refund).where(Refund.idempotency_key == key))
    if prior:
        return success({"id": str(prior.id), "paymentId": api_id("payment", prior.payment_id),
                        "bookingId": api_id("booking", prior.booking_id), "amount": prior.amount,
                        "reason": prior.reason, "status": prior.status, "provider": prior.provider,
                        "environment": prior.environment, "createdAt": to_iso(prior.created_at)}, request)
    amount = int(payload.get("amount", 0))
    refunded = db.scalar(select(func.coalesce(func.sum(Refund.amount), 0)).where(Refund.payment_id == payment.id, Refund.status == "succeeded"))
    if amount <= 0 or amount > payment.amount - int(refunded or 0):
        problem("REFUND_AMOUNT_INVALID", "Refund amount exceeds the remaining refundable balance.", 409)
    booking = db.get(Booking, payment.booking_id)
    row = Refund(payment_id=payment.id, booking_id=payment.booking_id, amount=amount,
                 currency=payment.currency, reason=str(payload.get("reason", "")).strip(),
                 status="succeeded", provider="mock", environment="development",
                 created_at=datetime.now(timezone.utc), idempotency_key=key)
    db.add(row)
    total = int(refunded or 0) + amount
    payment.status = "refunded" if total >= payment.amount else "partially_refunded"
    if booking:
        booking.payment_status = payment.status
    db.flush()
    event(db, user, "mock_refund_created", "refund", str(row.id), {"amount": amount, "environment": "development"})
    db.commit()
    return success({"id": str(row.id), "paymentId": api_id("payment", row.payment_id),
                    "bookingId": api_id("booking", row.booking_id), "amount": row.amount,
                    "reason": row.reason, "status": row.status, "provider": row.provider,
                    "environment": row.environment, "createdAt": to_iso(row.created_at)}, request)


@router.get("/sessions")
def list_sessions(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    scope = branch_scope(db, user)
    rows = db.scalars(select(BookingSession).order_by(BookingSession.scheduled_start)).all()
    if scope is not None:
        rows = [row for row in rows if db.get(Booking, row.booking_id).branch_id in scope]
    return success([{"id": api_id("session", row.id), "bookingId": api_id("booking", row.booking_id),
                     "facilityId": api_id("facility", row.facility_id), "status": row.status,
                     "scheduledStart": to_iso(row.scheduled_start), "scheduledEnd": to_iso(row.scheduled_end),
                     "actualStart": to_iso(row.actual_start), "actualEnd": to_iso(row.actual_end)} for row in rows], request)


@router.post("/sessions/{session_id}/complete")
def complete_session(session_id: str, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    row = db.get(BookingSession, db_id("session", session_id))
    if not row:
        problem("NOT_FOUND", "Session not found.", 404)
    booking = db.get(Booking, row.booking_id)
    scope = branch_scope(db, user)
    if scope is not None and booking.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    if row.status != "active":
        problem("INVALID_TRANSITION", "Only an active session can be completed.", 409)
    row.status = "completed"
    row.actual_end = datetime.now(timezone.utc)
    booking.status = "completed"
    booking.actual_end = row.actual_end
    db.add(BookingEvent(booking_id=booking.id, type="completed", actor_id=user.id,
                        occurred_at=row.actual_end, note="Session completed."))
    db.commit()
    return success({"session": {"id": api_id("session", row.id), "bookingId": api_id("booking", row.booking_id),
                      "facilityId": api_id("facility", row.facility_id), "status": row.status,
                      "scheduledStart": to_iso(row.scheduled_start), "scheduledEnd": to_iso(row.scheduled_end),
                      "actualStart": to_iso(row.actual_start), "actualEnd": to_iso(row.actual_end)},
                    "booking": booking_data(db, booking)}, request)


@router.get("/maintenance")
def list_maintenance(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    scope = branch_scope(db, user)
    rows = db.scalars(select(MaintenanceBlock).order_by(MaintenanceBlock.start_at)).all()
    if scope is not None:
        rows = [row for row in rows if row.branch_id in scope]
    return success([maintenance_data(row) for row in rows], request)


@router.post("/maintenance", status_code=status.HTTP_201_CREATED)
def create_maintenance(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    facility = db.get(Facility, db_id("facility", payload.get("facilityId", "")))
    if not facility:
        problem("NOT_FOUND", "Facility not found.", 404)
    scope = branch_scope(db, user)
    if scope is not None and facility.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    try:
        start_at = datetime.fromisoformat(payload["startAt"])
        end_at = datetime.fromisoformat(payload["endAt"])
    except (KeyError, TypeError, ValueError):
        problem("VALIDATION_ERROR", "A valid maintenance start and end time are required.")
    if start_at >= end_at:
        problem("VALIDATION_ERROR", "Maintenance must end after it starts.")
    row = MaintenanceBlock(facility_id=facility.id, branch_id=facility.branch_id,
                           start_at=start_at, end_at=end_at,
                           reason=str(payload.get("reason", "")).strip(), status="scheduled",
                           created_by=user.id, created_at=datetime.now(timezone.utc))
    if not row.reason:
        problem("VALIDATION_ERROR", "A maintenance reason is required.")
    db.add(row)
    db.flush()
    event(db, user, "maintenance_created", "maintenance", str(row.id))
    db.commit()
    return success(maintenance_data(row), request)


@router.post("/maintenance/{maintenance_id}/cancel")
def cancel_maintenance(maintenance_id: str, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN, UserRole.STAFF)
    row = db.get(MaintenanceBlock, db_id("maintenance", maintenance_id))
    if not row:
        problem("NOT_FOUND", "Maintenance block not found.", 404)
    scope = branch_scope(db, user)
    if scope is not None and row.branch_id not in scope:
        problem("FORBIDDEN", "You do not have access to this branch.", 403)
    row.status = "cancelled"
    event(db, user, "maintenance_cancelled", "maintenance", str(row.id))
    db.commit()
    return success(maintenance_data(row), request)


@router.get("/notifications")
def list_notifications(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc())).all()
    return success([{"id": api_id("notification", row.id), "userId": api_id("user", row.user_id),
                     "title": row.title, "body": row.body, "createdAt": to_iso(row.created_at), "read": row.read}
                    for row in rows], request)


@router.patch("/notifications/{notification_id}")
def update_notification(notification_id: str, payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    row = db.get(Notification, db_id("notification", notification_id))
    if not row or row.user_id != user.id:
        problem("NOT_FOUND", "Notification not found.", 404)
    if "read" in payload:
        row.read = bool(payload["read"])
    db.commit()
    return success({"id": api_id("notification", row.id), "userId": api_id("user", row.user_id),
                    "title": row.title, "body": row.body, "createdAt": to_iso(row.created_at), "read": row.read}, request)


@router.get("/audit-logs")
def list_audit_logs(request: Request, db: DbSession, user: User = Depends(get_current_user), query: str | None = None):
    role_required(user, UserRole.ADMIN)
    rows = db.scalars(select(AuditLog).order_by(AuditLog.occurred_at.desc())).all()
    result = []
    for row in rows:
        actor = db.get(User, row.actor_id) if row.actor_id else None
        item = {"id": api_id("audit", row.id), "actorId": api_id("user", row.actor_id) if row.actor_id else None,
                "actor": user_payload(actor, db) if actor else None, "action": row.action,
                "entityType": row.entity_type, "entityId": row.entity_id,
                "occurredAt": to_iso(row.occurred_at), "metadata": row.metadata_json or {}, "category": "audit"}
        if not query or query.lower() in str(item).lower():
            result.append(item)
    return success(result, request)


@router.get("/analytics/summary")
def analytics_summary(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    today = datetime.now(LOCAL_DATA_TZ).date()
    bookings = db.scalars(select(Booking)).all()
    payments = db.scalars(select(Payment)).all()
    refunds = db.scalars(select(Refund).where(Refund.status == "succeeded")).all()
    sessions = db.scalars(select(BookingSession)).all()
    facilities = db.scalars(select(Facility).where(Facility.enabled.is_(True))).all()
    branches = db.scalars(select(Branch).where(Branch.active.is_(True))).all()
    today_rows = [row for row in bookings if row.date == today]
    today_ids = {row.id for row in today_rows}
    paid_today = sum(row.amount for row in payments if row.status == "paid" and row.booking_id in today_ids)
    collected = sum(row.amount for row in payments if row.status in {"paid", "partially_refunded", "refunded"})
    refunded = sum(row.amount for row in refunds)
    last_week = today - timedelta(days=6)
    weekly = []
    for offset in range(7):
        day = last_week + timedelta(days=offset)
        weekly.append({"day": day.strftime("%a")[0], "bookings": sum(1 for row in bookings if row.date == day)})
    return success({"todayBookings": len(today_rows),
                    "upcomingBookings": sum(1 for row in bookings if row.status in ACTIVE_BOOKINGS),
                    "completedSessions": sum(1 for row in sessions if row.status == "completed"),
                    "activeSessions": sum(1 for row in sessions if row.status == "active"),
                    "branches": len(branches), "facilities": len(facilities),
                    "utilization": round(sum(1 for row in today_rows if row.status in ACTIVE_BOOKINGS) / (len(facilities) * 12) * 100) if facilities else 0,
                    "paidToday": paid_today, "collected": collected - refunded, "weekly": weekly,
                    "recentBookings": [booking_data(db, row, nested=True) for row in sorted(today_rows, key=lambda x: x.scheduled_start)[:5]]}, request)


@router.get("/settings")
def get_settings(request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(BusinessSetting, "company")
    if not row:
        problem("NOT_FOUND", "Business settings were not found.", 404)
    return success({"businessName": row.business_name, "supportEmail": row.support_email,
                    "currency": row.currency, "timezone": row.timezone,
                    "cancellationWindowHours": row.cancellation_window_hours,
                    "defaultBufferMinutes": row.default_buffer_minutes}, request)


@router.patch("/settings")
def update_settings(payload: dict, request: Request, db: DbSession, user: User = Depends(get_current_user)):
    role_required(user, UserRole.ADMIN)
    row = db.get(BusinessSetting, "company")
    if not row:
        problem("NOT_FOUND", "Business settings were not found.", 404)
    fields = {"businessName": "business_name", "supportEmail": "support_email", "currency": "currency",
              "timezone": "timezone", "cancellationWindowHours": "cancellation_window_hours",
              "defaultBufferMinutes": "default_buffer_minutes"}
    for source, target in fields.items():
        if source in payload:
            setattr(row, target, payload[source])
    event(db, user, "business_settings_updated", "business_settings", "company", payload)
    db.commit()
    return success({"businessName": row.business_name, "supportEmail": row.support_email,
                    "currency": row.currency, "timezone": row.timezone,
                    "cancellationWindowHours": row.cancellation_window_hours,
                    "defaultBufferMinutes": row.default_buffer_minutes}, request)
