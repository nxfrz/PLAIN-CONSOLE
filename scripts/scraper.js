// language: JavaScript, file: scripts/scraper.js, target: Node.js 18+
// dependencies: puppeteer, axios, fs-extra, cheerio
// *projet PLAIN-CONSOLE — catalogue + téléchargement réel des jeux*

const puppeteer = require('puppeteer');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const { URL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const CATALOG_DIR = path.join(ROOT, 'catalog');
const DOWNLOAD_DIR = path.join(ROOT, 'downloads');
const CATALOG_FILE = path.join(CATALOG_DIR, 'games.json');

const SITES = [
  { name: 'AnkerGames', listUrl: 'https://ankergames.net/games-list' },
  { name: 'SteamRIP', listUrl: 'https://steamrip.com/' },
];

// Hosts de fichiers reconnus comme liens de téléchargement directs
const FILE_HOSTS = [
  '1fichier.com', 'mega.nz', 'drive.google.com', 'pixeldrain.com',
  'mediafire.com', 'gofile.io', 'qiwi.gg', 'buzzheavier.com',
  'workupload.com', 'datanodes.to', 'krakenfiles.com',
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min = 800, max = 2200) => delay(min + Math.random() * (max - min));

function slugify(str) {
  return str
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------
// BROWSER SETUP
// ---------------------------------------------------------
async function makeBrowser() {
  return puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
    ],
  });
}

async function preparePage(browser) {
  const page = await browser.newPage();
  await page.setUserAgent(USER_AGENT);
  await page.setViewport({ width: 1366, height: 900 });

  // Anti-détection basique
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });

  // Bloque images/CSS/fonts pour aller vite
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const t = req.resourceType();
    if (['image', 'stylesheet', 'font', 'media'].includes(t)) req.abort();
    else req.continue();
  });

  return page;
}

// ---------------------------------------------------------
// CATALOGUE — ANKERGAMES (scroll infini + DOM)
// ---------------------------------------------------------
async function scrapeAnkerGames(browser) {
  console.log('\n[AnkerGames] Collecte du catalogue...');
  const page = await preparePage(browser);

  await page.goto(SITES[0].listUrl, {
    waitUntil: 'networkidle2',
    timeout: 60000,
  });
  await delay(3000);

  // Scroll jusqu'à stabilisation
  let prevHeight = 0;
  let stagnant = 0;
  for (let i = 0; i < 200; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await delay(1800);
    const h = await page.evaluate(() => document.body.scrollHeight);
    if (h === prevHeight) {
      if (++stagnant >= 3) break;
    } else {
      stagnant = 0;
    }
    prevHeight = h;
  }

  const games = await page.evaluate(() => {
    const seen = new Set();
    const out = [];
    document.querySelectorAll('a[href*="/game/"]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (!href.includes('/game/')) return;
      const abs = href.startsWith('http') ? href : 'https://ankergames.net' + (href.startsWith('/') ? '' : '/') + href;
      if (seen.has(abs)) return;
      seen.add(abs);

      const titleEl = a.querySelector('h2, h3, .title, .game-title');
      let title = titleEl ? titleEl.innerText.trim() : '';
      if (!title) {
        const txt = (a.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
        title = txt[0] || '';
      }
      if (title && title.length > 1) out.push({ title, url: abs });
    });
    return out;
  });

  await page.close();
  console.log(`[AnkerGames] ${games.length} jeux trouvés`);
  return games.map((g) => ({ ...g, source: 'AnkerGames' }));
}

// ---------------------------------------------------------
// CATALOGUE — STEAMRIP (pagination WordPress)
// ---------------------------------------------------------
async function scrapeSteamRIP(browser) {
  console.log('\n[SteamRIP] Collecte du catalogue...');
  const page = await preparePage(browser);

  const collected = [];
  let current = 1;
  const MAX_PAGES = 200;
  const seen = new Set();

  while (current <= MAX_PAGES) {
    const url =
      current === 1
        ? SITES[1].listUrl
        : `https://steamrip.com/page/${current}/`;
    console.log(`  -> page ${current}`);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await jitter(1200, 2400);

      const batch = await page.evaluate(() => {
        const results = [];
        const articles = document.querySelectorAll('article, .post, .game-card, .entry');
        articles.forEach((art) => {
          const linkEl = art.querySelector('h2 a, h3 a, .entry-title a, a.title');
          if (!linkEl) return;
          const href = linkEl.href;
          if (!href || href.includes('/category/') || href.includes('/tag/')) return;
          results.push({ title: linkEl.innerText.trim(), url: href });
        });
        return results;
      });

      if (batch.length === 0) break;

      let added = 0;
      for (const g of batch) {
        if (seen.has(g.url)) continue;
        seen.add(g.url);
        collected.push({ ...g, source: 'SteamRIP' });
        added++;
      }
      console.log(`     ${added} nouveaux`);
      if (added === 0) break;

      const hasNext = await page.evaluate(() => {
        const btn = document.querySelector('a.next, .pagination .next, .nav-links .next');
        return !!btn && !btn.classList.contains('disabled');
      });
      if (!hasNext) break;
      current++;
    } catch (err) {
      console.error(`  !! page ${current} échec: ${err.message}`);
      break;
    }
  }

  await page.close();
  console.log(`[SteamRIP] ${collected.length} jeux trouvés`);
  return collected;
}

