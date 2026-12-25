import { Module } from '@nestjs/common';
import { TestsModule } from '../tests/tests.module';
import { QuestionQualityService } from './question-quality.service';
import { QuestionRescoreService } from './question-rescore.service';
import { QuestionsController } from './questions.controller';
import { QuestionsService } from './questions.service';

@Module({
  imports: [TestsModule],
  controllers: [QuestionsController],
  providers: [QuestionsService, QuestionQualityService, QuestionRescoreService],
  exports: [QuestionsService],
})
export class QuestionsModule {}
