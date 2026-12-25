import { expect, test } from '@playwright/test';

test.describe('Landing', () => {
  test('grant check answers with real cutoffs without sign-in', async ({ page }) => {
    await page.goto('/');
    const grant = page.locator('#grant');
    await grant.getByRole('textbox').fill('100');
    await expect(grant.getByRole('status')).toContainText('С баллом 100 грант был реален');
  });

  test('live question explains the answer and leads to the test', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('#diagnostic');
    for (let i = 0; i < 3; i++) {
      await card.getByRole('listitem').first().getByRole('button').click();
      await card.getByRole('button', { name: /Следующее задание|Посмотреть итог/ }).click();
    }
    await expect(card.getByText(/^\d из 3$/)).toBeVisible();
    await expect(card.getByRole('link', { name: 'Узнать свой балл' })).toHaveAttribute('href', /\/login/);
  });
});
