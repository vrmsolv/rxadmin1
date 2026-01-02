import os
import psycopg2
from psycopg2.pool import SimpleConnectionPool
from typing import Optional, List

class Database:
    def __init__(self):
        # ✅ define values first (you cannot assign inside the function call)
        host = os.getenv("DB_HOST") 
        port = os.getenv("DB_PORT") 
        database = os.getenv("DB_NAME")
        user = os.getenv("DB_USER") 
        password = os.getenv("DB_PASSWORD") 

        if not all([host, port, database, user]):
            raise RuntimeError("Missing DB_HOST/DB_PORT/DB_NAME/DB_USER in environment")

        # ✅ now pass them correctly into the pool
        self.pool = psycopg2.pool.SimpleConnectionPool(
            1, 20,
            host=host,
            port=int(port),
            database=database,
            user=user,
            password=password
        )

        # DEBUG: print where we're connected
        conn = self.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT current_database(), current_user, inet_server_addr()::text, inet_server_port(),
                           current_setting('search_path')
                """)
                print("[DB]", cur.fetchone())

                cur.execute("""
                    SELECT nspname FROM pg_namespace
                    WHERE nspname IN ('common','asset') ORDER BY 1
                """)
                print("[DB] has schemas:", [r[0] for r in cur.fetchall()])
        finally:
            self.put_connection(conn)


    def get_connection(self):
        conn = self.pool.getconn()
        try:
            try:
                conn.rollback()
            except Exception:
                # if there's nothing to rollback, that's fine
                pass
            with conn.cursor() as cur:
                cur.execute("SET search_path TO common, asset, legacy, public")
            conn.commit()
        except Exception:
            # non-fatal; you'll just rely on default search_path
            pass
        return conn

    def put_connection(self, conn):
        self.pool.putconn(conn)

    async def fetch_one(self, sql, params=None)-> Optional[dict]:
        def _op(conn):
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, params or {})
                return cur.fetchone()
        return await self._run_in_conn(_op)

    async def fetch_all(self, sql, params=None)-> List[dict]:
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