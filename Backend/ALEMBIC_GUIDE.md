# Alembic Migration Guide - RxAdmin Backend

## Overview

RxAdmin Backend uses **Alembic** for database schema versioning and migrations. This allows you to track, version, and apply database changes in a structured and reproducible manner.

## Migration Setup

### File Structure
```
alembic/
├── versions/           # Migration version files
├── scripts/            # Optional SQL scripts
├── env.py              # Alembic environment configuration
├── script.py.mako      # Migration script template
└── alembic.ini         # Alembic configuration
```

### How It Works

Alembic tracks migrations through version files in `alembic/versions/`. Each migration:
1. Has an `upgrade()` function that applies changes
2. Has a `downgrade()` function that reverts changes
3. Contains revision metadata for dependency tracking

## Prerequisites

1. **PostgreSQL** installed and running
2. **.env file configured** with database credentials:
   ```
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=rxadmin
   DB_USER=postgres
   DB_PASSWORD=your_password
   ```
3. **Python virtual environment** activated with dependencies installed:
   ```bash
   pip install -r requirements.txt
   ```

## Database Setup Instructions

### Create Target Database

```bash
# Using psql or createdb
createdb rxadmin
```

### Running Migrations

#### Apply All Pending Migrations
```bash
# Activate virtual environment (Windows)
venv\Scripts\activate

# Activate virtual environment (Linux/Mac)
source venv/bin/activate

# Apply migrations
alembic upgrade head
```

#### Check Migration Status
```bash
# See current applied migration
alembic current

# See all migration history
alembic history

# See pending migrations (downgrade)
alembic history -r base:head
```

#### Rollback Migrations
```bash
# Rollback one step
alembic downgrade -1

# Rollback to specific revision
alembic downgrade <revision_id>

# Rollback all migrations
alembic downgrade base
```

#### Create New Migration
```bash
# Generate new migration file (empty template)
alembic revision -m "Description of changes"

# This creates a file like: alembic/versions/YYYYMMDD_HHMM-xxx_description.py

# Edit the file and add upgrade/downgrade logic
```

### Example: Creating a Migration

1. Generate migration:
   ```bash
   alembic revision -m "add users table"
   ```

2. Edit `alembic/versions/20260211_1000-abc123_add_users_table.py`:
   ```python
   def upgrade() -> None:
       op.create_table(
           'users',
           sa.Column('id', sa.Integer(), nullable=False),
           sa.Column('username', sa.String(), nullable=False),
           sa.Column('email', sa.String(), nullable=False),
           sa.PrimaryKeyConstraint('id')
       )

   def downgrade() -> None:
       op.drop_table('users')
   ```

3. Apply migration:
   ```bash
   alembic upgrade head
   ```

## Migration File Template

When you create a new migration, Alembic generates a file like:

```python
"""Add users table

Revision ID: abc123def456
Revises: previous_revision_id
Create Date: 2026-02-11 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'abc123def456'
down_revision: Union[str, None] = 'previous_revision_id'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add upgrade logic here
    pass


def downgrade() -> None:
    # Add downgrade logic here
    pass
```

### Common Operations in Migrations

```python
from alembic import op
import sqlalchemy as sa

# Create table
op.create_table(
    'users',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(100), nullable=False),
    sa.PrimaryKeyConstraint('id')
)

# Add column
op.add_column('users', sa.Column('email', sa.String(100)))

# Drop column
op.drop_column('users', 'email')

# Modify column type
op.alter_column('users', 'name', existing_type=sa.String(100), type_=sa.String(200))

# Add constraint
op.create_unique_constraint('uq_users_email', 'users', ['email'])

# Drop table
op.drop_table('users')

# Create index
op.create_index('idx_users_email', 'users', ['email'])

# Execute raw SQL
op.execute('CREATE SCHEMA IF NOT EXISTS myschema')
```

## Troubleshooting

### Database Connection Issues
```bash
# Verify PostgreSQL is running
pg_isready -h localhost -p 5432

# Check database exists
psql -l | grep rxadmin

# Test connection manually
psql -h localhost -U postgres -d rxadmin
```

### Migration Errors
1. Check the error message in the terminal output
2. Verify `.env` file database credentials
3. Review the migration SQL syntax
4. Check for constraint violations or data type mismatches
5. Use `alembic history` to verify applied migrations

### Reset Database Completely
```bash
# WARNING: This will delete all data!

# 1. Drop the database
dropdb rxadmin

# 2. Recreate it
createdb rxadmin

# 3. Run migrations fresh
alembic upgrade head
```

### Stamp a Revision (for existing databases)

If you have an existing database and want Alembic to track it:
```bash
# Mark current state as a specific revision
alembic stamp <revision_id>

# Example: Mark as initial
alembic stamp 001_initial
```

## Configuration

### alembic.ini
Main configuration file with:
- **script_location**: Path to alembic directory
- **file_template**: Pattern for migration filenames
- **sqlalchemy.url**: Database connection (dynamically set from .env in env.py)

### env.py
Environment setup that:
- Loads database credentials from `.env`
- Builds PostgreSQL connection string
- Configures migration context (online/offline modes)
- Handles SQL schema updates

## Best Practices

1. **Keep migrations small**: One logical change per migration
2. **Test migrations**: Apply and rollback migrations locally before committing
3. **Review SQL**: Examine generated SQL before applying to production
4. **Use descriptive names**: `add_user_email_column` instead of `v2`
5. **Write both upgrade and downgrade**: Always implement reversions
6. **Test in staging**: Run migrations in staging environment first
7. **Back up before production**: Create database backup before running migrations

## Related Files

- [alembic.ini](./alembic.ini) - Alembic configuration
- [env.py](./env.py) - Migration environment setup
- [../requirements.txt](../requirements.txt) - Python dependencies (includes alembic)
- [../Readme.md](../Readme.md) - Backend setup documentation

## Next Steps

1. Run `alembic upgrade head` to apply any pending migrations
2. Start creating migrations for your schema changes
3. Integrate migrations into your CI/CD pipeline
4. Document any custom schema changes in migration files
