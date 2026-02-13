# Multi-stage build for admin backend
FROM python:3.12-slim

# Install system dependencies
RUN apt-get update && apt-get install -y \
    postgresql-client \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy the entire admin folder
COPY rxadmin/ .

# Install Python dependencies
RUN pip install --no-cache-dir -r Backend/requirements.txt

# Create scripts directory
RUN mkdir -p /app/scripts

# Copy entrypoint script
COPY rxadmin/scripts/entrypoint.sh /app/scripts/

# Make script executable
RUN chmod +x /app/scripts/entrypoint.sh

# Expose port
EXPOSE 8000

# Set entrypoint and default command
ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["uvicorn", "Backend.fastapi_main:app", "--host", "0.0.0.0", "--port", "8000"]
