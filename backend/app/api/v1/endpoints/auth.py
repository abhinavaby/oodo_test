from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import DbSession, get_current_user
from app.core.config import settings
from app.core.responses import success
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.db.session import get_db
from app.models.refresh_session import RefreshSession
from app.models.user import User, UserRole, UserStatus
from app.schemas.auth import (
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserRead,
)

router = APIRouter()


def issue_token_pair(db: Session, user: User) -> TokenResponse:
    token_id = uuid4()
    refresh_token, expires_at = create_refresh_token(user, token_id)
    db.add(
        RefreshSession(
            user_id=user.id,
            token_id=token_id,
            expires_at=expires_at,
        )
    )
    return TokenResponse(
        access_token=create_access_token(user),
        refresh_token=refresh_token,
        expires_in=settings.jwt_access_token_minutes * 60,
    )


def is_expired(expires_at: datetime, now: datetime) -> bool:
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at <= now


@router.post("/register", response_model=None, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: DbSession):
    user = User(
        name=payload.name,
        email=payload.email,
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        role=UserRole.CUSTOMER,
    )
    db.add(user)
    try:
        db.flush()
        tokens = issue_token_pair(db, user)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "EMAIL_ALREADY_REGISTERED", "message": "An account with this email already exists."},
        ) from exc

    return success(
        {"user": UserRead.model_validate(user), "tokens": tokens},
        request,
    )


@router.post("/login", response_model=None)
def login(payload: LoginRequest, request: Request, db: DbSession):
    user = db.scalar(select(User).where(User.email == payload.email))
    password_is_valid = verify_password(
        payload.password,
        user.password_hash if user is not None else None,
    )
    if not password_is_valid or user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Email or password is incorrect."},
            headers={"WWW-Authenticate": "Bearer"},
        )
    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_INACTIVE", "message": "This account is not active."},
        )

    tokens = issue_token_pair(db, user)
    db.commit()
    return success({"user": UserRead.model_validate(user), "tokens": tokens}, request)


@router.post("/refresh", response_model=None)
def refresh_tokens(payload: RefreshRequest, request: Request, db: DbSession):
    token_payload = decode_token(payload.refresh_token, "refresh")
    user_id = UUID(token_payload["sub"])
    token_id = UUID(token_payload["jti"])
    refresh_session = db.scalar(
        select(RefreshSession)
        .where(RefreshSession.token_id == token_id)
        .with_for_update()
    )
    now = datetime.now(timezone.utc)

    if (
        refresh_session is None
        or refresh_session.user_id != user_id
        or refresh_session.revoked_at is not None
        or is_expired(refresh_session.expires_at, now)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_REFRESH_TOKEN", "message": "The refresh token is invalid or expired."},
        )

    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or user.status != UserStatus.ACTIVE:
        refresh_session.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_REFRESH_TOKEN", "message": "The refresh token is invalid or expired."},
        )

    refresh_session.revoked_at = now
    tokens = issue_token_pair(db, user)
    db.commit()
    return success({"user": UserRead.model_validate(user), "tokens": tokens}, request)


@router.post("/logout", response_model=None)
def logout(
    payload: LogoutRequest,
    request: Request,
    db: DbSession,
    current_user: User = Depends(get_current_user),
):
    token_payload = decode_token(payload.refresh_token, "refresh")
    if UUID(token_payload["sub"]) != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "This refresh token belongs to another account."},
        )

    refresh_session = db.scalar(
        select(RefreshSession).where(
            RefreshSession.token_id == UUID(token_payload["jti"]),
            RefreshSession.user_id == current_user.id,
        )
    )
    if refresh_session is not None and refresh_session.revoked_at is None:
        refresh_session.revoked_at = datetime.now(timezone.utc)
        db.commit()
    return success({"message": "Logged out."}, request)


@router.get("/me", response_model=None)
def auth_me(request: Request, current_user: User = Depends(get_current_user)):
    return success(UserRead.model_validate(current_user), request)
