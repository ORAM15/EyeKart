"""Summarise an English Google Search Console Performance CSV ZIP locally.

Only aggregate results are printed. Raw queries, URLs and files are never exported.
Use the separate Page indexing report to check index coverage.
"""
import argparse
import csv
import io
import json
import re
import zipfile
from pathlib import PurePosixPath


def rows(archive, filename):
    matches = [f for f in archive.infolist() if PurePosixPath(f.filename).name.lower() == filename.lower()]
    if len(matches) != 1 or matches[0].file_size > 12_000_000:
        raise ValueError(f"Expected one {filename} under 12 MB in the Performance export.")
    with archive.open(matches[0]) as zipped:
        data = csv.DictReader(io.TextIOWrapper(zipped, encoding="utf-8-sig", newline=""))
        if not {"Clicks", "Impressions"}.issubset(data.fieldnames or ()):
            raise ValueError("Choose an English Search Console Performance CSV export.")
        yield from data


def add(bucket, row):
    for key in ("Clicks", "Impressions"):
        count = row[key].replace(",", "").strip()
        if not count.isdecimal():
            raise ValueError("Unexpected count in the CSV. Expected whole numbers.")
        bucket[key] = bucket.get(key, 0) + int(count)


def aggregate(archive):
    result = {"Total": {}, "Kenya": {}, "Spexlens": {}, "EyeKart": {}, "Other reported queries": {}}
    for row in rows(archive, "Chart.csv"):
        add(result["Total"], row)
    for row in rows(archive, "Countries.csv"):
        if row["Country"].strip().lower() == "kenya":
            add(result["Kenya"], row)
    for row in rows(archive, "Queries.csv"):
        query = re.sub(r"[^a-z0-9]", "", row["Top queries"].lower())
        segment = "Spexlens" if "spexlens" in query else "EyeKart" if "eyekart" in query else "Other reported queries"
        add(result[segment], row)
    for item in result.values():
        if item:
            item["CTR %"] = round(100 * item["Clicks"] / item["Impressions"], 2) if item["Impressions"] else None
    return {key: value or None for key, value in result.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export_zip")
    try:
        with zipfile.ZipFile(parser.parse_args().export_zip) as archive:
            print(json.dumps(aggregate(archive), indent=2))
    except (zipfile.BadZipFile, OSError, KeyError, ValueError, RuntimeError, csv.Error):
        parser.error("Use the unmodified English Performance CSV ZIP with Chart, Countries and Queries.")
