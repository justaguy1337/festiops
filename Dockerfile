FROM python:3.11-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1

COPY pyproject.toml .
COPY festiops ./festiops
COPY synapse ./synapse

RUN pip install --no-cache-dir '.[postgres]'

CMD ["bash", "-c", "python -m festiops.worker & worker=$!; python -m uvicorn festiops.api:create_app --factory --host 0.0.0.0 --port ${PORT:-8000} & api=$!; trap 'kill $worker $api 2>/dev/null' EXIT; trap 'exit 0' TERM INT; wait -n"]
