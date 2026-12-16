import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.main import create_app


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)
    application = create_app()

    def override_get_db():
        with TestingSessionLocal() as session:
            yield session

    application.dependency_overrides[get_db] = override_get_db

    # Readiness uses the production session factory; test it against the isolated DB.
    from app import main

    original_session_local = main.SessionLocal
    main.SessionLocal = TestingSessionLocal
    try:
        with TestClient(application) as test_client:
            yield test_client
    finally:
        main.SessionLocal = original_session_local
        application.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
