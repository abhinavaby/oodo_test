from uuid import UUID

from fastapi import HTTPException, status

from app.seed_demo import demo_id

DEMO_FIXTURES = {
    "user": ("usr-admin", "usr-staff-1", "usr-staff-2", "usr-customer-1", "usr-customer-2", "usr-customer-3"),
    "branch": ("br-koramangala", "br-indiranagar", "br-hsr"),
    "sport": ("football", "cricket", "tennis", "badminton"),
    "facility": ("fac-turf-01", "fac-cricket-01", "fac-tennis-01", "fac-tennis-02", "fac-badminton-01"),
    "customer": ("cus-priya", "cus-rohan", "cus-ananya"),
    "booking": tuple(f"bk-260{i}" for i in range(1, 7)),
    "payment": tuple(f"pay-260{i}" for i in range(1, 7)),
    "booking-event": ("evt-1", "evt-2", "evt-3"),
    "session": ("ses-01",),
    "assignment": ("asg-1", "asg-2", "asg-3"),
    "notification": ("ntf-1", "ntf-2", "ntf-3"),
    "maintenance": ("mnt-01",),
    "audit": ("aud-1",),
    "pricing": ("price-weekday-evening", "price-weekend"),
}

_UUID_TO_FIXTURE = {
    (kind, demo_id(kind, fixture)): fixture
    for kind, fixtures in DEMO_FIXTURES.items()
    for fixture in fixtures
}


def db_id(kind: str, value: str | UUID) -> UUID:
    text = str(value)
    if text in DEMO_FIXTURES.get(kind, ()):
        return demo_id(kind, text)
    try:
        parsed = UUID(text)
        if (kind, parsed) in _UUID_TO_FIXTURE:
            return parsed
        return parsed
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "NOT_FOUND", "message": "The requested record was not found."},
        ) from exc


def api_id(kind: str, value: UUID | str) -> str:
    uid = UUID(str(value))
    return _UUID_TO_FIXTURE.get((kind, uid), str(uid))
