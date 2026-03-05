# Use Python 3.12 slim for a smaller, secure base
FROM python:3.12-slim

# Prevent Python from buffering stdout/stderr and disable pip cache
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1

# Set the primary working directory
WORKDIR /app/Backend

# Install system dependencies
# We combine the lists to include postgres-client, build tools, and curl for healthchecks
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    libpq-dev \
    libssl-dev \
    curl \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# 1. Copy requirements first to leverage Docker layer caching
COPY ./Backend/requirements.txt ./

# 2. Upgrade pip and install Python dependencies
RUN python -m pip install --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# 3. Copy the rest of the application code
# Copy application code into the image
COPY ./Backend .
COPY ./scripts /app/scripts

# 4. Setup scripts and permissions
# Ensure scripts are executable and create a non-root user for security
RUN chmod +x /app/scripts/entrypoint.sh \
    && groupadd -r appuser || true \
    && useradd -r -g appuser appuser || true \
    && chown -R appuser:appuser /app

# Switch to non-root user
USER appuser

# Expose FastAPI port
EXPOSE 8000

WORKDIR /app
# # Healthcheck to ensure the container is responding
# HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
# CMD curl -f http://localhost:8000/health || exit 1

# Set the entrypoint for migrations/setup and the CMD for the server
ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["uvicorn", "Backend.fastapi_main:app", "--host", "0.0.0.0", "--port", "8000"]