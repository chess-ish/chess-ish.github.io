import { expect, play, square, test } from './helpers.ts';

/** Games and pages that need no opponent. */
test('a game on one device: moves, promotion dialog, mate by keyboard', async ({ page, isMobile }) => {
  await page.goto('/#/play/local');
  await page.getByRole('button', { name: 'Start game' }).click();
  // After move 5 player 2 commands the white pawn on h6 and promotes it.
  await play(page, 'h2h4 g7g5 h4g5 h7h6 g5h6 h6h7 a7a6 h7g8');
  await page.getByRole('button', { name: /queen/i }).last().click();
  await expect(square(page, 'g8')).toHaveAccessibleName(/white queen/);
  await page.reload();
  await expect(square(page, 'g8')).toHaveAccessibleName(/white queen/);

  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await play(page, 'f2f3 e7e6 g2g4');
  if (isMobile) await play(page, 'd8h4');
  else {
    await square(page, 'd8').focus();
    await page.keyboard.press('Enter');
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter']) {
      await page.keyboard.press(key);
    }
  }
  await expect(page.getByText('Player 2 wins. Checkmate.')).toBeVisible();
});

test('pieces can be dragged', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Playwright drags with the mouse only');
  await page.goto('/#/play/local');
  await page.getByRole('button', { name: 'Start game' }).click();
  await square(page, 'a2').hover();
  await page.mouse.down();
  await square(page, 'a3').hover({ force: true });
  await square(page, 'a4').hover({ force: true });
  await page.mouse.up();
  await expect(square(page, 'a4')).toHaveAccessibleName(/white pawn/);
});

test('a bot game is answered, saved and listed', async ({ enter }) => {
  const { page } = await enter('/play/bot');
  await page.getByRole('radio', { name: /Easy/ }).check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await play(page, 'a2a3');
  await expect(page.getByText(/to move \(white\)/)).toBeVisible();
  await play(page, 'b2b3');
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('button', { name: 'Resign' }).click();
  await expect(page.getByText('Saved in your bot statistics.')).toBeVisible();
  await page.goto('/#/profile');
  await expect(page.getByText('won of 1 game')).toBeVisible();
  await expect(page.getByRole('link', { name: /Watch the game against/ })).toHaveCount(1);
});

test('the tutorial can be solved with its own hints', async ({ page }) => {
  await page.goto('/#/tutorial/freezing');
  await page.getByRole('button', { name: 'Show me' }).click();
  await expect(page.getByRole('button', { name: /^(Next|Continue)/ })).toBeVisible();
});
