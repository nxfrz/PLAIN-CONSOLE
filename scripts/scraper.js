// language: JavaScript, file: scripts/scraper.js, target: Node.js 18+
const puppeteer = require('puppeteer');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const { URL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const CATALOG_DIR = path.join(ROOT, 'catalog');
const DOWNLOAD_DIR = path.join(ROOT, 'downloads');
const CATALOG_FILE = path.join(CATALOG_DIR, 'games.json');

const FILE_HOSTS = [
  '1fichier.com', 'mega.nz', 'drive.google.com', 'pixeldrain.com',
  'mediafire.com', 'gofile.io', 'qiwi.gg', 'buzzheavier.com',
  'workupload.com', 'datanodes.to', 'krakenfiles.com',
];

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
      const getMeta = (selectors) => {
        for (const selector of selectors) {
          const el = document.querySelector(selector);
          const val = el?.content || el?.textContent;
          if (val?.trim()) return val.trim();
        }
        return null;
      };

      const title = getMeta(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || document.title || 'Jeu sans titre';
      const description = getMeta(['meta[name="description"]', 'meta[property="og:description"]']);
      
      // Recherche des liens de téléchargement
      const dlLinks = [];
      document.querySelectorAll('a[href]').forEach((a) => {
        const href = a.href;
        if (hosts.some((h) => href.includes(h))) {
          dlLinks.push(href);
        }
      });

      return { title, description, dlLinks };
    }, FILE_HOSTS);

    return {
      success: true,
      title: data.title,
      description: data.description,
      pageUrl: page.url(),
      download_url: data.dlLinks[0] || null,
    };
  } catch (error) {
    return { success: false, error: error.message };
  } finally {
    if (browser) await browser.close();
  }
}

async function runSingleMode() {
  const index = process.argv.indexOf('--single');
  const url = process.argv[index + 1];

  if (!url) {
    console.error('Usage: node scraper.js --single <url>');
    process.exitCode = 1;
    return;
  }

  const result = await extractMetadataAndLink(url);
  console.log(JSON.stringify(result, null, 2));

  if (!result.success) {
    process.exitCode = 1;
  }
}

// --- TON SCRIPT DE SCRAPING COMPLET ICI ---
// (Colle ici tes fonctions scrapeAnkerGames et scrapeSteamRIP originales)

async function main() {
    // ... ta logique principale
}

if (process.argv.includes('--single')) {
  runSingleMode();
} else {
  // main(); // Décommente pour lancer le scraping complet
}

module.exports = {
  extractMetadataAndLink,
  slugify
};
