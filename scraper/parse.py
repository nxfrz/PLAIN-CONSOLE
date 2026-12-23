"""DOM + text heuristics shared by both source scrapers."""
import re
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

HOST_HINTS = {
    "datanodes.": "datanodes", "gofile.io": "gofile", "1fichier.": "1fichier",
    "mega.nz": "mega", "pixeldrain.": "pixeldrain", "drive.google.": "gdrive",
    "mediafire.": "mediafire", "workupload.": "workupload", "akirabox.": "akirabox",
    "fileditch.": "fileditch", "bulkydrive.": "bulkydrive", "dropbox.": "dropbox",
    "send.now": "sendnow", "filespayout.": "filespayout", "bowfile.": "bowfile",
    "uploadhaven.": "uploadhaven", "krakenfiles.": "krakenfiles", "hexupload.": "hexupload",
    "fikper.": "fikper", "mixdrop.": "mixdrop", "vikingfile.": "vikingfile",
    "ddownload.": "ddownload", "rapidgator.": "rapidgator", "nitroflare.": "nitroflare",
}

# Labeled "Size:" beats generic regex
SIZE_LABEL_RE = re.compile(
    r"(?:game\s+|download\s+|total\s+)?size\s*[:\-–]\s*([\d.,]+\s*[GMKT]B)",
    re.IGNORECASE,
)
SIZE_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s?(GB|MB|TB)\b", re.IGNORECASE)
SUFFIX_RE = re.compile(r"\s*[-|–—]\s*(?:SteamRIP|AnkerGames?|Free Downloads?)\s*$",
                       re.IGNORECASE)


def soup(html: str) -> BeautifulSoup:
    return BeautifulSoup(html, "lxml")


def meta(s, prop):
    tag = s.find("meta", attrs={"property": prop}) or s.find("meta", attrs={"name": prop})
    return tag.get("content") if tag else None


def title_of(s):
    for sel in ("h1.entry-title", "h1.post-title", "h1", "title"):
        el = s.select_one(sel)
        if el and el.get_text(strip=True):
            return SUFFIX_RE.sub("", el.get_text(strip=True)).strip()
    og = meta(s, "og:title")
    return SUFFIX_RE.sub("", og).strip() if og else None


def cover_of(s):
    og = meta(s, "og:image")
    if og:
        return og
    for sel in ("article img.wp-post-image", "div.entry-content img",
                "article img", "img.wp-post-image"):
        img = s.select_one(sel)
        if img and img.get("src"):
            return img["src"]
    return None


def sizes_of(s):
    """Labeled sizes first, generic regex fallback. Deduped in order of appearance."""
    text = s.get_text(" ", strip=True)
    seen, out = set(), []
    for m in SIZE_LABEL_RE.finditer(text):
        v = m.group(1).replace(" ", " ").upper().strip()
        if v not in seen:
            seen.add(v)
            out.append(v)
    if out:
        return out
    for m in SIZE_RE.finditer(text):
        v = f"{m.group(1)} {m.group(2).upper()}"
        if v not in seen:
            seen.add(v)
            out.append(v)
    return out


def description_of(s):
    og = meta(s, "og:description")
    if og and len(og.strip()) > 20:
        return og.strip()
    paras = s.select("div.entry-content p, article p")
    best = ""
    for p in paras:
        t = p.get_text(" ", strip=True)
        if len(t) > len(best) and 60 <= len(t) <= 900:
            best = t
    if best:
        return best
    for p in paras:
        t = p.get_text(" ", strip=True)
        if len(t) > 30:
            return t
    return None


def download_links(s, base):
    """External file-host links on a page, in DOM order."""
    out, seen = [], set()
    for a in s.find_all("a", href=True):
        href = a["href"]
        full = urljoin(base, href)
        low = full.lower()
        host = None
        for hint, name in HOST_HINTS.items():
            if hint in low:
                host = name
                break
        if not host or full in seen:
            continue
        seen.add(full)
        out.append({
            "host": host,
            "url": full,
            "label": (a.get_text(" ", strip=True) or "")[:120],
        })
    return out
