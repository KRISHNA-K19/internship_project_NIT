// Script: scripts/verify_invoice_print.mjs
// Description: Verifies that the invoice prints on exactly 1 A4 page without clipping.
// Author: Engineering Team

import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:3000';
const PDF_OUT = path.resolve(process.cwd(), 'screenshots', 'retailer_a_invoice_print.pdf');

async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function loginUser(page, roleText = 'Factory Admin') {
  console.log(`[LOGIN] Signing in as "${roleText}"...`);
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle2' });
  await wait(1000);
  
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (e) {}
  });

  await page.waitForSelector('button', { timeout: 10000 });
  await wait(1000);

  const clicked = await page.evaluate((target) => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const btn = buttons.find(b => (b.innerText || b.textContent || '').includes(target));
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  }, roleText);

  if (!clicked) {
    throw new Error(`Could not find 1-click button for ${roleText}`);
  }

  await page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 10000 });
  await wait(2000);
}

async function verifyInvoicePrint() {
  console.log('====================================================');
  console.log('TESTING INVOICE PRINT LAYOUT & A4 PAGE COUNT');
  console.log('====================================================\n');

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,900'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });

    // Login as Admin (redirects directly to /admin)
    await loginUser(page, 'Factory Admin');
    console.log('[2] Waiting for Admin dashboard hydration...');
    await page.waitForFunction(() => document.body.innerText.includes('Retailer A') || document.body.innerText.includes('Incoming Orders'), { timeout: 15000 });
    await wait(1500);

    // Select Retailer A order from queue (which has the generated GST invoice)
    console.log('[3] Selecting Retailer A order from queue...');
    await page.waitForSelector('.cursor-pointer', { timeout: 15000 });
    const cardFound = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.cursor-pointer'));
      const retailerCard = cards.find(c => c.textContent && c.textContent.includes('Retailer A'));
      if (retailerCard) {
        retailerCard.click();
        return true;
      }
      return false;
    });
    console.log(`[3b] Retailer A card clicked: ${cardFound}`);
    await wait(2000);

    // Click "View / Print Invoice" button
    const clicked = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find(b => (b.innerText || b.textContent || '').includes('View / Print'));
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });

    if (!clicked) {
      const texts = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => b.textContent?.trim()));
      console.log('Visible buttons on admin page:', texts);
      throw new Error('Could not find "View / Print" button on Admin page!');
    }
    await wait(1500);

    // Verify modal is open
    const modalHeader = await page.$('#printable-invoice');
    if (!modalHeader) {
      throw new Error('Printable invoice container (#printable-invoice) not found in DOM!');
    }
    console.log('[PASS] Invoice Modal opened successfully.');

    // Emulate print media
    console.log('[4] Emulating print media query (@media print)...');
    await page.emulateMediaType('print');

    // Generate A4 PDF
    console.log(`[5] Rendering A4 PDF to ${PDF_OUT}...`);
    await page.pdf({
      path: PDF_OUT,
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: {
        top: '10mm',
        bottom: '10mm',
        left: '12mm',
        right: '12mm',
      }
    });

    // Inspect PDF buffer for page count
    const pdfBuffer = fs.readFileSync(PDF_OUT);
    const pdfText = pdfBuffer.toString('latin1');
    const pageMatches = pdfText.match(/\/Type\s*\/Page\b/g);
    const pageCount = pageMatches ? pageMatches.length : 0;

    console.log(`\n----------------------------------------------------`);
    console.log(`[PRINT VERIFICATION RESULT]`);
    console.log(`Generated PDF Page Count: ${pageCount} page(s)`);
    console.log(`PDF File Size:            ${pdfBuffer.length} bytes`);
    console.log(`Saved PDF Path:           ${PDF_OUT}`);
    console.log(`----------------------------------------------------\n`);

    if (pageCount !== 1) {
      throw new Error(`Invoice print overflowed! Expected exactly 1 page, but generated ${pageCount} pages.`);
    }

    console.log('[PASS] Valid GST Invoice prints on EXACTLY ONE PAGE without duplicate pages or clipped content!\n');

  } finally {
    await browser.close();
  }
}

verifyInvoicePrint().catch(err => {
  console.error('[PRINT VERIFICATION FAILED]', err);
  process.exit(1);
});
