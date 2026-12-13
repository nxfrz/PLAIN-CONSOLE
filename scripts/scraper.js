const puppeteer = require('puppeteer');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const { URL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const CATALOG_DIR = path.join(ROOT, 'catalog');
const DOWNLOAD_DIR = path.join(ROOT, 'downloads');
const CATALOG_FILE = path.join(CATALOG_DIR, 'games.json');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min = 800, max = 2200) => delay(min + Math.random() * (max - min));

function slugify(str) {
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

async function extractMetadataAndLink(url) {
  let browser;
  try {
    const parsedUrl = new URL(url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('URL invalide');

    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await delay(2000);

    const data = await page.evaluate((hosts) => {
      const getMeta = (sels) => {
        for (const s of sels) {
          const el = document.querySelector(s);
          const v = el?.content || el?.textContent;
          if (v?.trim()) return v.trim();
        }
        return null;
      };
      const title = getMeta(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || document.title || 'Jeu sans titre';
      const dlLinks = [];
      document.querySelectorAll('a[href]').forEach((a) => {
        const href = a.href;
        if (['1fichier.com', 'mega.nz', 'drive.google.com', 'pixeldrain.com', 'mediafire.com', 'gofile.io'].some((h) => href.includes(h))) {
          dlLinks.push(href);
        }
      });
      return { title, dlLinks };
    }, []);

    return { success: true, title: data.title, pageUrl: page.url(), download_url: data.dlLinks[0] || null };
  } catch (error) {
    return { success: false, error: error.message };
  } finally {
    if (browser) await browser.close();
  }
}

async function downloadFile(url, destPath) {
  console.log(`  >>> DL: ${url}`);
  const writer = fs.createWriteStream(destPath);
  const response = await axios({ method: 'GET', url, responseType: 'stream', maxRedirects: 10, timeout: 60000 });
  response.data.pipe(writer);
  return new Promise((resolve, reject) => {
    writer.on('finish', () => resolve({ size: 0 }));
    writer.on('error', reject);
    response.data.on('error', reject);
  });
}

async function runSingleMode() {
  const index = process.argv.indexOf('--single');
  const url = process.argv[index + 1];
  if (!url) {
    console.error('Usage: node scraper.js --single <url>');
    process.exitCode = 1;
    return;
  }
  console.log(`Extraction pour: ${url}`);
  const result = await extractMetadataAndLink(url);
  console.log(JSON.stringify(result, null, 2));

  if (result.success && result.download_url) {
    const slug = slugify(result.title);
    const dest = path.join(DOWNLOAD_DIR, `${slug}.zip`);
    await fs.ensureDir(DOWNLOAD_DIR);
    try {
      await downloadFile(result.download_url, dest);
      await fs.ensureDir(CATALOG_DIR);
      let catalog = [];
      if (await fs.pathExists(CATALOG_FILE)) catalog = await fs.readJson(CATALOG_FILE);
      const existing = catalog.findIndex(g => g.title === result.title);
      const entry = { ...result, source: 'Single', status: 'downloaded', file: dest };
      if (existing >= 0) catalog[existing] = entry;
      else catalog.push(entry);
      await fs.writeJson(CATALOG_FILE, catalog, { spaces: 2 });
    } catch (err) { console.error('Erreur de téléchargement:', err.message); }
  }
}

// --- TON SCRIPT DE SCRAPING COMPLET ICI ---
// (Garde tes fonctions scrapeAnkerGames et scrapeSteamRIP que tu as déjà, et la fonction main())

if (process.argv.includes('--single')) {
  runSingleMode();
} else {
  // main(); // Décommente si tu lances le scan complet
}

module.exports = { extractMetadataAndLink, slugify };
