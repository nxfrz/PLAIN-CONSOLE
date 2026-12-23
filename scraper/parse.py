"""DOM + text heuristics for SteamRIP / AnkerGames.

Extraction target per game page:
    title        — h1 → og:title → slug fallback
    cover        — og:image → post-image → first screenshot fallback
    screenshots  — every substantial <img> inside entry-content / article
    description  — "Description" section → og:description → longest paragraph
    sizes        — labeled regex → generic regex
    downloads    — file-host links (host-mapped)
"""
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

SIZE_LABEL_RE = re.compile(
    r"(?:game\s+|download\s+|total\s+)?size\s*[:\-–]\s*([\d.,]+\s*[GMKT]B)",
    re.IGNORECASE,
)
SIZE_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s?(GB|MB|TB)\b", re.IGNORECASE)
SUFFIX_RE = re.compile(
    r"\s*[-|–—]\s*(?:SteamRIP|AnkerGames?|Free Downloads?|Free PC Games?|Pre-?installed)?\s*$",
    re.IGNORECASE,
)

BOILER_PATTERNS = [
    re.compile(r"^.{0,80}?\bDownload\b.{0,40}?\bFree Download\b.{0,80}?\.", re.IGNORECASE),
    re.compile(r"\bClick (?:the )?(?:download|l)[^.]*?button[^.]*?\.", re.IGNORECASE),
    re.compile(r"\bpassword\b\s*[:=]\s*\S+", re.IGNORECASE),
    re.compile(r"\b(?:your |the )?download (?:will |should )?begin(?:s)?[^.]*?\.", re.IGNORECASE),
    re.compile(r"\bif you have any questions[^.]*?\.", re.IGNORECASE),
    re.compile(r"\bhow to install\b.*$", re.IGNORECASE | re.DOTALL),
]


def soup(html: str) -> BeautifulSoup:
    return BeautifulSoup(html, "lxml")


def meta(s, prop):
    tag = s.find("meta", attrs={"property": prop}) or s.find("meta", attrs={"name": prop})
    return tag.get("content") if tag else None


def _int(v):
    try:
        return int(str(v).strip())
    except Exception:
        return None


def _clean_desc(text):
    if not text:
        return None
    t = re.sub(r"\s+", " ", text).strip()
    for pat in BOILER_PATTERNS:
        t = pat.sub("", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t or None


def title_of(s, url=None):
    for sel in ("h1.entry-title", "h1.post-title", "h1", "title"):
        el = s.select_one(sel)
        if el:
            t = el.get_text(" ", strip=True)
            if t:
                return SUFFIX_RE.sub("", t).strip()
    og = meta(s, "og:title")
    if og:
        return SUFFIX_RE.sub("", og).strip()
    if url:
        parts = [x for x in urlparse(url).path.split("/") if x]
        if parts:
            return parts[-1].replace("-", " ").title()
    return None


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


def screenshots_of(s, base):
    """Substantial images inside the content block, deduped, absolute URLs."""
    out, seen = [], set()
    containers = []
    for sel in ("div.entry-content", "div.post-content", "article", "body"):
        c = s.select_one(sel)
        if c:
            containers.append(c)
    if not containers:
        containers = [s]

    for container in containers:
        for img in container.find_all("img"):
            src = (img.get("src") or img.get("data-src") or
                   img.get("data-lazy-src") or img.get("data-original"))
            if not src or src.startswith("data:"):
                continue
            full = urljoin(base, src)
            low = full.lower()
            if any(bad in low for bad in ("avatar", "gravatar", "emoji", "icon",
                                          "logo", "sprite", "pixel")):
                continue
            w = _int(img.get("width"))
            h = _int(img.get("height"))
            if (w is not None and w < 200) or (h is not None and h < 110):
                continue
            if full in seen:
                continue
            seen.add(full)
            out.append(full)
        if out:
            break
    return out


def sizes_of(s):
    text = s.get_text(" ", strip=True)
    seen, out = set(), []
    for m in SIZE_LABEL_RE.finditer(text):
        v = re.sub(r"\s+", " ", m.group(1)).upper().strip()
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
    # 1. "Description" heading → siblings until next heading
    for h in s.find_all(re.compile("^h[1-6]$")):
        if "description" in h.get_text(" ", strip=True).lower():
            buf = []
            sib = h.find_next_sibling()
            while sib is not None and sib.name not in ("h1", "h2", "h3"):
                txt = sib.get_text(" ", strip=True)
                if txt:
                    buf.append(txt)
                sib = sib.find_next_sibling()
            joined = _clean_desc(" ".join(buf))
            if joined and len(joined) > 40:
                return joined

    # 2. og:description
    og = meta(s, "og:description")
    if og and len(og.strip()) > 40:
        cleaned = _clean_desc(og.strip())
        if cleaned and len(cleaned) > 40:
            return cleaned

    # 3. longest reasonable paragraph
    paras = s.select("div.entry-content p, div.post-content p, article p")
    best = ""
    for p in paras:
        t = p.get_text(" ", strip=True)
        c = _clean_desc(t)
        if c and 60 <= len(c) <= 1400 and len(c) > len(best):
            best = c
    if best:
        return best

    # 4. last-resort: any sentence over 40 chars
    for p in paras:
        c = _clean_desc(p.get_text(" ", strip=True))
        if c and len(c) > 40:
            return c
    return None


def download_links(s, base):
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
