import { ConfigService } from '@nestjs/config';
import type { BillingService } from '../src/modules/billing/billing.service';
import { KaspiReconcileService } from '../src/modules/billing/kaspi-reconcile.service';
import type { TelegramBotService } from '../src/modules/telegram/telegram-bot.service';

describe('Kaspi session alerts', () => {
  const HOUR = 60 * 60 * 1000;
  const start = Date.parse('2026-12-26T10:00:00Z');

  const setup = (delivered = true) => {
    const status = { configured: true, sessionActive: true };
    const notifyAdmin = jest.fn<Promise<boolean>, [string]>(async () => delivered);
    const service = new KaspiReconcileService(
      new ConfigService({ PUBLIC_SITE_URL: 'https://example.kz/?a=1&b=<2>' }),
      { kaspiSetupStatus: async () => ({ ...status }) } as unknown as BillingService,
      {
        notifyAdmin,
        escapeForTelegram: (text: string) =>
          text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
      } as unknown as TelegramBotService,
    );
    const probe = (active: boolean, atHours: number) => {
      status.sessionActive = active;
      return service.probeKaspiSession(new Date(start + atHours * HOUR));
    };
    return { status, notifyAdmin, probe, service };
  };

  it('says nothing while the session is alive', async () => {
    const { probe, notifyAdmin } = setup();
    await probe(true, 0);
    await probe(true, 1);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it('ignores a single failed check: the sidecar restarts with every release', async () => {
    const { probe, notifyAdmin } = setup();
    await probe(true, 0);
    await probe(false, 0.05);
    await probe(true, 0.1);
    await probe(false, 0.15);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it('writes once when it goes down, every 12 hours while down, and once when it is back', async () => {
    const { probe, notifyAdmin } = setup();
    await probe(true, 0);
    await probe(false, 0.95);
    await probe(false, 1);
    await probe(false, 2);
    await probe(false, 12.9);
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    await probe(false, 13);
    expect(notifyAdmin).toHaveBeenCalledTimes(2);
    await probe(true, 14);
    await probe(true, 15);
    expect(notifyAdmin).toHaveBeenCalledTimes(3);
    await probe(false, 16);
    await probe(false, 16.05);
    expect(notifyAdmin).toHaveBeenCalledTimes(4);
  });

  it('reports a session that is already down after a restart', async () => {
    const { probe, notifyAdmin } = setup();
    await probe(false, 0);
    await probe(false, 0.05);
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
  });

  it('tries again when Telegram did not take the message', async () => {
    const { probe, notifyAdmin } = setup(false);
    await probe(false, 0);
    await probe(false, 0.05);
    await probe(false, 0.1);
    expect(notifyAdmin).toHaveBeenCalledTimes(2);
  });

  it('stays silent when Kaspi is not configured', async () => {
    const { status, probe, notifyAdmin } = setup();
    status.configured = false;
    await probe(false, 0);
    await probe(false, 0.05);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it('escapes the link for Telegram HTML', async () => {
    const { probe, notifyAdmin } = setup();
    await probe(false, 0);
    await probe(false, 0.05);
    const html = notifyAdmin.mock.calls[0][0];
    expect(html).not.toMatch(/&b|<2>/);
    expect(html).toContain('/dashboard/kaspi-setup');
  });
});
