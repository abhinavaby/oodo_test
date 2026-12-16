import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.db.base import Base
from app.models.playfield import Booking, Branch, Facility, Payment, Sport
from app.models.user import User
from app.seed_demo import seed_demo_data


def test_playfield_tables_are_registered():
    expected_tables = {
        "users",
        "branches",
        "sports",
        "facilities",
        "pricing_rules",
        "customers",
        "bookings",
        "booking_events",
        "availability_holds",
        "payments",
        "refunds",
        "sessions",
        "staff_assignments",
        "maintenance_blocks",
        "notifications",
        "audit_logs",
        "business_settings",
        "auth_sessions",
    }
    assert expected_tables <= Base.metadata.tables.keys()


def test_seed_populates_related_playfield_demo_records_and_refuses_existing_users():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine) as db:
        counts = seed_demo_data(db, "test-demo-password")
        db.commit()
        assert counts == {
            "users": 6,
            "branches": 3,
            "sports": 4,
            "facilities": 5,
            "bookings": 6,
            "payments": 6,
        }
        assert db.scalar(select(func.count()).select_from(User)) == 6
        assert db.scalar(select(func.count()).select_from(Branch)) == 3
        assert db.scalar(select(func.count()).select_from(Sport)) == 4
        assert db.scalar(select(func.count()).select_from(Facility)) == 5
        assert db.scalar(select(func.count()).select_from(Booking)) == 6
        assert db.scalar(select(func.count()).select_from(Payment)) == 6
        admin = db.scalar(select(User).where(User.email == "aarav@playfield.test"))
        assert admin is not None
        assert admin.role.value == "admin"
        assert verify_password("test-demo-password", admin.password_hash)

        with pytest.raises(ValueError, match="empty users table"):
            seed_demo_data(db, "test-demo-password")

    engine.dispose()
