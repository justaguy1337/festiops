"""Extract explicitly labelled planning inputs from untrusted local documents."""

import base64
import csv
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import PurePath
import re


def extract_document(name: str, encoded: str) -> dict:
    try:
        raw = base64.b64decode(encoded, validate=True)
    except ValueError as error:
        raise ValueError("Invalid base64 document") from error
    if not raw or len(raw) > 2_000_000:
        raise ValueError("Document must contain 1 to 2,000,000 bytes")
    extension = PurePath(name).suffix.lower()
    if extension == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(raw))
        if reader.is_encrypted or len(reader.pages) > 50:
            raise ValueError("Use an unencrypted PDF with at most 50 pages")
        pages = [(number, page.extract_text() or "") for number, page in enumerate(reader.pages, 1)]
    elif extension in (".txt", ".md", ".csv"):
        pages = [(None, raw.decode("utf-8-sig"))]
    else:
        raise ValueError("Use TXT, Markdown, CSV or PDF")
    observations = []
    for page, text in pages:
        if extension == ".csv":
            pairs = [(row.get("field", ""), row.get("value", "")) for row in csv.DictReader(StringIO(text))]
        else:
            pairs = re.findall(r"(?im)^\s*(attendees|budget_inr|start)\s*:\s*([^\r\n]+)$", text)
        for key, value in pairs:
            key, value = key.strip().lower(), value.strip()
            if key in ("attendees", "budget_inr") and re.fullmatch(r"[0-9]{1,9}", value):
                value = int(value)
                if key == "attendees" and value == 0:
                    continue
            elif key == "start" and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", value):
                pass
            else:
                continue
            observations.append({"field": key, "value": value, "page": page})
    return {"name": PurePath(name).name, "sha256": sha256(raw).hexdigest(), "observations": observations}
