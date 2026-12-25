import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ChannelMemberGuard } from '../../common/guards/channel-member.guard';
import { DailyAnswerDto, DailyPracticeDto, StudyProfileDto } from './study.dto';
import { StudyService } from './study.service';

@Controller('study')
@UseGuards(AuthGuard('jwt'), ChannelMemberGuard)
export class StudyController {
  constructor(private readonly study: StudyService) {}

  @Get('overview')
  overview(@CurrentUser('id') userId: string) {
    return this.study.overview(userId);
  }

  @Patch('profile')
  updateProfile(@CurrentUser('id') userId: string, @Body() dto: StudyProfileDto) {
    return this.study.updateProfile(userId, dto);
  }

  @Post('daily')
  daily(@CurrentUser('id') userId: string, @Body() dto: DailyPracticeDto) {
    return this.study.openDaily(userId, dto.language, dto.next === true);
  }

  @Post('daily/:sessionId/answer')
  answer(
    @CurrentUser('id') userId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: DailyAnswerDto,
  ) {
    return this.study.answer(userId, sessionId, dto.questionId, dto.selectedIds);
  }
}
