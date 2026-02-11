# Backend/services/lockout_service.py
"""
Account Lockout Service

Handles progressive account lockout after failed login attempts.

Default Schedule (configurable via environment variables):
- 5 failures (LOCKOUT_THRESHOLD): 60 minutes lock
- 10 failures (LOCKOUT_THRESHOLD * 2): 24 hours lock
- 15+ failures (LOCKOUT_THRESHOLD * 3): 24 hours lock

Environment Variables:
- LOCKOUT_THRESHOLD: Failed attempts before first lock (default: 5)
- LOCKOUT_FIRST_DURATION_MIN: First lockout duration in minutes (default: 60)
- LOCKOUT_SECOND_DURATION_MIN: Second lockout duration in minutes (default: 1440 = 24 hours)
- LOCKOUT_THIRD_DURATION_MIN: Third+ lockout duration in minutes (default: 1440 = 24 hours)

Usage:
    from Backend.services.lockout_service import (
        check_account_locked,
        record_failed_attempt,
        reset_failed_attempts,
        get_lock_duration_minutes,
    )

    # On login attempt
    is_locked, minutes_remaining = check_account_locked(user_id, cursor)
    if is_locked:
        return {"error": f"Account locked. Try again in {minutes_remaining} minutes."}

    # On failed login
    record_failed_attempt(user_id, cursor)

    # On successful login
    reset_failed_attempts(user_id, cursor)
"""

import logging
from datetime import datetime, timedelta
from typing import Tuple, Optional, Any

from Backend.modules.common.config import (
    utcnow,
    LOCKOUT_THRESHOLD,
    LOCKOUT_FIRST_DURATION_MIN,
    LOCKOUT_SECOND_DURATION_MIN,
    LOCKOUT_THIRD_DURATION_MIN,
)

logger = logging.getLogger(__name__)


def get_lock_duration_minutes(failed_attempts: int) -> int:
    """
    Calculate lock duration based on number of failed attempts.

    Progressive schedule (configurable via env):
    - LOCKOUT_THRESHOLD failures (default 5): LOCKOUT_FIRST_DURATION_MIN (default 60 min)
    - LOCKOUT_THRESHOLD * 2 failures (default 10): LOCKOUT_SECOND_DURATION_MIN (default 24 hours)
    - LOCKOUT_THRESHOLD * 3+ failures (default 15+): LOCKOUT_THIRD_DURATION_MIN (default 24 hours)

    Args:
        failed_attempts: Number of consecutive failed login attempts

    Returns:
        Lock duration in minutes (0 if not locked)
    """
    if failed_attempts >= LOCKOUT_THRESHOLD * 3:
        return LOCKOUT_THIRD_DURATION_MIN  # Third+ tier (default: 24 hours)
    elif failed_attempts >= LOCKOUT_THRESHOLD * 2:
        return LOCKOUT_SECOND_DURATION_MIN  # Second tier (default: 24 hours)
    elif failed_attempts >= LOCKOUT_THRESHOLD:
        return LOCKOUT_FIRST_DURATION_MIN  # First tier (default: 60 min)
    return 0  # Not locked


def check_account_locked(
    user_id: int,
    cursor: Any
) -> Tuple[bool, Optional[int]]:
    """
    Check if an account is currently locked.

    Args:
        user_id: The user's ID
        cursor: Database cursor (psycopg2)

    Returns:
        Tuple of (is_locked, minutes_remaining)
        - is_locked: True if account is locked
        - minutes_remaining: Minutes until unlock (None if not locked)
    """
    cursor.execute("""
        SELECT failed_attempts, locked_until
        FROM common.users
        WHERE user_id = %s
    """, (user_id,))

    row = cursor.fetchone()
    if not row:
        return (False, None)

    failed_attempts = row[0] or 0
    locked_until = row[1]

    # Check if currently locked
    if locked_until:
        now = utcnow()

        # Handle naive datetime
        if locked_until.tzinfo is None:
            from datetime import timezone
            locked_until = locked_until.replace(tzinfo=timezone.utc)

        if locked_until > now:
            # Still locked
            remaining = locked_until - now
            minutes_remaining = max(1, int(remaining.total_seconds() / 60))
            logger.info(f"Account {user_id} is locked for {minutes_remaining} more minutes")
            return (True, minutes_remaining)
        else:
            # Lock expired but not cleared - will be cleared on next successful login
            logger.info(f"Account {user_id} lock has expired")
            return (False, None)

    return (False, None)


def record_failed_attempt(
    user_id: int,
    cursor: Any
) -> Tuple[int, Optional[int]]:
    """
    Record a failed login attempt and lock account if threshold reached.

    Args:
        user_id: The user's ID
        cursor: Database cursor (psycopg2)

    Returns:
        Tuple of (new_failed_count, lock_duration_minutes)
        - new_failed_count: Updated number of failed attempts
        - lock_duration_minutes: Lock duration if locked, None if not
    """
    # Increment failed attempts
    cursor.execute("""
        UPDATE common.users
        SET failed_attempts = COALESCE(failed_attempts, 0) + 1
        WHERE user_id = %s
        RETURNING failed_attempts
    """, (user_id,))

    row = cursor.fetchone()
    if not row:
        return (0, None)

    failed_attempts = row[0]

    # Check if should lock
    lock_minutes = get_lock_duration_minutes(failed_attempts)

    if lock_minutes > 0:
        # Lock the account
        locked_until = utcnow() + timedelta(minutes=lock_minutes)
        cursor.execute("""
            UPDATE common.users
            SET locked_until = %s
            WHERE user_id = %s
        """, (locked_until, user_id))

        logger.warning(
            f"Account {user_id} locked for {lock_minutes} minutes "
            f"after {failed_attempts} failed attempts"
        )
        return (failed_attempts, lock_minutes)

    logger.info(f"Account {user_id} has {failed_attempts} failed attempts")
    return (failed_attempts, None)


def reset_failed_attempts(
    user_id: int,
    cursor: Any
) -> None:
    """
    Reset failed attempts counter after successful login.

    Args:
        user_id: The user's ID
        cursor: Database cursor (psycopg2)
    """
    cursor.execute("""
        UPDATE common.users
        SET failed_attempts = 0,
            locked_until = NULL
        WHERE user_id = %s
    """, (user_id,))

    logger.info(f"Reset failed attempts for account {user_id}")
