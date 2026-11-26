import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

const SCREENSHOTS_DIR = path.resolve(process.cwd(), 'screenshots');
if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = 'http://localhost:3000';

async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function loginAsRole(page, roleButtonText) {
  console.log(`[LOGIN] Signing in via 1-click demo button: "${roleButtonText}"...`);
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle2' });
  await wait(1000);
  
  // Clear any existing session
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (e) {}
  });

  // Wait for buttons to mount
  await page.waitForSelector('button', { timeout: 10000 });
  await wait(1000);

  // Click 1-click demo button via page evaluate to prevent stale node references
  const clicked = await page.evaluate((targetText) => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const btn = buttons.find(b => {
      const txt = (b.innerText || b.textContent || '').trim();
      return txt.includes(targetText);
    });
    if (btn) {
      btn.scrollIntoView();
      btn.click();
      return true;
    }
    return false;
  }, roleButtonText);

  if (!clicked) {
    const texts = await page.evaluate(() => 
      Array.from(document.querySelectorAll('button')).map(b => (b.innerText || b.textContent || '').trim().replace(/\s+/g, ' '))
    );
    throw new Error(`Could not find 1-click login button containing "${roleButtonText}". Found buttons: ${JSON.stringify(texts)}`);
  }

  // Wait for login redirect and workspace hydration
  try {
    await page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 8000 });
  } catch (e) {
    console.log(`[LOGIN REDIRECT WARNING] URL remained at: ${page.url()}`);
  }
  await wait(3000);
}

async function clickButtonWithText(page, textSubstring) {
  const clicked = await page.evaluate((txt) => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const btn = buttons.find(b => {
      const content = (b.innerText || b.textContent || '').trim();
      return content.includes(txt);
    });
    if (btn) {
      btn.scrollIntoView();
      btn.click();
      return true;
    }
    return false;
  }, textSubstring);
  if (clicked) {
    await wait(1200);
  }
  return clicked;
}

