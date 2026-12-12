"""Optional browser regression test. Run after npm run build with Playwright and Chromium."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

html = (Path(__file__).resolve().parents[1] / 'dist/atlas-standalone.html').read_text()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'), args=['--disable-webgl'])
    page = browser.new_page(viewport={'width': 1100, 'height': 720})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content(html)
    assert page.locator('#spec-landform option').count() > 1
    assert page.locator('#world-title-badge').text_content().startswith('2D')
    page.locator('#btn-clear-spec').click()
    page.locator('#prompt-input').fill('seven pirate islands')
    page.locator('#btn-forge').click()
    page.wait_for_function("document.querySelector('#world-title-badge').textContent.includes('Archipelago')")
    page.wait_for_function("""() => {
        const c = document.querySelector('.atlas-gl-canvas');
        const pixels = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        const colors = new Set();
        for (let i=0; i<pixels.length; i+=400) colors.add(pixels[i]);
        return colors.size > 40;
    }""")
    page.locator('[data-preset-id=last_bell]').click()
    assert 'Hollow Mill' not in page.locator('#settlement-index').text_content()
    page.locator('#btn-visit').click()
    assert 'Hollow Mill' in page.locator('#settlement-index').text_content()
    assert not errors, errors
    browser.close()
    print('PASS standalone without WebGL')
