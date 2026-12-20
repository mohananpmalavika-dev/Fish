// Run with: node scripts/storefront-qa.cjs <path-to-playwright-module>
const { chromium } = require(process.argv[2] || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshcatch-ui-'));
  const server = spawn(process.execPath, ['src/server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT:'3107', FISH_DATA_DIR:dataDir },
    stdio:'ignore', windowsHide:true
  });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch('http://127.0.0.1:3107/api/health')).ok) break; } catch {}
      await new Promise(r => setTimeout(r, 200));
    }
    browser = await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})});
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.waDrafts = [];
      window.open = url => { window.waDrafts.push(url); return null; };
      navigator.geolocation.getCurrentPosition = () => { throw new Error('Unrequested GPS prompt'); };
    });
    await page.goto('http://127.0.0.1:3107');
    await page.waitForSelector('.catch-card');
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('.catch-card').count(), 8);
    const catalogue = await fetch('http://127.0.0.1:3107/api/fish?available=1').then(r=>r.json());
    assert((await page.locator('#heroFromPrice').innerText()).includes(`₹${Math.min(...catalogue.map(f=>Number(f.price_per_kg)))}/kg`));
    assert.equal(await page.locator('.hero-media img').evaluate(img=>img.complete && img.naturalWidth > 0),true);
    assert.equal(await page.locator('.hero-media img').getAttribute('src'),'/images/hero-catch.jpg');
    assert((await page.locator('#heroHeadline').innerText()).includes('Fresh fish.'));
    await page.screenshot({path:'data/storefront-desktop.png',fullPage:true});
    await page.screenshot({path:'data/storefront-desktop-first-screen.png'});
    await page.locator('.btn-add').first().click();
    assert.equal(await page.locator('body').getAttribute('class'), 'modal-open');
    await page.locator('#qmChips [data-w="0.5"]').click();
    await page.locator('#qmCut').selectOption('curry_cut');
    const halfTotal = Number(await page.locator('#qmTotal').innerText());
    assert(halfTotal > 0);
    await page.locator('#qmOrderWaBtn').click();
    let drafts = await page.evaluate(() => window.waDrafts);
    assert.equal(drafts.length, 1);
    assert(drafts[0].startsWith('https://wa.me/919876543210?text='));
    assert(decodeURIComponent(drafts[0]).includes('0.5 kg, curry cut'));
    assert(decodeURIComponent(drafts[0]).includes(`₹${halfTotal}`));
    // No personal details or GPS are required to prepare a WhatsApp draft.
    assert.equal(await page.locator('#quickFishModal input[type="tel"]').count(), 0);
    await page.locator('#qmAmount').fill('200');
    assert.equal(await page.locator('#qmTotal').innerText(), '200');
    await page.locator('#qmAddBasketBtn').click();
    assert(await page.locator('#stickyBar').isVisible());
    assert((await page.locator('#cartSummaryList').innerText()).includes('₹200'));
    await page.locator('#basketWaBtn').click();
    drafts = await page.evaluate(() => window.waDrafts);
    assert.equal(drafts.length, 2);
    assert(decodeURIComponent(drafts[1]).includes('Estimated total: ₹200'));
    await page.locator('.remove-item').click();
    assert(await page.locator('#stickyBar').isHidden());
    await page.locator('#searchFish').fill('zzzzz');
    assert(await page.locator('.catalog-empty').isVisible());
    await page.getByRole('button',{name:'Show all catch',exact:true}).click();
    assert.equal(await page.locator('.catch-card').count(),8);
    await page.locator('[data-cat="fry"]').click();
    assert.equal(await page.locator('.catch-card').count(), catalogue.filter(f=>f.category === 'fry').length);
    assert.equal(await page.locator('[data-cat="fry"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-cat="all"]').click();
    await page.locator('#searchFish').fill('മത്തി');
    assert((await page.locator('.catch-card').count()) >= 1);
    await page.locator('#searchFish').fill('');
    await page.locator('#showMoreFishBtn').click();
    assert((await page.locator('.catch-card').count()) >= 26);
    await page.locator('#langSelect').selectOption('ml');
    assert.equal(await page.locator('html').getAttribute('lang'),'ml');
    assert.equal(await page.locator('#catalogTitle').innerText(),'ഇന്നത്തെ ഫ്രഷ് മീൻ');
    await page.locator('#langSelect').selectOption('bilingual');
    await page.locator('.btn-add').first().click();
    await page.keyboard.press('Escape');
    assert(await page.locator('#quickFishModal').isHidden());
    // The alternative website checkout still saves a real order.
    await page.locator('.btn-add').first().click();
    await page.locator('#qmAddBasketBtn').click();
    await page.locator('#websiteCheckout summary').click();
    await page.locator('#custName').fill('UI Test');
    await page.locator('#custPhone').fill('12');
    await page.locator('#custAddress').fill('Test House, Kerala');
    await page.locator('#submitOrderBtn').click();
    assert(await page.locator('#successCard').isHidden());
    await page.locator('#custPhone').fill('9876543211');
    await page.locator('#submitOrderBtn').click();
    await page.waitForSelector('#successCard:not(.hidden)');
    assert((await page.locator('#doneOrderCode').innerText()).startsWith('ORD-'));
    assert((await page.locator('#doneSummary').innerText()).includes('Cash on Delivery'));
    const orders = await fetch('http://127.0.0.1:3107/api/orders').then(r=>r.json());
    assert.equal(orders.length,1);
    // Fresh visit for responsive screenshots and overflow checks.
    await page.goto('http://127.0.0.1:3107');
    await page.waitForSelector('.catch-card');
    for (const width of [320,375,390,768,1024,1440]) {
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px`);
      if (width === 390) {
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:'data/storefront-mobile.png',fullPage:true});
        await page.screenshot({path:'data/storefront-mobile-first-screen.png'});
        await page.locator('.btn-add').first().click();
        await page.screenshot({path:'data/storefront-mobile-options.png'});
        await page.keyboard.press('Escape');
      }
    }
    // Catalog failure provides a visible recovery option.
    await page.route('**/api/fish?available=1', route => route.fulfill({status:503,body:'{}'}));
    await page.reload();
    await page.waitForSelector('.catalog-empty');
    assert(await page.getByRole('button',{name:'Try again',exact:true}).isVisible());
    assert.deepEqual(errors, []);
    console.log('PASS: WhatsApp single/basket drafts, budget and weight, cut, search, category filters, live starting price, hero image, language, remove, website checkout, loading failure, responsive widths 320–1440px.');
  } finally {
    if(browser) await browser.close();
    server.kill();
    await new Promise(resolve => server.exitCode !== null ? resolve() : server.once('exit',resolve));
    fs.rmSync(dataDir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
