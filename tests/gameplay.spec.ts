import { expect, test, type Page } from '@playwright/test';

async function startGame(page: Page): Promise<void> {
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  await page.locator('#home-start').click();
  await expect(page.locator('#home-screen')).toBeHidden();
}

test('renders the block with a live Three.js canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  await page.locator('#home-start').click();
  await expect(page.locator('#home-screen')).toBeHidden();

  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-engine', 'three.js');
  await expect(canvas).toHaveAttribute('data-render-status', 'ready');
  await expect(canvas).toHaveAttribute('data-block-style', 'comp');
  await expect(canvas).toHaveAttribute('data-hold-count', /[1-9]/);

  const dimensions = await canvas.evaluate((element) => {
    const canvasElement = element as HTMLCanvasElement;
    return { width: canvasElement.width, height: canvasElement.height };
  });
  expect(dimensions.width).toBeGreaterThan(0);
  expect(dimensions.height).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('applies a push with the selected foot', async ({ page }) => {
  await startGame(page);
  await page.locator('[data-limb="leftFoot"]').click();
  await page.locator('[data-force="push"]').click();
  await expect(page.locator('#toast')).toHaveClass(/visible/);
  await expect(page.locator('#toast')).toHaveText('Poussée avec pied gauche.');
});

test('switches to an isolated free-pose mode and highlights the torso', async ({ page }) => {
  await startGame(page);
  const canvas = page.locator('#game-canvas');
  await page.locator('#physics-mode').click();
  await expect(canvas).toHaveAttribute('data-scene-mode', 'physics');
  await expect(page.locator('#physics-help')).toBeVisible();
  await expect(page.locator('#torso-select')).toBeVisible();
  await page.locator('#torso-select').click();
  await expect(canvas).toHaveAttribute('data-selected-part', 'torso');
  await expect(page.locator('#torso-select')).toHaveClass(/selected/);
  await page.locator('#physics-mode').click();
  await expect(canvas).toHaveAttribute('data-scene-mode', 'climb');
});

test('activates free mode from the top bar', async ({ page }) => {
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  await page.locator('[data-mode="competition"]').click();
  await page.locator('#home-start').click();
  await expect(page.locator('#free-mode')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#free-mode').click();
  await expect(page.locator('#free-mode')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#toast')).toHaveText('Mode libre : lecture et checkpoints.');
});

test('hides and restores the command panel in portrait mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startGame(page);
  await expect(page.locator('#free-mode')).toBeVisible();

  const panel = page.locator('#hud-panel');
  const toggle = page.locator('#hud-toggle');
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await toggle.click();
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveText('Commandes');

  await toggle.click();
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('training mode has no energy and one click returns to climbing', async ({ page }) => {
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  await page.locator('[data-mode="training"]').click();
  await page.locator('#home-start').click();
  const canvas = page.locator('#game-canvas');
  await expect(canvas).toHaveAttribute('data-scene-mode', 'physics');
  await expect(page.locator('#physics-help')).toBeVisible();
  await expect(page.locator('#hud-panel')).toHaveClass(/physics-mode/);
  await page.locator('#physics-mode').click();
  await expect(canvas).toHaveAttribute('data-scene-mode', 'climb');
});

test('is installable and works offline', async ({ page, context }) => {
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(href!)).json();
  expect(manifest.display).toBe('fullscreen');
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.ready).active && navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload();
  await page.locator('#home-start').click();
  await expect(page.locator('#home-screen')).toBeHidden();
  await expect(page.locator('#toast')).toHaveText(/Mode/);
});
