# Backend/services/password_service.py
"""
Password Service

Handles password expiration checks, warnings, and password history.
LDAP users are exempt (their passwords are managed by the hospital).

Usage:
    from services.password_service import (
        check_password_expiration,
        check_password_history,
        save_password_to_history,
    )

    # Check expiration
    is_expired, days_left, warning = check_password_expiration(
        password_changed_at=user.password_changed_at,
        auth_method=user.auth_method
    )

    # Check if new password was used recently
    is_reused = check_password_history(user_id, new_password, cursor)

    # Save current password to history before changing
    save_password_to_history(user_id, old_hash, updated_by, cursor)
"""

import logging
import bcrypt
from datetime import datetime, timedelta
from typing import Optional, Tuple, Any

from Backend.modules.common.config import (
    PASSWORD_EXPIRES_DAYS,
    PASSWORD_WARNING_DAYS,
    PASSWORD_HISTORY_COUNT,
    utcnow,
)

logger = logging.getLogger(__name__)


def check_password_expiration(
    password_changed_at: Optional[datetime],
    auth_method: str = 'local'
) -> Tuple[bool, Optional[int], Optional[str]]:
    """
    Check if password is expired or expiring soon.

    Args:
        password_changed_at: When the password was last changed (timezone-aware or naive)
        auth_method: Authentication method ('local' or 'ldap')

    Returns:
        Tuple of (is_expired, days_until_expiry, warning_message)
        - is_expired: True if password has expired and user must change it
        - days_until_expiry: Days until password expires (None if exempt)
        - warning_message: Warning message to show user (None if no warning needed)

    Examples:
        # Fresh password (70 days old)
        >>> check_password_expiration(datetime.now() - timedelta(days=70), 'local')
        (False, 20, None)

        # Expiring soon (85 days old)
        >>> check_password_expiration(datetime.now() - timedelta(days=85), 'local')
        (False, 5, "Your password expires in 5 days")

        # Expired (100 days old)
        >>> check_password_expiration(datetime.now() - timedelta(days=100), 'local')
        (True, 0, "Your password has expired")

        # LDAP user (exempt)
        >>> check_password_expiration(datetime.now() - timedelta(days=100), 'ldap')
        (False, None, None)
    """
    # LDAP users are exempt - their passwords are managed by the hospital
    if auth_method == 'ldap':
        return (False, None, None)

    # If no password_changed_at, treat as expired (force user to set password)
    if not password_changed_at:
        logger.warning("User has no password_changed_at, treating as expired")
        return (True, 0, "Password change required")

    # Calculate password age
    now = utcnow()

    # Handle naive datetime (no timezone) - assume UTC
    if password_changed_at.tzinfo is None:
        from datetime import timezone
        password_changed_at = password_changed_at.replace(tzinfo=timezone.utc)

    password_age = now - password_changed_at
    days_until_expiry = PASSWORD_EXPIRES_DAYS - password_age.days

    # Check if expired
    if days_until_expiry <= 0:
        logger.info(f"Password expired {abs(days_until_expiry)} days ago")
        return (True, 0, "Your password has expired")

    # Check if warning needed
    warning = None
    for warning_days in sorted(PASSWORD_WARNING_DAYS, reverse=True):
        if days_until_expiry <= warning_days:
            if days_until_expiry == 1:
                warning = "Your password expires tomorrow"
            else:
                warning = f"Your password expires in {days_until_expiry} days"
            break

    return (False, days_until_expiry, warning)


def get_password_expiry_date(password_changed_at: Optional[datetime]) -> Optional[datetime]:
    """
    Get the date when password will expire.

    Args:
        password_changed_at: When the password was last changed

    Returns:
        Expiry date or None if no password_changed_at
    """
    if not password_changed_at:
        return None

    return password_changed_at + timedelta(days=PASSWORD_EXPIRES_DAYS)


# =============================================================================
# Password History
# =============================================================================
# Uses existing common.password_history table to prevent password reuse.
#
# Implementation: Option A - Keep All History
# - All password hashes are stored indefinitely
# - Query retrieves last N passwords for comparison
# - Pros: Full audit trail, easy to change N later, no data loss
# - Cons: Table grows over time (negligible for most use cases)
#
# Alternative: Option B - Keep Only N Rows (not implemented)
# - Delete oldest entry when inserting new one if count > N
# - Pros: Fixed table size
# - Cons: Lose history if N increases, more complex logic
# =============================================================================


def check_password_history(
    user_id: int,
    new_password: str,
    cursor: Any
) -> bool:
    """
    Check if new password matches any of the user's last N passwords.

    Args:
        user_id: The user's ID
        new_password: The new password (plaintext) to check
        cursor: Database cursor (psycopg2)

    Returns:
        True if password was used recently (should be rejected)
        False if password is OK to use

    Example:
        >>> if check_password_history(user_id, new_password, cursor):
        ...     return {"error": "Cannot reuse recent passwords"}
    """
    # Get last N password hashes for this user
    cursor.execute("""
        SELECT password_hash
        FROM common.password_history
        WHERE user_id = %s
        ORDER BY set_dt DESC
        LIMIT %s
    """, (user_id, PASSWORD_HISTORY_COUNT))

    rows = cursor.fetchall()

    # Check each historical hash
    for (stored_hash,) in rows:
        if stored_hash:
            try:
                # bcrypt.checkpw expects bytes
                if bcrypt.checkpw(
                    new_password.encode('utf-8'),
                    stored_hash.encode('utf-8')
                ):
                    logger.info(f"Password reuse detected for user {user_id}")
                    return True
            except Exception as e:
                # Log but don't fail - hash might be corrupted
                logger.warning(f"Error checking password hash: {e}")
                continue

    return False


def save_password_to_history(
    user_id: int,
    password_hash: str,
    updated_by: str,
    cursor: Any
) -> None:
    """
    Save a password hash to history before changing to a new password.

    Should be called BEFORE updating the user's password_hash.

    Args:
        user_id: The user's ID
        password_hash: The current password hash (before change)
        updated_by: Who is making the change (email or 'system')
        cursor: Database cursor (psycopg2)

    Example:
        >>> # Before changing password:
        >>> save_password_to_history(user_id, user.password_hash, user.email, cursor)
        >>> # Then update the password:
        >>> cursor.execute("UPDATE users SET password_hash = %s ...", (new_hash,))
    """
    cursor.execute("""
        INSERT INTO common.password_history (user_id, password_hash, set_dt, updated_by)
        VALUES (%s, %s, NOW(), %s)
    """, (user_id, password_hash, updated_by))

    logger.info(f"Saved password to history for user {user_id}")
