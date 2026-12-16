from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import DbSession, get_current_user, revoke_user_sessions
from app.core.responses import success
from app.models.user import User, UserStatus
from app.schemas.auth import UserRead, UserUpdate

router = APIRouter()


@router.get("/me", response_model=None)
def get_profile(request: Request, current_user: User = Depends(get_current_user)):
    return success(UserRead.model_validate(current_user), request)


@router.patch("/me", response_model=None)
def update_profile(
    payload: UserUpdate,
    request: Request,
    db: DbSession,
    current_user: User = Depends(get_current_user),
):
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "VALIDATION_ERROR", "message": "Name cannot be null."},
        )
    for field, value in changes.items():
        setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    return success(UserRead.model_validate(current_user), request)


@router.delete("/me", response_model=None)
def deactivate_account(
    request: Request,
    db: DbSession,
    current_user: User = Depends(get_current_user),
):
    current_user.status = UserStatus.DEACTIVATED
    revoke_user_sessions(db, current_user.id)
    db.commit()
    return success({"message": "Account deactivated."}, request)
