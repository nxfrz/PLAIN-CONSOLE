"""WordPress-style catalog walker + sitemap fallback + 2-hop download interstitial."""
import re
from urllib.parse import urljoin, urlparse

from lxml import etree

from . import parse

# Non-game paths — block early.
BLOCKLIST = re.compile(
    r"/(?:about|contact|privacy|policy|terms|dmca|report|abuse|donate|faq|"
    r"request|requests|request-game|how-to-download|how-to-install|"
    r"search|login|register|signin|author|tag|category|feed|"
    r"wp-[^/]+|page|comment|dashboard|profile|account|tags|category|"
    r"reviews?|news|blog)(?:/|$)",
    re.IGNORECASE,
)
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,}$", re.IGNORECASE)


def listing_urls(base, pages, pattern="/page/{n}/"):
    base = base.rstrip("/")
    yield base + "/"
    for i in range(2, pages + 1):
        yield base + pattern.format(n=i)


def _norm(url):
    p = urlparse(url)
    return f"{p.scheme}://{p.netloc}{p.path.rstrip('/')}".lower()


def _clean(url):
    p = urlparse(url)
    return f"{p.scheme}://{p.netloc}{p.path}"


def _looks_like_game_slug(url):
    p = urlparse(url)
    if BLOCKLIST.search(p.path):
        return False
    parts = [x for x in p.path.split("/") if x]
    if not parts or len(parts) > 2:
        return False
    return bool(SLUG_RE.match(parts[-1]))


def _enumerate_game_urls(s, base):
    host = urlparse(base).netloc.lower()
    out = {}
    # Tier 1: post-title anchors — the reliable signal on WP catalogs.
    for sel in ("h2.entry-title a", "h3.entry-title a",
                "h2.post-title a", "h3.post-title a",
                "article h2 a", "article h3 a"):
        for a in s.select(sel):
            href = a.get("href")
            if not href:
                continue
            full = urljoin(base, href)
            if urlparse(full).netloc.lower() != host:
                continue
            clean = _clean(full)
            if _looks_like_game_slug(clean):
                out[_norm(clean)] = clean
        if out:
            return out
    # Tier 2: every anchor, slug-filtered.
    for a in s.find_all("a", href=True):
        full = urljoin(base, a["href"])
        if urlparse(full).netloc.lower() != host:
            continue
        clean = _clean(full)
        if _looks_like_game_slug(clean):
            out[_norm(clean)] = clean
    return out


def _sitemap_urls(sess, base):
    """Fallback: enumerate post URLs from common WordPress sitemaps."""
    candidates = ["/sitemap_index.xml", "/sitemap.xml",
                  "/wp-sitemap.xml", "/sitemap-index.xml"]
    found = {}
    for path in candidates:
        try:
            xml = sess.get(base.rstrip("/") + path)
        except Exception:
            continue
        try:
            root = etree.fromstring(xml.encode("utf-8"))
        except Exception:
            continue
        # Sitemap index → recurse into children
        locs = [el.text for el in root.iter() if el.tag.endswith("loc") and el.text]
        children = [u for u in locs if u.endswith(".xml")]
        posts = [u for u in locs if not u.endswith(".xml")]
        for child in children[:20]:
            try:
                cx = etree.fromstring(sess.get(child).encode("utf-8"))
                posts += [el.text for el in cx.iter()
                          if el.tag.endswith("loc") and el.text]
            except Exception:
                continue
        for u in posts:
            if _looks_like_game_slug(u):
                found[_norm(u)] = _clean(u)
        if found:
            return found
    return found


def _follow_interstitial(sess, s, page_url, depth=2):
    """Follow up to 2 'Download' hops until host links appear."""
    if depth <= 0:
        return []
    strong, weak = [], []
    for a in s.find_all("a", href=True):
        label = (a.get_text(" ", strip=True) or "").lower()
        cls = " ".join(a.get("class") or []).lower()
        href = a["href"].lower()
        nxt = urljoin(page_url, a["href"])
        if nxt == page_url or nxt.lower().startswith("javascript:"):
            continue
        if "-download" in href or "/download/" in href or "/download-" in href:
            strong.append(nxt)
        elif any(k in label for k in
                 ("download", "go to download", "get download", "mirror", "free download")):
            strong.append(nxt)
        elif "download" in cls or "/go/" in href or "/link/" in href:
            weak.append(nxt)

    for nxt in strong + weak:
        try:
            isoup = parse.soup(sess.get(nxt))
        except Exception:
            continue
        hosts = parse.download_links(isoup, nxt)
        if hosts:
            return hosts
        more = _follow_interstitial(sess, isoup, nxt, depth - 1)
        if more:
            return more
    return []


def _extract(sess, url):
    s = parse.soup(sess.get(url))
    dl = parse.download_links(s, url)
    if not dl:
        dl = _follow_interstitial(sess, s, url)
    sizes = parse.sizes_of(s)
    title = parse.title_of(s)
    if not title:
        # derive from slug
        part = [x for x in urlparse(url).path.split("/") if x][-1]
        title = part.replace("-", " ").title()
    return {
        "title": title,
        "url": url,
        "cover": parse.cover_of(s),
        "size": sizes[0] if sizes else None,
        "sizes": sizes,
        "description": parse.description_of(s),
        "downloads": dl,
    }


def scrape(sess, source, base, pages=3, max_games=500,
           use_sitemap=False, pagination="/page/{n}/"):
    urls = {}
    if not use_sitemap:
        for lu in listing_urls(base, pages, pagination):
            print(f"  [listing] {lu}")
            try:
                s = parse.soup(sess.get(lu))
                found = _enumerate_game_urls(s, base)
                print(f"            +{len(found)} slugs")
                urls.update(found)
            except Exception as e:
                print(f"  [!] listing failed: {lu}: {e}")
                break

    if not urls or use_sitemap:
        print(f"  [sitemap] probing {base}/sitemap*.xml")
        urls = _sitemap_urls(sess, base)
        print(f"            +{len(urls)} slugs from sitemap")

    items = []
    for i, u in enumerate(sorted(urls.values()), 1):
        if len(items) >= max_games:
            print(f"  [cap] reached max_games={max_games}, stopping")
            break
        print(f"  [game {i:>4}] {u}")
        try:
            g = _extract(sess, u)
            g["source"] = source
            if not (g["downloads"] or g["sizes"]):
                print("            (drop: no download/size signal)")
                continue
            items.append(g)
        except Exception as e:
            print(f"  [!] game failed: {u}: {e}")
    return items
