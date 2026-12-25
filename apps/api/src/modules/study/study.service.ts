import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  estimateEntScoreFromExpress,
  isEntProfileSubjectPairAllowed,
  type DailyPracticeAnswerResult,
  type DailyPracticeSet,
  type StudyOverview,
  type StudyProfile,
  type StudyScore,
} from '@bilimland/shared';
import { AccessService } from '../subscriptions/access.service';
import { MonetizationService } from '../subscriptions/monetization.service';
import { toSessionQuestionPayload } from '../tests/session-question-payload';
import { pickDailySet, type DailyCandidates } from './domain/daily-set';
import { scheduleReviews } from './domain/review-schedule';
import { currentStreak, daysBetween, studyDay } from './domain/study-day';
import {
  StudyRepository,
  type OutcomeRow,
  type PracticeMetadata,
  type PracticeSession,
} from './infrastructure/study.repository';
import type { StudyProfileDto } from './study.dto';

/** Сколько слабых тем участвует в подборке. */
const WEAK_TOPICS = 5;

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function imageList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((url): url is string => typeof url === 'string' && url.trim() !== '')
    : [];
}

@Injectable()
export class StudyService {
  constructor(
    private readonly repo: StudyRepository,
    private readonly access: AccessService,
    private readonly monetization: MonetizationService,
  ) {}

  async overview(userId: string, now = new Date()): Promise<StudyOverview> {
    const day = studyDay(now);
    const examTypeId = await this.entExamId();
    const [profile, outcomes, practice, score, questions] = await Promise.all([
      this.profile(userId, examTypeId),
      this.repo.outcomes(userId, examTypeId),
      this.repo.latestPractice(userId, day),
      this.score(userId, examTypeId),
      this.setSize(userId),
    ]);
    const activeDays = new Set(outcomes.map((row) => row.day));
    const daysLeft = profile.examDate ? daysBetween(day, profile.examDate) : null;
    const answers = practice?.answers ?? [];
    return {
      day,
      profile,
      daysLeft: daysLeft != null && daysLeft >= 0 ? daysLeft : null,
      streak: { current: currentStreak(activeDays, day), doneToday: activeDays.has(day) },
      score,
      daily: {
        questions: practice?.totalQuestions ?? questions.size,
        answered: answers.filter((answer) => answer.answeredAt).length,
        correct: answers.filter((answer) => answer.isCorrect).length,
        dueReviews: [...scheduleReviews(outcomes).values()].filter((dueOn) => dueOn <= day).length,
      },
    };
  }

  async updateProfile(userId: string, dto: StudyProfileDto): Promise<StudyProfile> {
    const examTypeId = await this.entExamId();
    const current = await this.profile(userId, examTypeId);
    if (dto.profileSubjectIds) await this.assertPair(examTypeId, dto.profileSubjectIds);
    if (dto.examDate && Number.isNaN(Date.parse(dto.examDate))) {
      throw new BadRequestException('INVALID_EXAM_DATE');
    }
    const profile: StudyProfile = {
      profileSubjectIds: dto.profileSubjectIds ?? current.profileSubjectIds,
      examDate: dto.examDate === undefined ? current.examDate : dto.examDate,
    };
    await this.repo.saveProfile(userId, profile);
    return profile;
  }

  async openDaily(
    userId: string,
    language: string,
    next: boolean,
    now = new Date(),
  ): Promise<DailyPracticeSet> {
    const day = studyDay(now);
    const [latest, setSize] = await Promise.all([
      this.repo.latestPractice(userId, day),
      this.setSize(userId),
    ]);
    const finished = latest?.answers.every((answer) => answer.answeredAt) ?? false;
    if (latest && !(next && finished)) return this.toSet(latest, setSize.unlimited);
    if (latest && !setSize.unlimited) {
      throw new BadRequestException({ code: 'DAILY_PRACTICE_DONE', message: 'DAILY_PRACTICE_DONE' });
    }
    if (setSize.size === 0) {
      throw new BadRequestException({ code: 'DAILY_PRACTICE_OFF', message: 'DAILY_PRACTICE_OFF' });
    }

    const examTypeId = await this.entExamId();
    const picks = pickDailySet(await this.candidates(userId, examTypeId, language, day), setSize.size);
    if (picks.length === 0) {
      throw new BadRequestException({ code: 'NO_QUESTIONS', message: 'NO_QUESTIONS' });
    }
    const created = await this.repo.createPractice({
      userId,
      examTypeId,
      language,
      afterSessionId: latest?.id ?? null,
      metadata: {
        kind: 'daily_practice',
        day,
        order: picks.map((pick) => pick.questionId),
        reasons: Object.fromEntries(picks.map((pick) => [pick.questionId, pick.reason])),
      },
    });
    return this.toSet(created, setSize.unlimited);
  }

  async answer(
    userId: string,
    sessionId: string,
    questionId: string,
    selectedIds: string[],
  ): Promise<DailyPracticeAnswerResult> {
    const answer = await this.repo.practiceAnswer(userId, sessionId, questionId);
    if (!answer) throw new NotFoundException('Question not in this practice');
    const options = answer.question.answerOptions;
    const correctIds = options.filter((option) => option.isCorrect).map((option) => option.id);

    let final = { selectedIds: answer.selectedIds, isCorrect: answer.isCorrect === true };
    if (!answer.answeredAt) {
      const chosen = [...new Set(selectedIds)];
      if (chosen.length === 0 || !chosen.every((id) => options.some((option) => option.id === id))) {
        throw new BadRequestException('INVALID_SELECTION');
      }
      final = {
        selectedIds: chosen,
        isCorrect:
          chosen.length === correctIds.length && chosen.every((id) => correctIds.includes(id)),
      };
      const saved = await this.repo.saveAnswer(answer.id, sessionId, chosen, final.isCorrect);
      // Параллельный запрос ответил раньше — показываем его результат, он уже окончательный.
      if (!saved) return this.answer(userId, sessionId, questionId, selectedIds);
    }

    const examTypeId = await this.entExamId();
    const schedule = scheduleReviews(await this.repo.outcomes(userId, examTypeId));
    return {
      questionId,
      ...final,
      correctIds,
      explanation: answer.question.explanation,
      explanationImageUrls: imageList(answer.question.imageUrls),
      nextReviewOn: schedule.get(questionId) ?? null,
    };
  }

