import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ChannelMemberGuard } from '../../common/guards/channel-member.guard';
import { PremiumGuard } from '../../common/guards/premium.guard';
import { ExplanationAccessGuard, type FreeExplanationInfo } from '../../common/guards/explanation-access.guard';
import { PremiumFeature } from '../../common/decorators/premium-feature.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TestSessionService } from './test-session.service';
import { MistakesService } from './mistakes.service';
import { StartTestDto } from './dto/start-test.dto';
import { MistakesPracticeDto } from './dto/mistakes-practice.dto';
import { SubmitAnswerDto } from './dto/submit-answer.dto';

@Controller('tests')
@UseGuards(AuthGuard('jwt'), ChannelMemberGuard)
export class TestsController {
  constructor(
    private testSessionService: TestSessionService,
    private mistakesService: MistakesService,
  ) {}

  @Get('mistakes/summary')
  async mistakesSummary(@CurrentUser('id') userId: string) {
    return this.mistakesService.getSummary(userId);
  }

  @Get('mistakes/subjects/:subjectId')
  async mistakesSubjectDetail(
    @CurrentUser('id') userId: string,
    @Param('subjectId') subjectId: string,
    @Query('examTypeId') examTypeId?: string,
  ) {
    return this.mistakesService.getSubjectDetail(userId, subjectId, examTypeId);
  }

  @Get('mistakes/subjects/:subjectId/questions')
  async mistakesSubjectQuestions(
    @CurrentUser('id') userId: string,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
  ) {
    return this.mistakesService.getSubjectQuestions(userId, subjectId);
  }

  @Post('mistakes/practice')
  @UseGuards(PremiumGuard)
  @PremiumFeature('mistakesPractice')
  async mistakesPractice(
    @CurrentUser('id') userId: string,
    @Body() dto: MistakesPracticeDto,
  ) {
    return this.testSessionService.startRemediationSession(userId, dto.language, {
      examTypeId: dto.examTypeId,
      subjectId: dto.subjectId,
      topicId: dto.topicId,
      themeId: dto.themeId,
      unclassifiedOnly: dto.unclassifiedOnly,
      limit: dto.limit,
      durationMins: dto.durationMins,
    });
  }

  @Post('start')
  async startTest(
    @CurrentUser('id') userId: string,
    @Body() dto: StartTestDto,
  ) {
    return this.testSessionService.startTest(
      userId,
      dto.templateId,
      dto.language,
      dto.profileSubjectIds,
      dto.entScope,
    );
  }

  @Get('sessions')
  async getSessions(
    @CurrentUser('id') userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('examTypeId') examTypeId?: string,
    @Query('status') status?: string,
  ) {
    return this.testSessionService.getSessions(
      userId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 10,
      {
        examTypeId,
        status:
          status === 'in_progress' ||
          status === 'completed' ||
          status === 'timed_out' ||
          status === 'abandoned'
            ? status
            : undefined,
      },
    );
  }

  @Get('sessions/:id')
  async getSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.getSession(sessionId, userId);
  }

  @Post('sessions/:id/answer')
  async submitAnswer(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
    @Body() dto: SubmitAnswerDto,
  ) {
    return this.testSessionService.submitAnswer(
      sessionId,
      userId,
      dto.questionId,
      dto.selectedIds,
      dto.timeSpentSecs,
    );
  }

  @Post('sessions/:id/finish')
  async finishTest(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.finishTest(sessionId, userId);
  }

  @Post('sessions/:id/pause')
  async pauseSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.pauseSession(sessionId, userId);
  }

  @Post('sessions/:id/resume')
  async resumeSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.resumeSession(sessionId, userId);
  }

  @Post('sessions/:id/retake')
  @UseGuards(PremiumGuard)
  @PremiumFeature('retake')
  async retakeEntSession(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.startEntRetakeSession(userId, sessionId);
  }

  @Get('sessions/:id/review')
  async getReview(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
  ) {
    return this.testSessionService.getReview(sessionId, userId);
  }

  @Get('sessions/:id/review/:questionId/explanation')
  @UseGuards(ExplanationAccessGuard)
  @PremiumFeature('explanations')
  async getExplanation(
    @CurrentUser('id') userId: string,
    @Param('id') sessionId: string,
    @Param('questionId') questionId: string,
    @Req() request: { freeExplanation?: FreeExplanationInfo },
  ) {
    const result = await this.testSessionService.getExplanation(sessionId, userId, questionId);
    // Без подписки: сколько бесплатных объяснений в этом тесте ещё осталось.
    return request.freeExplanation ? { ...result, freeExplanation: request.freeExplanation } : result;
  }
}
