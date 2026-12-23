#!/usr/bin/env python3
"""Unified CLI: scrape SteamRIP or AnkerGames catalog to JSON."""
import argparse
import json
import os
import sys
from datetime import datetime, timezone

from scraper.http import PoliteSession
from scraper import steamrip, ankergames

SOURCES = {"steamrip": steamrip, "ankergames": ankergames}


def main():
    ap = argparse.ArgumentParser(description="Scrape game catalogs to JSON.")
    ap.add_argument("source", choices=list(SOURCES))
    ap.add_argument("-o", "--output", default=None)
    ap.add_argument("-p", "--pages", type=int, default=3,
                    help="listing pages to walk (default 3)")
    ap.add_argument("--max-games", type=int, default=500,
                    help="hard cap on games extracted (default 500)")
    ap.add_argument("--base", default=None, help="override source base URL")
    ap.add_argument("--delay", type=float, default=1.5)
    ap.add_argument("--sitemap", action="store_true",
                    help="skip listing walk, go straight to sitemap.xml")
    ap.add_argument("--incremental", action="store_true",
                    help="merge with existing output instead of overwriting")
    args = ap.parse_args()

    mod = SOURCES[args.source]
    base = args.base or mod.BASE
    output = args.output or f"{args.source}.json"

    sess = PoliteSession(delay=args.delay)
    print(f"[+] scraping {args.source} @ {base}", file=sys.stderr)
    items = mod.scrape(sess, base, pages=args.pages,
                       max_games=args.max_games,
                       use_sitemap=args.sitemap)
    print(f"[+] collected {len(items)} games", file=sys.stderr)

    payload = {
        "source": args.source,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
        "count": len(items),
        "games": items,
    }

    if args.incremental and os.path.exists(output):
        with open(output) as f:
            prev = json.load(f)
        seen = {g["url"] for g in prev.get("games", [])}
        merged = prev.get("games", []) + [g for g in items if g["url"] not in seen]
        payload["games"] = merged
        payload["count"] = len(merged)

    with open(output, "w") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"[+] wrote {output}", file=sys.stderr)


if __name__ == "__main__":
    main()