  private async entExamId(): Promise<string> {
    const exam = await this.repo.entExam();
    if (!exam) throw new NotFoundException('ENT_NOT_CONFIGURED');
    return exam.id;
  }

  private async profile(userId: string, examTypeId: string): Promise<StudyProfile> {
    const saved = await this.repo.profile(userId);
    const pair = saved?.profileSubjectIds ?? [];
    return {
      profileSubjectIds: pair.length === 2 ? pair : await this.repo.lastProfilePair(userId, examTypeId),
      examDate: saved?.examDate ?? null,
    };
  }

  private async assertPair(examTypeId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const subjects = await this.repo.subjects(examTypeId);
    const slugs = ids.map((id) => subjects.find((s) => s.id === id && !s.isMandatory)?.slug ?? '');
    const allowed =
      isEntProfileSubjectPairAllowed(slugs, 'ru') || isEntProfileSubjectPairAllowed(slugs, 'kk');
    if (!allowed) throw new BadRequestException('INVALID_PROFILE_PAIR');
  }

  private async setSize(userId: string): Promise<{ size: number; unlimited: boolean }> {
    const { dailyPractice } = await this.monetization.getConfig();
    const unlimited =
      !this.monetization.isPremiumFeature('mistakesPractice') ||
      (await this.access.hasPaidAccess(userId));
    return {
      size: unlimited ? dailyPractice.paidQuestions : dailyPractice.freeQuestions,
      unlimited,
    };
  }

  private async candidates(
    userId: string,
    examTypeId: string,
    language: string,
    day: string,
  ): Promise<DailyCandidates> {
    const [profile, outcomes, subjects] = await Promise.all([
      this.profile(userId, examTypeId),
      this.repo.outcomes(userId, examTypeId),
      this.repo.subjects(examTypeId),
    ]);
    const due = [...scheduleReviews(outcomes)]
      .filter(([, dueOn]) => dueOn <= day)
      .sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([questionId]) => questionId);
    const subjectIds = subjects
      .filter((subject) => subject.isMandatory || profile.profileSubjectIds.includes(subject.id))
      .map((subject) => subject.id);
    const [available, unseen] = await Promise.all([
      this.repo.availableIds(due, language),
      this.repo.unseen(subjectIds, [...new Set(outcomes.map((row) => row.questionId))], language),
    ]);
    const fresh = shuffle(unseen);
    return {
      due: due.filter((id) => available.has(id)),
      weakTopics: this.weakTopics(outcomes).map((topicId) =>
        fresh.filter((question) => question.topicId === topicId).map((question) => question.id),
      ),
      fresh: fresh.map((question) => question.id),
    };
  }

  /** Темы с наибольшим числом вопросов, на которые последний ответ — неверный. */
  private weakTopics(outcomes: OutcomeRow[]): string[] {
    const latest = new Map(outcomes.map((row) => [row.questionId, row]));
    const wrong = new Map<string, number>();
    for (const row of latest.values()) {
      if (!row.isCorrect) wrong.set(row.topicId, (wrong.get(row.topicId) ?? 0) + 1);
    }
    return [...wrong]
      .sort(([, a], [, b]) => b - a)
      .slice(0, WEAK_TOPICS)
      .map(([topicId]) => topicId);
  }

  private async score(userId: string, examTypeId: string): Promise<StudyScore | null> {
    const full = await this.repo.latestFullEnt(userId, examTypeId);
    if (full) {
      return {
        value: full.rawScore!,
        max: 140,
        estimated: false,
        sessionId: full.id,
        takenAt: full.finishedAt!.toISOString(),
      };
    }
    const express = await this.repo.latestExpress(userId, examTypeId);
    if (!express) return null;
    const estimate = estimateEntScoreFromExpress(express.sections);
    return {
      value: estimate.score,
      max: estimate.max,
      estimated: true,
      sessionId: express.id,
      takenAt: express.finishedAt.toISOString(),
    };
  }

  private toSet(session: PracticeSession, canContinue: boolean): DailyPracticeSet {
    const metadata = session.metadata as unknown as PracticeMetadata;
    const byQuestion = new Map(session.answers.map((answer) => [answer.questionId, answer]));
    return {
      sessionId: session.id,
      day: metadata.day,
      language: session.language,
      canContinue,
      items: metadata.order.flatMap((questionId) => {
        const answer = byQuestion.get(questionId);
        if (!answer) return [];
        const { topic, answerOptions, ...question } = answer.question;
        return [
          {
            question: toSessionQuestionPayload({
              ...question,
              answerOptions: answerOptions.map(({ id, content, sortOrder }) => ({ id, content, sortOrder })),
            }),
            subjectName: question.subject.name,
            topicName: topic.name,
            reason: metadata.reasons[questionId] ?? 'new',
            result: answer.answeredAt
              ? {
                  questionId,
                  selectedIds: answer.selectedIds,
                  isCorrect: answer.isCorrect === true,
                  correctIds: answerOptions.filter((o) => o.isCorrect).map((o) => o.id),
                  explanation: question.explanation,
                  explanationImageUrls: imageList(question.imageUrls),
                  nextReviewOn: null,
                }
              : null,
          },
        ];
      }),
    };
  }
}
