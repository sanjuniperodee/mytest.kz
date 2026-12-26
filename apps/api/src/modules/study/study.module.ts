import { Module } from '@nestjs/common';
import { ChannelMemberGuard } from '../../common/guards/channel-member.guard';
import { TelegramModule } from '../telegram/telegram.module';
import { StudyRepository } from './infrastructure/study.repository';
import { StudyController } from './study.controller';
import { StudyService } from './study.service';

@Module({
  imports: [TelegramModule],
  controllers: [StudyController],
  providers: [StudyService, StudyRepository, ChannelMemberGuard],
  exports: [StudyRepository],
})
export class StudyModule {}
