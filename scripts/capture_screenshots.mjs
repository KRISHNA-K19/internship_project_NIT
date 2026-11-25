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
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  
  // Clear any existing session
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });

  // Wait for React hydration
  await wait(3000);

  // Click 1-click demo button
  const buttons = await page.$$('button');
  let clicked = false;
  for (const b of buttons) {
    const text = await page.evaluate(el => el.textContent, b);
    if (text && text.includes(roleButtonText)) {
      await b.click();
      clicked = true;
      break;
    }
  }

  if (!clicked) {
    throw new Error(`Could not find 1-click login button containing "${roleButtonText}"`);
  }

  // Wait for login and workspace hydration
  await wait(3500);
}

async function clickButtonWithText(page, textSubstring) {
  const buttons = await page.$$('button');
  for (const b of buttons) {
    const text = await page.evaluate(el => el.textContent, b);
    if (text && text.includes(textSubstring)) {
      await b.click();
      await wait(1200);
      return true;
    }
  }
  return false;
}

async function captureAllScreenshots() {
  console.log('====================================================');
  console.log('STARTING AUTOMATED SCREENSHOT CAPTURE FOR ALL 5 ROLES');
  console.log('====================================================\n');

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,900'],
  });

  try {
    const page = await browser.newPage();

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
    await page.evaluate(() => window.scrollBy(0, 560));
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
    await page.evaluate(() => window.scrollBy(0, 580));
    await wait(500);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '03_salesman_b_mobile_shortage.png'),
      fullPage: false,
    });
    console.log('Saved: 03_salesman_b_mobile_shortage.png');

    // Switch to Desktop Viewport (1280x850) for Factory, Admin, Accountant, Owner
    await page.setViewport({ width: 1280, height: 850, isMobile: false, hasTouch: false });

    // ----------------------------------------------------
    // 3. PRODUCTION SUPERVISOR (DESKTOP)
    // ----------------------------------------------------
    console.log('\n--- 3. Capturing Production Supervisor ---');
    await loginAsRole(page, 'Production Supervisor');

    // Tab 1: Inward Purchase
    console.log('Clicking Step 1: Purchase Entry Tab...');
    await clickButtonWithText(page, 'Step 1: Purchase Entry');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '04_production_purchase_tab.png'),
      fullPage: true,
    });
    console.log('Saved: 04_production_purchase_tab.png');

    // Tab 2: Production Run / BOM
    console.log('Clicking Step 2: BOM Production Run Tab...');
    await clickButtonWithText(page, 'Step 2: BOM Production Run');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '05_production_run_tab.png'),
      fullPage: true,
    });
    console.log('Saved: 05_production_run_tab.png');

    // ----------------------------------------------------
    // 4. FACTORY ADMIN (DESKTOP)
    // ----------------------------------------------------
    console.log('\n--- 4. Capturing Factory Admin ---');
    await loginAsRole(page, 'Factory Admin');

    // Full page Admin view showing both Orders and Invoices sections
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '06_admin_orders_section.png'),
      fullPage: true,
    });
    console.log('Saved: 06_admin_orders_section.png');

    // Also capture opened invoice modal for Retailer A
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

    // Capture Payment Modal with Cheque fields
    for (const b of await page.$$('button')) {
      const text = await page.evaluate(el => el.textContent, b);
      if (text && text.includes('Payment')) {
        await b.click();
        await wait(800);
        await page.select('#pay-mode', 'CHEQUE');
        await wait(500);
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, '06c_admin_payment_modal_cheque.png'),
          fullPage: false,
        });
        console.log('Saved: 06c_admin_payment_modal_cheque.png');

        // Select UPI mode and toggle Demo QR
        await page.select('#pay-mode', 'UPI');
        await wait(500);
        const qrToggle = await page.$('input[type="checkbox"]');
        if (qrToggle) await qrToggle.click();
        await wait(500);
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

    // Capture Return Receipt Modal with inspection conditions
    for (const b of await page.$$('button')) {
      const text = await page.evaluate(el => el.textContent, b);
      if (text && text.includes('Return Receipt')) {
        await b.click();
        await wait(800);
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, '06e_admin_return_receipt_modal.png'),
          fullPage: false,
        });
        console.log('Saved: 06e_admin_return_receipt_modal.png');
        await page.click('button[aria-label="Close return receipt modal"]');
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

    // Tab 2: Purchase Register
    console.log('Clicking Purchase Register Tab...');
    await clickButtonWithText(page, 'Purchase Register');
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, '08_accountant_purchase_register.png'),
      fullPage: true,
    });
    console.log('Saved: 08_accountant_purchase_register.png');

    // Tab 3: Stock Summary & Valuation
    console.log('Clicking Stock Summary & Valuation Tab...');
    await clickButtonWithText(page, 'Stock Summary & Valuation');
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
    console.log('Clicking Customer Receivables & Ageing Tab...');
    await clickButtonWithText(page, 'Customer Receivables & Ageing');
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
    console.log('ALL SCREENSHOTS CAPTURED SUCCESSFULLY!');
    console.log('====================================================\n');

  } finally {
    await browser.close();
  }
}

captureAllScreenshots().catch(err => {
  console.error('[SCREENSHOT CAPTURE FAILED]', err);
  process.exit(1);
});
