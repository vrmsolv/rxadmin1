"""
Synchronous Database Connection Pool (psycopg2)

Used by auth/user services.
All configuration imported from centralized config module.
"""

import asyncio
import logging
from contextvars import ContextVar
from typing import Optional, List

import psycopg2
from psycopg2.pool import SimpleConnectionPool
from psycopg2.extras import RealDictCursor

from Backend.modules.common.config import (
    DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DB_SEARCH_PATH
)

logger = logging.getLogger(__name__)

# Context variable for transaction connection
_current_conn: ContextVar[Optional[psycopg2.extensions.connection]] = ContextVar('_current_conn', default=None)


class Database:
    def __init__(self):
        if not all([DB_HOST, DB_PORT, DB_NAME, DB_USER]):
            raise RuntimeError("Missing DB_HOST/DB_PORT/DB_NAME/DB_USER in environment")

        self.pool = SimpleConnectionPool(
            1, 20,
            host=DB_HOST,
            port=int(DB_PORT),
            database=DB_NAME,
            user=DB_USER,
            password=DB_PASSWORD
        )

        # Verify connection on startup
        conn = self.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT current_database(), current_user, inet_server_addr()::text, inet_server_port(),
                           current_setting('search_path')
                """)
                logger.info("DB connection: %s", cur.fetchone())

                cur.execute("""
                    SELECT nspname FROM pg_namespace
                    WHERE nspname IN ('common','asset') ORDER BY 1
                """)
                logger.info("DB schemas available: %s", [r[0] for r in cur.fetchall()])
        finally:
            self.put_connection(conn)

    def get_connection(self):
        conn = self.pool.getconn()

        # If pool returned a closed connection, discard and get fresh one
        if getattr(conn, "closed", 1) != 0:
            try:
                self.pool.putconn(conn, close=True)
            except Exception:
                pass
            conn = self.pool.getconn()

        # Clear any pending transaction and set search_path
        try:
            conn.rollback()
            with conn.cursor() as cur:
                cur.execute(f"SET search_path TO {DB_SEARCH_PATH}")
            conn.commit()
        except Exception as e:
            # Connection might be stale - try to get a fresh one
            logger.warning(f"Connection error, getting fresh connection: {e}")
            try:
                self.pool.putconn(conn, close=True)
            except Exception:
                pass
            conn = self.pool.getconn()
            # Set search_path on fresh connection
            try:
                with conn.cursor() as cur:
                    cur.execute(f"SET search_path TO {DB_SEARCH_PATH}")
                conn.commit()
            except Exception as e2:
                logger.error(f"Failed to set search_path on fresh connection: {e2}")

        return conn

    def put_connection(self, conn):
        if conn is None:
            return
        try:
            # psycopg2: conn.closed == 0 means open
            if getattr(conn, "closed", 1) != 0:
                # Already closed/broken - discard from pool
                self.pool.putconn(conn, close=True)
            else:
                self.pool.putconn(conn)
        except Exception:
            # Worst case: try to discard it
            try:
                self.pool.putconn(conn, close=True)
            except Exception:
                pass

    async def fetch_one(self, sql, params=None) -> Optional[dict]:
        def _op(conn):
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, params or {})
                return cur.fetchone()
        return await self._run_in_conn(_op)

    async def fetch_all(self, sql, params=None) -> List[dict]:
        def _op(conn):
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, params or {})
                return cur.fetchall() or []
        return await self._run_in_conn(_op)

    async def execute(self, sql, params=None) -> int:
        def _op(conn):
            with conn.cursor() as cur:
                cur.execute(sql, params or {})
                return cur.rowcount
        return await self._run_in_conn(_op)

    def transaction(self):
        db = self

        class _Txn:
            async def __aenter__(self_inner):
                self_inner.conn = db.get_connection()
                self_inner.token = _current_conn.set(self_inner.conn)
                return self_inner

            async def __aexit__(self_inner, exc_type, exc, tb):
                try:
                    if exc_type:
                        self_inner.conn.rollback()
                    else:
                        self_inner.conn.commit()
                finally:
                    _current_conn.reset(self_inner.token)
                    db.put_connection(self_inner.conn)

        return _Txn()

    async def _run_in_conn(self, fn):
        tx_conn = _current_conn.get()
        if tx_conn is not None:
            def _tx_op():
                return fn(tx_conn)
            return await asyncio.to_thread(_tx_op)

        def _op():
            conn = self.get_connection()
            try:
                result = fn(conn)
                conn.commit()
                return result
            except Exception:
                conn.rollback()
                raise
            finally:
                self.put_connection(conn)

        return await asyncio.to_thread(_op)
