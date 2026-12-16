from collections.abc import Callable
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_token, get_user_role
from app.db.session import get_db
from app.models.refresh_session import RefreshSession
from app.models.user import User, UserRole, UserStatus

bearer_scheme = HTTPBearer(auto_error=False)
DbSession = Annotated[Session, Depends(get_db)]


def get_current_user(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None, Depends(bearer_scheme)
    ],
    db: DbSession,
) -> User:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "AUTHENTICATION_REQUIRED", "message": "Authentication is required."},
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token(credentials.credentials, "access")
    user_id = UUID(payload["sub"])
    role = get_user_role(payload.get("role", ""))
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or user.status != UserStatus.ACTIVE or user.role != role:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "The token is invalid."},
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_roles(*roles: UserRole) -> Callable:
    def role_dependency(user: Annotated[User, Depends(get_current_user)]) -> User:
        if user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "You do not have permission to do this."},
            )
        return user

    return role_dependency


def revoke_user_sessions(db: Session, user_id: UUID) -> None:
    sessions = db.scalars(
        select(RefreshSession).where(
            RefreshSession.user_id == user_id,
            RefreshSession.revoked_at.is_(None),
        )
    )
    from datetime import datetime, timezone

    revoked_at = datetime.now(timezone.utc)
    for session in sessions:
        session.revoked_at = revoked_at
