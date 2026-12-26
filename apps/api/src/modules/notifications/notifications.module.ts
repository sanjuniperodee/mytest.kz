import { Module } from '@nestjs/common';
import { AdminGuard } from '../../common/guards/admin.guard';
import { PrismaModule } from '../../database/prisma.module';
import { StudyModule } from '../study/study.module';
import { TelegramModule } from '../telegram/telegram.module';
import { TestScorerService } from '../tests/test-scorer.service';
import { AdminNotificationsController } from './admin-notifications.controller';
import { MailModule } from './channels/mail.module';
import { WebPushService } from './channels/web-push.service';
import { NotificationPreferencesService } from './notification-preferences.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsSchedulerService } from './notifications-scheduler.service';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [PrismaModule, TelegramModule, MailModule, StudyModule],
  controllers: [AdminNotificationsController, NotificationsController],
  providers: [
    NotificationsService,
    NotificationsSchedulerService,
    NotificationPreferencesService,
    WebPushService,
    TestScorerService,
    AdminGuard,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