async function captureAllScreenshots() {
  console.log('====================================================');
  console.log('STARTING SUZHAL AUTOMATED SCREENSHOT CAPTURE');
  console.log('====================================================\n');

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,900'],
  });

  try {
    const page = await browser.newPage();

    // ----------------------------------------------------
    // 0. HOME & LOGIN LANDING PAGES (DESKTOP)
    // ----------------------------------------------------
    console.log('\n--- 0. Capturing Home & Login Pages (Suzhal Brand Showcase) ---');
    await page.setViewport({ width: 1280, height: 850, isMobile: false, hasTouch: false });
    await page.goto(`${BASE_URL}`, { waitUntil: 'domcontentloaded' });
    await wait(2000);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '00_home_page.png'),
      fullPage: true,
    });
    console.log('Saved: 00_home_page.png');

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await wait(2000);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '00b_login_page.png'),
      fullPage: true,
    });
    console.log('Saved: 00b_login_page.png');

    // ----------------------------------------------------
    // 1. SALESMAN A (MOBILE VIEWPORT: 390x844)
    // ----------------------------------------------------
    console.log('\n--- 1. Capturing Salesman A (Mobile Viewport 390x844) ---');
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await loginAsRole(page, 'Salesman A');

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '01_salesman_a_mobile_order_entry.png'),
      fullPage: false,
    });
    console.log('Saved: 01_salesman_a_mobile_order_entry.png');

    // Scroll down to view the order history
    await page.evaluate(() => window.scrollBy(0, 520));
    await wait(500);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '02_salesman_a_mobile_order_history.png'),
      fullPage: false,
    });
    console.log('Saved: 02_salesman_a_mobile_order_history.png');

    // ----------------------------------------------------
    // 2. SALESMAN B (MOBILE VIEWPORT: 390x844 - SHORTAGE VIEW)
    // ----------------------------------------------------
    console.log('\n--- 2. Capturing Salesman B (Mobile Viewport 390x844) ---');
    await loginAsRole(page, 'Salesman B');

    // Scroll down to see Distributor B order with shortage
    await page.evaluate(() => window.scrollBy(0, 480));
    await wait(500);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '03_salesman_b_mobile_shortage.png'),
      fullPage: false,
    });
    console.log('Saved: 03_salesman_b_mobile_shortage.png');

    // ----------------------------------------------------
    // 3. PRODUCTION SUPERVISOR (TABLET VIEWPORT: 768x1024)
    // ----------------------------------------------------
    console.log('\n--- 3. Capturing Production Supervisor (Tablet Viewport 768x1024) ---');
    await page.setViewport({ width: 768, height: 1024, isMobile: true, hasTouch: true });
    await loginAsRole(page, 'Production Supervisor');

    // Tab 1: Inward Purchase
    console.log('Clicking Purchase Inward Tab...');
    await clickButtonWithText(page, 'Purchase Inward');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '04_production_purchase_tab.png'),
      fullPage: true,
    });
    console.log('Saved: 04_production_purchase_tab.png');

    // Tab 2: Production Run / BOM
    console.log('Clicking BOM Murukku Batch Run Tab...');
    await clickButtonWithText(page, 'BOM Murukku');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '05_production_run_tab.png'),
      fullPage: true,
    });
    console.log('Saved: 05_production_run_tab.png');

    // ----------------------------------------------------
    // 4. FACTORY ADMIN (DESKTOP: 1280x850)
    // ----------------------------------------------------
    console.log('\n--- 4. Capturing Factory Admin (Desktop 1280x850) ---');
    await page.setViewport({ width: 1280, height: 850, isMobile: false, hasTouch: false });
    await loginAsRole(page, 'Factory Admin');

    // Full page Admin view showing order queue and detail
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '06_admin_orders_section.png'),
      fullPage: true,
    });
    console.log('Saved: 06_admin_orders_section.png');

    // Capture opened invoice modal for Retailer A
    const adminButtons = await page.$$('button');
    for (const b of adminButtons) {
      const text = await page.evaluate(el => el.textContent, b);
      if (text && text.includes('View / Print')) {
        await b.click();
        await wait(1200);
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, '06b_admin_invoice_modal.png'),
          fullPage: false,
        });
        console.log('Saved: 06b_admin_invoice_modal.png');
        await page.click('button[aria-label="Close invoice preview"]');
        await wait(500);
        break;
      }
    }

    // Capture Payment Modal
    for (const b of await page.$$('button')) {
      const text = await page.evaluate(el => el.textContent, b);
      if (text && text.includes('Record Payment')) {
        await b.click();
        await wait(800);
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, '06d_admin_payment_modal_upi_qr.png'),
          fullPage: false,
        });
        console.log('Saved: 06d_admin_payment_modal_upi_qr.png');
        await page.click('button[aria-label="Close payment modal"]');
        await wait(500);
        break;
      }
    }

    // ----------------------------------------------------
    // 5. AUDITOR & ACCOUNTANT (DESKTOP)
    // ----------------------------------------------------
    console.log('\n--- 5. Capturing Auditor & Accountant ---');
    await loginAsRole(page, 'Auditor & Accountant');

    // Tab 1: Sales & Outward GST
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '07_accountant_sales_register.png'),
      fullPage: true,
    });
    console.log('Saved: 07_accountant_sales_register.png');

    // Capture Trace Drawer (Auditor Trace Thread)
    const traceBtn = await page.$('button[title*="Trace figure"]');
    if (traceBtn) {
      await traceBtn.click();
      await wait(800);
      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '07b_accountant_trace_thread_drawer.png'),
        fullPage: false,
      });
      console.log('Saved: 07b_accountant_trace_thread_drawer.png');
      await page.click('button[aria-label="Close trace drawer"]');
      await wait(500);
    }

    // Tab 2: Purchase Register
    console.log('Clicking Purchase Register Tab...');
    await clickButtonWithText(page, 'Purchase Register');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '08_accountant_purchase_register.png'),
      fullPage: true,
    });
    console.log('Saved: 08_accountant_purchase_register.png');

    // Tab 3: Stock Movement Ledger
    console.log('Clicking Stock Movement Ledger Tab...');
    await clickButtonWithText(page, 'Stock Movement Ledger');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '09_accountant_stock_summary.png'),
      fullPage: true,
    });
    console.log('Saved: 09_accountant_stock_summary.png');

    // Tab 4: Production Yield & Costing
    console.log('Clicking Production Yield & Costing Tab...');
    await clickButtonWithText(page, 'Production Yield & Costing');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '10_accountant_production_costing.png'),
      fullPage: true,
    });
    console.log('Saved: 10_accountant_production_costing.png');

    // Tab 5: Customer Receivables & Ageing
    console.log('Clicking Receivables & Ageing Tab...');
    await clickButtonWithText(page, 'Receivables & Ageing');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '11_accountant_receivables_aging.png'),
      fullPage: true,
    });
    console.log('Saved: 11_accountant_receivables_aging.png');

    // Tab 6: Payment Collections
    console.log('Clicking Payment Collections Tab...');
    await clickButtonWithText(page, 'Payment Collections');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '12_accountant_payment_collections.png'),
      fullPage: true,
    });
    console.log('Saved: 12_accountant_payment_collections.png');

    // ----------------------------------------------------
    // 6. MANAGING DIRECTOR (OWNER - DESKTOP)
    // ----------------------------------------------------
    console.log('\n--- 6. Capturing Managing Director (Owner) ---');
    await loginAsRole(page, 'Managing Director');

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '13_owner_executive_dashboard.png'),
      fullPage: true,
    });
    console.log('Saved: 13_owner_executive_dashboard.png');

    console.log('\n====================================================');
    console.log('ALL SUZHAL SCREENSHOTS CAPTURED SUCCESSFULLY!');
    console.log('====================================================\n');

  } finally {
    await browser.close();
  }
}

captureAllScreenshots().catch(err => {
  console.error('[SCREENSHOT CAPTURE FAILED]', err);
  process.exit(1);
});
