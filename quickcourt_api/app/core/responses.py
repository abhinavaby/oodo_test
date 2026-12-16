from typing import Any

from fastapi import Request


def success(data: Any, request: Request) -> dict[str, Any]:
    return {
        "data": data,
        "meta": {"request_id": request.state.request_id},
    }


def error(
    request: Request,
    code: str,
    message: str,
    details: Any | None = None,
) -> dict[str, Any]:
    return {
        "error": {
            "code": code,
            "message": message,
            "details": details if details is not None else {},
        },
        "meta": {"request_id": request.state.request_id},
    }
