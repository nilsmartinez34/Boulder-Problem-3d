import { expect, test } from '@playwright/test';

test('renders the spraywall with a live Three.js canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-engine', 'three.js');
  await expect(canvas).toHaveAttribute('data-render-status', 'ready');
  await expect(canvas).toHaveAttribute('data-block-style', 'spray');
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
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
  await page.locator('[data-limb="leftFoot"]').click();
  await page.locator('[data-force="push"]').click();
  await expect(page.locator('#toast')).toHaveClass(/visible/);
  await expect(page.locator('#toast')).toHaveText('Poussée avec pied gauche.');
});

test('switches to an isolated free-pose mode and highlights the torso', async ({ page }) => {
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });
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

test('hides and restores the command panel in portrait mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/Boulder-Problem-3d/', { waitUntil: 'networkidle' });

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
