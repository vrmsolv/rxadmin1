#!/bin/bash
set -e

echo "Starting RxPlan Admin Backend..."

# Determine the application directory (works in Docker and locally)
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
APP_DIR="$(dirname "$SCRIPT_DIR")"
BACKEND_DIR="$APP_DIR/Backend"

# ================================================
# Database Readiness Check
# ================================================
DB_HOST=${DB_HOST:-localhost}
DB_PORT=${DB_PORT:-5432}
DB_NAME=${DB_NAME:-rxasset}
DB_USER=${DB_USER:-postgres}
DB_PASSWORD=${DB_PASSWORD:-password}

echo "Waiting for database at $DB_HOST:$DB_PORT..."

until PGPASSWORD="$DB_PASSWORD" psql -h "$DB_HOST" -U "$DB_USER" -d "$DB_NAME" -c '\q' 2>/dev/null; do
  echo "Database is unavailable - sleeping..."
  sleep 2
done

echo "Database is up - proceeding..."

# ================================================
# Database Initialization
# ================================================
echo "Initializing database..."

# Navigate to Backend directory for alembic commands
cd "$BACKEND_DIR"

# Run initial alembic check
echo "Checking current alembic version..."
alembic current

# Run database migrations
echo "Running database migrations..."
alembic upgrade head

# Seed initial data with SQL script
echo "Seeding database with auth data..."
PGPASSWORD="$DB_PASSWORD" psql -h "$DB_HOST" -U "$DB_USER" -d "$DB_NAME" -f "$BACKEND_DIR/alembic/scripts/auth_seed_inserts.sql"

echo "Database initialization complete!"

# ================================================
# Start Application
# ================================================
cd "$APP_DIR"
echo "Starting application..."
exec "$@"
