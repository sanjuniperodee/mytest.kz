import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

/**
 * Главный путь ученика на настоящих API и базе: вход → экспресс → уход и возврат → обрыв сети →
 * результат → тренировка дня. Нужны поднятые сайт (PLAYWRIGHT_BASE_URL) и API с сидом
 * `prisma/seed.ts`, фиксированным кодом DEV_FIXED_OTP_PHONE/CODE и E2E_DATABASE_URL той же базы.
 */
const databaseUrl = process.env.E2E_DATABASE_URL;
const phone = process.env.DEV_FIXED_OTP_PHONE ?? '77000000001';
const code = process.env.DEV_FIXED_OTP_CODE ?? '123456';

test.skip(!databaseUrl, 'E2E_DATABASE_URL is not set');
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

let db: PrismaClient;

test.beforeAll(() => {
  if (!['localhost', '127.0.0.1'].includes(new URL(databaseUrl!).hostname)) {
    throw new Error('Isolated local database only');
  }
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
});
test.afterAll(() => db?.$disconnect());

/** Новый ученик. Вход по коду есть только у телефона из бота, поэтому Google-аккаунтом он становится после входа. */
async function signInNewStudent(context: BrowserContext, baseURL: string) {
  await db.user.updateMany({ where: { phone }, data: { phone: null } });
  const user = await db.user.create({
    data: { phone, telegramId: BigInt(Date.now()), firstName: 'Айдана' },
  });
  const response = await context.request.post(`${baseURL}/api/v1/auth/web/verify-code`, {
    data: { phone: `+${phone}`, code },
  });
  expect(response.status(), await response.text()).toBe(201);
  await db.user.update({
    where: { id: user.id },
    data: { telegramId: null, googleId: `e2e-${user.id}`, email: `${user.id}@example.test`, emailVerified: true },
  });
  return user.id;
}

const answeredOnServer = async (sessionId: string) =>
  db.testAnswer.count({ where: { sessionId, NOT: { selectedIds: { isEmpty: true } } } });

const firstOption = (page: Page) => page.getByRole('radio').first();

test('a student never loses answers and gets a result and a practice', async ({ page, context, baseURL }) => {
  const userId = await signInNewStudent(context, baseURL!);

  await page.goto('/dashboard/start');
  await page.getByText(/^Математика \+ Физика$/).first().click();
  await page.getByRole('button', { name: /экспресс/i }).click();
  await page.waitForURL(/\/exam\/[0-9a-f-]+$/);
  const sessionId = page.url().split('/').pop()!;

  for (let i = 0; i < 3; i++) {
    await firstOption(page).click();
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect.poll(() => answeredOnServer(sessionId)).toBe(3);

  // Ушёл кнопкой «Назад» и вернулся: пауза, ответы на месте.
  await page.goBack();
  await page.getByRole('button', { name: /на паузу и выйти/i }).click();
  await page.waitForURL(/\/dashboard/);
  await page.goto(`/exam/${sessionId}`);
  await page.getByRole('button', { name: /продолжить/i }).first().click();
  await expect(page.getByText(/3\s*\/\s*32/).first()).toBeVisible();

  // Ответ без сети уходит сам, когда связь вернулась.
  await context.setOffline(true);
  await firstOption(page).click();
  await expect(page.getByText(/Нет сети/)).toBeVisible();
  expect(await answeredOnServer(sessionId)).toBe(3);
  await context.setOffline(false);
  await expect.poll(() => answeredOnServer(sessionId), { timeout: 20_000 }).toBe(4);

  await page.getByRole('button', { name: 'Завершить' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Завершить' }).click();
  await page.waitForURL(/\/review$/);
  await expect(page.getByText(/из 140/).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Первый экспресс не потратил бесплатную попытку.
  expect(await db.attemptUsageLedger.count({ where: { userId, action: 'attempt_consumed' } })).toBe(0);

  await page.goto('/dashboard/practice');
  await firstOption(page).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByRole('button', { name: 'Дальше' })).toBeVisible();
});

test('a test that runs out of time offline is handed in once the connection is back', async ({ page, context, baseURL }) => {
  await signInNewStudent(context, baseURL!);
  await page.goto('/dashboard/start');
  await page.getByText(/^Математика \+ Физика$/).first().click();
  await page.getByRole('button', { name: /экспресс/i }).click();
  await page.waitForURL(/\/exam\/[0-9a-f-]+$/);
  const sessionId = page.url().split('/').pop()!;
  await firstOption(page).click();
  await expect.poll(() => answeredOnServer(sessionId)).toBe(1);

  // Экспресс длится 50 минут: сдвигаем начало так, чтобы осталось несколько секунд.
  await db.testSession.update({
    where: { id: sessionId },
    data: { startedAt: new Date(Date.now() - 50 * 60_000 + 8_000) },
  });
  await page.reload();
  await expect(firstOption(page)).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/время вышло/i).first()).toBeVisible({ timeout: 15_000 });
  await context.setOffline(false);
  await page.waitForURL(/\/review$/, { timeout: 40_000 });
  const session = await db.testSession.findUniqueOrThrow({ where: { id: sessionId } });
  expect(['completed', 'timed_out']).toContain(session.status);
});
