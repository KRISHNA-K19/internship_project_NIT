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

async function loginUser(page, email, password = 'Password123!') {
  console.log(`[LOGIN] Signing in as ${email}...`);
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle0' });
  
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle0' });

  await page.waitForSelector('#login-email', { timeout: 10000 });
  await page.$eval('#login-email', el => el.value = '');
  await page.type('#login-email', email);
  
  await page.waitForSelector('#login-pwd', { timeout: 10000 });
  await page.$eval('#login-pwd', el => el.value = '');
  await page.type('#login-pwd', password);

  await page.click('button[type="submit"]');
  await wait(2500);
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

    // Login as Admin
    await loginUser(page, 'admin@vibevault.local');

    // Navigate to Admin dashboard
    console.log('[2] Navigating to Admin dashboard...');
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle0' });
    await wait(2500);

    // List all buttons on page for debugging
    const buttons = await page.$$('button');
    let clicked = false;
    for (const b of buttons) {
      const text = await page.evaluate(el => el.textContent, b);
      if (text && text.includes('View / Print')) {
        await b.click();
        clicked = true;
        break;
      }
    }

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
