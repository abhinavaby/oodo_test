from app.api.v1.ids import api_id
from app.models.playfield import StaffAssignment
from app.models.user import User
from sqlalchemy import select
from sqlalchemy.orm import Session


def user_payload(user: User, db: Session) -> dict:
    branch_ids = db.scalars(
        select(StaffAssignment.branch_id).where(StaffAssignment.user_id == user.id)
    ).all()
    return {
        "id": api_id("user", user.id),
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "role": user.role.value,
        "avatar": user.avatar or "".join(part[0].upper() for part in user.name.split()[:2]),
        "active": user.status.value == "active",
        "branchIds": [api_id("branch", value) for value in branch_ids],
    }