// ---------------------------------------------------------
// EXTRACTION DU LIEN DE TÉLÉCHARGEMENT DEPUIS UNE PAGE JEU
// ---------------------------------------------------------
async function findDownloadLink(browser, gamePageUrl) {
  const page = await preparePage(browser);
  try {
    await page.goto(gamePageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await jitter(1500, 3000);

    // 1. Cherche les liens directs vers les hébergeurs connus
    let candidates = await page.evaluate((hosts) => {
      const out = [];
      document.querySelectorAll('a[href]').forEach((a) => {
        const href = a.href;
        if (hosts.some((h) => href.includes(h))) {
          out.push({ href, label: (a.innerText || '').trim() });
        }
      });
      return out;
    }, FILE_HOSTS);

    // 2. Si rien, on cherche un bouton "Download" et on clique
    if (candidates.length === 0) {
      const btnSelectors = [
        'a[href*="download"]',
        'button.download',
        '.download-btn',
        'a:has-text("Download")',
      ];
      for (const sel of btnSelectors) {
        const found = await page.$(sel);
        if (found) {
          await found.click().catch(() => {});
          await delay(3000);
          candidates = await page.evaluate((hosts) => {
            const out = [];
            document.querySelectorAll('a[href]').forEach((a) => {
              if (hosts.some((h) => a.href.includes(h)))
                out.push({ href: a.href, label: (a.innerText || '').trim() });
            });
            return out;
          }, FILE_HOSTS);
          if (candidates.length) break;
        }
      }
    }

    // 3. Suit la redirection vers l'URL finale
    if (candidates.length) {
      const target = candidates[0].href;
      try {
        await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const finalUrl = page.url();
        return finalUrl;
      } catch {
        return target;
      }
    }
    return null;
  } catch (err) {
    console.error(`  !! ${gamePageUrl}: ${err.message}`);
    return null;
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------
// TÉLÉCHARGEMENT RÉEL
// ---------------------------------------------------------
async function downloadFile(url, destPath) {
  console.log(`  >>> DL: ${url}`);
  const writer = fs.createWriteStream(destPath);
  const response = await axios({
    method: 'GET',
    url,
    responseType: 'stream',
    maxRedirects: 10,
    timeout: 60000,
    headers: { 'User-Agent': USER_AGENT },
  });

  const total = parseInt(response.headers['content-length'] || '0', 10);
  let received = 0;
  let lastLog = 0;

  response.data.on('data', (chunk) => {
    received += chunk.length;
    if (total && Date.now() - lastLog > 1000) {
      const pct = ((received / total) * 100).toFixed(1);
      process.stdout.write(`\r     ${pct}% (${(received / 1e6).toFixed(1)} Mo / ${(total / 1e6).toFixed(1)} Mo)`);
      lastLog = Date.now();
    }
  });

  response.data.pipe(writer);

  return new Promise((resolve, reject) => {
    writer.on('finish', () => {
      process.stdout.write('\n');
      resolve({ size: received });
    });
    writer.on('error', reject);
    response.data.on('error', reject);
  });
}

async function tryDownloadWithRetry(url, destPath, retries = 3) {
  for (let i = 1; i <= retries; i++) {
    try {
      return await downloadFile(url, destPath);
    } catch (err) {
      console.error(`  !! tentative ${i}/${retries}: ${err.message}`);
      if (i === retries) return null;
      await delay(2000 * i); // backoff exponentiel light
    }
  }
}

// ---------------------------------------------------------
// MAIN
// ---------------------------------------------------------
async function main() {
  await fs.ensureDir(CATALOG_DIR);
  await fs.ensureDir(DOWNLOAD_DIR);

  const browser = await makeBrowser();
  let catalog = [];

  try {
    const anker = await scrapeAnkerGames(browser);
    const steam = await scrapeSteamRIP(browser);
    catalog = [...anker, ...steam];

    // Dedup global par URL
    const seen = new Set();
    catalog = catalog.filter((g) => {
      if (seen.has(g.url)) return false;
      seen.add(g.url);
      return true;
    });

    console.log(`\nCatalogue total: ${catalog.length} jeux\n`);

    // Enrichissement: recherche du lien DL + téléchargement
    for (let i = 0; i < catalog.length; i++) {
      const game = catalog[i];
      console.log(`[${i + 1}/${catalog.length}] ${game.title}`);

      const dlUrl = await findDownloadLink(browser, game.url);
      game.download_url = dlUrl || null;

      if (!dlUrl) {
        game.status = 'no_link';
        console.log('     -> pas de lien trouvé');
        continue;
      }

      const slug = slugify(game.title) || `game-${i}`;
      const dest = path.join(DOWNLOAD_DIR, `${slug}.zip`);

      const res = await tryDownloadWithRetry(dlUrl, dest);
      if (res) {
        game.status = 'downloaded';
        game.file = path.relative(ROOT, dest);
        game.size = res.size;
        console.log(`     -> OK (${(res.size / 1e6).toFixed(1)} Mo)`);
      } else {
        game.status = 'failed';
        console.log('     -> échec téléchargement');
      }

      // Sauvegarde incrémentale (safe si crash)
      await fs.writeJson(CATALOG_FILE, catalog, { spaces: 2 });

      await jitter(2000, 4000); // pause anti-ban
    }

    await fs.writeJson(CATALOG_FILE, catalog, { spaces: 2 });
    console.log(`\nTerminé. Catalogue: ${CATALOG_FILE}`);
    console.log(`Téléchargements: ${DOWNLOAD_DIR}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
