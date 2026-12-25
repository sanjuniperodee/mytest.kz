import { BadRequestException } from '@nestjs/common';
import { ENT_CONFIG } from '@bilimland/shared';
import { TestScorerService } from '../src/modules/tests/test-scorer.service';
import { TestSessionService } from '../src/modules/tests/test-session.service';
import { TestGeneratorService } from '../src/modules/tests/test-generator.service';
import { UsersService } from '../src/modules/users/users.service';
import { staticMonetization } from './helpers/monetization';

function makeAnswerOptions(optionCount: number, correctCount: number) {
  return Array.from({ length: optionCount }, (_, i) => ({
    isCorrect: i < correctCount,
  }));
}

/**
 * Wraps a partial Prisma mock with `$transaction` that delegates the callback
 * back to the same mock, so transactional code paths (testSession.create,
 * funnelStep.create, etc.) work transparently in unit tests.
 */
function withTransactionSupport(prismaMock: any): any {
  (prismaMock as any).$transaction = jest.fn((cb: any) => cb(prismaMock));
  return prismaMock;
}

/**
 * Returns a ready-to-use AccessService mock that supports both the
 * transaction-aware (`Tx`) variant called by the new startTest flow and the
 * legacy standalone variant used elsewhere.
 */
function mockAccessService(): any {
  return {
    assertAndConsumeAttempt: jest.fn().mockResolvedValue(undefined),
    assertAndConsumeAttemptTx: jest.fn().mockResolvedValue(undefined),
  };
}

type EntSectionSeed = {
  subjectId: string;
  slug: string;
  isMandatory: boolean;
  questionCount: number;
  sortOrder: number;
};

const ENT_FULL_SECTIONS: EntSectionSeed[] = [
  { subjectId: 'history', slug: 'history_kz', isMandatory: true, questionCount: 20, sortOrder: 1 },
  { subjectId: 'reading', slug: 'reading_literacy', isMandatory: true, questionCount: 10, sortOrder: 2 },
  { subjectId: 'math-lit', slug: 'math_literacy', isMandatory: true, questionCount: 10, sortOrder: 3 },
  { subjectId: 'profile-1', slug: 'math', isMandatory: false, questionCount: 40, sortOrder: 4 },
  { subjectId: 'profile-2', slug: 'physics', isMandatory: false, questionCount: 40, sortOrder: 5 },
];

function makeQuestionIds(subjectId: string, count: number): string[] {
  return Array.from({ length: count }, (_, idx) => `${subjectId}-q${idx + 1}`);
}

function buildEntFullSessionForScoring(params?: {
  allCorrect?: boolean;
  correctQuestionIds?: Set<string>;
}) {
  const questionOrder: string[] = [];
  const sectionsMeta = ENT_FULL_SECTIONS.map((sec) => ({
    subjectId: sec.subjectId,
    isMandatory: sec.isMandatory,
    questionCount: sec.questionCount,
    sortOrder: sec.sortOrder,
    profileHeavyFrom: sec.isMandatory ? null : 31,
  }));
  const questionIdsBySubject = new Map<string, string[]>();

  const answers: any[] = [];
  for (const sec of ENT_FULL_SECTIONS) {
    const ids = makeQuestionIds(sec.subjectId, sec.questionCount);
    questionIdsBySubject.set(sec.subjectId, ids);
    for (let idx = 0; idx < ids.length; idx++) {
      const qid = ids[idx];
      const indexInSection = idx + 1;
      questionOrder.push(qid);
      const shouldBeCorrect =
        params?.allCorrect === true || (params?.correctQuestionIds?.has(qid) ?? false);

      let answerOptions: Array<{ id: string; isCorrect: boolean }>;
      let selectedIds: string[];
      if (!sec.isMandatory) {
        if (indexInSection <= ENT_CONFIG.profileTier1Count) {
          answerOptions = [
            { id: `opt-${qid}`, isCorrect: true },
            ...Array.from({ length: ENT_CONFIG.profileTier1OptionCount - 1 }, (_, i) => ({
              id: `wrong-${qid}-${i}`,
              isCorrect: false,
            })),
          ];
          selectedIds = shouldBeCorrect ? [answerOptions[0].id] : [];
        } else if (indexInSection <= ENT_CONFIG.profileTier1Count + ENT_CONFIG.profileTier2ACount) {
          answerOptions = [
            ...Array.from({ length: ENT_CONFIG.profileTier2ACorrectCount }, (_, i) => ({
              id: `opt-${qid}-${i}`,
              isCorrect: true,
            })),
            ...Array.from(
              {
                length:
                  ENT_CONFIG.profileTier2AOptionCount - ENT_CONFIG.profileTier2ACorrectCount,
              },
              (_, i) => ({
                id: `wrong-${qid}-a-${i}`,
                isCorrect: false,
              }),
            ),
          ];
          selectedIds = shouldBeCorrect
            ? answerOptions.filter((o) => o.isCorrect).map((o) => o.id)
            : [];
        } else {
          answerOptions = [
            ...Array.from({ length: ENT_CONFIG.profileTier2BCorrectCount }, (_, i) => ({
              id: `opt-${qid}-b-${i}`,
              isCorrect: true,
            })),
            ...Array.from(
              {
                length:
                  ENT_CONFIG.profileTier2BOptionCount - ENT_CONFIG.profileTier2BCorrectCount,
              },
              (_, i) => ({
                id: `wrong-${qid}-b-${i}`,
                isCorrect: false,
              }),
            ),
          ];
          selectedIds = shouldBeCorrect
            ? answerOptions.filter((o) => o.isCorrect).map((o) => o.id)
            : [];
        }
      } else {
        answerOptions = [
          { id: `opt-${qid}`, isCorrect: true },
          { id: `wrong-${qid}`, isCorrect: false },
        ];
        selectedIds = shouldBeCorrect ? [`opt-${qid}`] : [];
      }

      answers.push({
        id: `ans-${qid}`,
        questionId: qid,
        selectedIds,
        question: {
          subjectId: sec.subjectId,
          scoreWeight: sec.isMandatory ? null : 5,
          answerOptions,
          subject: {
            id: sec.subjectId,
            name: sec.slug,
            slug: sec.slug,
            isMandatory: sec.isMandatory,
          },
        },
      });
    }
  }

  return {
    session: {
      id: 'ent-full-session',
      metadata: {
        entScope: 'full',
        sections: sectionsMeta,
        questionOrder,
      },
      examType: { slug: 'ent' },
      answers,
    },
    questionIdsBySubject,
  };
}

function buildGeneratedSections(
  profile2Count: number = ENT_CONFIG.profileQuestionsPerSubject,
) {
  return [
    {
      subjectId: 'history',
      questionIds: makeQuestionIds('history', 20),
      sortOrder: 1,
      profileHeavyFrom: null,
    },
    {
      subjectId: 'reading',
      questionIds: makeQuestionIds('reading', 10),
      sortOrder: 2,
      profileHeavyFrom: null,
    },
    {
      subjectId: 'math-lit',
      questionIds: makeQuestionIds('math-lit', 10),
      sortOrder: 3,
      profileHeavyFrom: null,
    },
    {
      subjectId: 'profile-1',
      questionIds: makeQuestionIds('profile-1', ENT_CONFIG.profileQuestionsPerSubject),
      sortOrder: 4,
      profileHeavyFrom: 31,
    },
    {
      subjectId: 'profile-2',
      questionIds: makeQuestionIds('profile-2', profile2Count),
      sortOrder: 5,
      profileHeavyFrom: 31,
    },
  ];
}

function integrityQuestionRowsForSections(
  sections: Array<{ subjectId: string; questionIds: string[] }>,
  examTypeId: string,
) {
  return sections.flatMap((sec) =>
    sec.questionIds.map((id) => ({
      id,
      subjectId: sec.subjectId,
      examTypeId,
      topic: { subjectId: sec.subjectId },
    })),
  );
}

function mockQuestionFindManyForIntegrity(
  sections: Array<{ subjectId: string; questionIds: string[] }>,
  examTypeId: string,
) {
  const byId = new Map(
    integrityQuestionRowsForSections(sections, examTypeId).map((r) => [r.id, r]),
  );
  return jest.fn().mockImplementation((args: any) => {
    const ids: string[] = args?.where?.id?.in ?? [];
    return Promise.resolve(
      ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => r != null),
    );
  });
}

describe('ENT 120/140 consistency', () => {
  it('scores ENT full with fixed 140 max and ignores custom scoreWeight', async () => {
    const prismaMock = {
      testSession: {
        findUnique: jest.fn(),
      },
      testAnswer: {
        update: jest.fn().mockResolvedValue(undefined),
      },
    } as any;
    const scorer = new TestScorerService(prismaMock);

    const built = buildEntFullSessionForScoring({ allCorrect: true });
    prismaMock.testSession.findUnique.mockResolvedValue(built.session);

    const result = await scorer.calculateScore('ent-full-session');

    expect(result.maxScore).toBe(ENT_CONFIG.maxTotalPoints);
    expect(result.rawScore).toBe(ENT_CONFIG.maxTotalPoints);
    expect(result.correctCount).toBe(ENT_CONFIG.totalQuestions);
    const profileSections = result.sections.filter((s) => s.subjectSlug === 'math' || s.subjectSlug === 'physics');
    expect(profileSections.map((s) => s.maxPoints)).toEqual([50, 50]);
  });

  it('uses 1 point for first 30 profile questions and 2 points from 31st', async () => {
    const prismaMock = {
      testSession: {
        findUnique: jest.fn(),
      },
      testAnswer: {
        update: jest.fn().mockResolvedValue(undefined),
      },
    } as any;
    const scorer = new TestScorerService(prismaMock);

    const all = buildEntFullSessionForScoring();
    const profile1Ids = all.questionIdsBySubject.get('profile-1')!;
    const correctQuestionIds = new Set<string>([profile1Ids[29], profile1Ids[30]]);
    const built = buildEntFullSessionForScoring({ correctQuestionIds });
    prismaMock.testSession.findUnique.mockResolvedValue(built.session);

    const result = await scorer.calculateScore('ent-full-session');

    expect(result.maxScore).toBe(ENT_CONFIG.maxTotalPoints);
    expect(result.rawScore).toBe(3);
    expect(result.correctCount).toBe(2);
    const heavyAnswerScore = result.answerScores.find(
      (item) => item.questionId === profile1Ids[30],
    );
    expect(heavyAnswerScore).toMatchObject({
      questionId: profile1Ids[30],
      earnedPoints: 2,
      maxPoints: 2,
      errorCount: 0,
      reviewStatus: 'correct',
    });
  });

  it('scores 2-point ENT multiple-answer questions by TotalErrors', async () => {
    const prismaMock = {
      testSession: {
        findUnique: jest.fn(),
      },
      testAnswer: {
        update: jest.fn().mockResolvedValue(undefined),
      },
    } as any;
    const scorer = new TestScorerService(prismaMock);

    const built = buildEntFullSessionForScoring();
    const profile1Ids = built.questionIdsBySubject.get('profile-1')!;
    const heavyId = profile1Ids[30];
    const heavyAnswer = built.session.answers.find((a: any) => a.questionId === heavyId);
    heavyAnswer.selectedIds = [`opt-${heavyId}-a`];
    heavyAnswer.question.answerOptions = [
      { id: `opt-${heavyId}-a`, isCorrect: true },
      { id: `opt-${heavyId}-b`, isCorrect: true },
      { id: `wrong-${heavyId}`, isCorrect: false },
    ];
    prismaMock.testSession.findUnique.mockResolvedValue(built.session);

    const result = await scorer.calculateScore('ent-full-session');

    expect(result.maxScore).toBe(ENT_CONFIG.maxTotalPoints);
    expect(result.rawScore).toBe(1);
    expect(result.correctCount).toBe(0);
    const heavyAnswerScore = result.answerScores.find(
      (item) => item.questionId === heavyId,
    );
    expect(heavyAnswerScore).toMatchObject({
      questionId: heavyId,
      earnedPoints: 1,
      maxPoints: 2,
      errorCount: 1,
      reviewStatus: 'partial',
    });
    const unansweredMandatory = result.answerScores.find(
      (item) => item.questionId === built.questionIdsBySubject.get('history')?.[0],
    );
    expect(unansweredMandatory).toMatchObject({
      earnedPoints: 0,
      maxPoints: 1,
      reviewStatus: 'unanswered',
    });
  });

  it('starts ENT full with exactly 120 questions and 40 profile questions per subject', async () => {
    const profileSubjects = ['profile-1', 'profile-2'];
    const generatedSections = buildGeneratedSections();
    const subjectMetaById: Record<string, { id: string; slug: string; isMandatory: boolean }> = {
      history: { id: 'history', slug: 'history_kz', isMandatory: true },
      reading: { id: 'reading', slug: 'reading_literacy', isMandatory: true },
      'math-lit': { id: 'math-lit', slug: 'math_literacy', isMandatory: true },
      'profile-1': { id: 'profile-1', slug: 'math', isMandatory: false },
      'profile-2': { id: 'profile-2', slug: 'physics', isMandatory: false },
    };
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              subject: subjectMetaById.history,
            },
            {
              subjectId: 'reading',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 2,
              subject: subjectMetaById.reading,
            },
            {
              subjectId: 'math-lit',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 3,
              subject: subjectMetaById['math-lit'],
            },
          ],
        }),
      },
      subscription: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sub-trial' }),
        findMany: jest.fn().mockResolvedValue([
          {
            isActive: true,
            planType: 'premium',
            startsAt: new Date(Date.now() - 1000),
            expiresAt: new Date(Date.now() + 1000 * 60),
          },
        ]),
      },
      user: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue(
          profileSubjects.map((id) => ({
            id,
            slug: subjectMetaById[id].slug,
          })),
        ),
        findUnique: jest.fn().mockImplementation(({ where: { id } }: any) =>
          Promise.resolve({
            ...subjectMetaById[id],
            name: subjectMetaById[id].slug,
          }),
        ),
      },
      question: {
        findMany: mockQuestionFindManyForIntegrity(generatedSections, 'exam-ent'),
      },
      testSession: {
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({
            id: 'session-1',
            score: null,
            ...data,
          }),
        ),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue(generatedSections),
    } as any;
    const scorerMock = {} as any;
    const mistakesMock = {} as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      scorerMock,
      mistakesMock,
      accessMock,
    );

    await service.startTest(
      'user-1',
      'tpl-ent',
      'ru',
      profileSubjects,
      'full',
    );

    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      profileSubjects,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );
    expect(prismaMock.testSession.create).toHaveBeenCalled();
    const createData = prismaMock.testSession.create.mock.calls[0][0].data;
    expect(createData.totalQuestions).toBe(ENT_CONFIG.totalQuestions);
  });

  it('starts creative ENT with reading literacy and Kazakhstan history only', async () => {
    const generatedSections = [
      {
        subjectId: 'history',
        questionIds: makeQuestionIds('history', ENT_CONFIG.creativeQuestionCounts.history_kz),
        sortOrder: 1,
        profileHeavyFrom: null,
      },
      {
        subjectId: 'reading',
        questionIds: makeQuestionIds('reading', ENT_CONFIG.creativeQuestionCounts.reading_literacy),
        sortOrder: 2,
        profileHeavyFrom: null,
      },
    ];
    const subjectMetaById: Record<string, { id: string; slug: string; isMandatory: boolean }> = {
      history: { id: 'history', slug: 'history_kz', isMandatory: true },
      reading: { id: 'reading', slug: 'reading_literacy', isMandatory: true },
      'math-lit': { id: 'math-lit', slug: 'math_literacy', isMandatory: true },
    };
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: ENT_CONFIG.durationMins,
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: ENT_CONFIG.creativeQuestionCounts.history_kz,
              selectionMode: 'random',
              sortOrder: 1,
              subject: subjectMetaById.history,
            },
            {
              subjectId: 'reading',
              questionCount: ENT_CONFIG.creativeQuestionCounts.reading_literacy,
              selectionMode: 'random',
              sortOrder: 2,
              subject: subjectMetaById.reading,
            },
            {
              subjectId: 'math-lit',
              questionCount: ENT_CONFIG.mandatoryQuestionCounts.math_literacy,
              selectionMode: 'random',
              sortOrder: 3,
              subject: subjectMetaById['math-lit'],
            },
          ],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue(Object.values(subjectMetaById)),
        findUnique: jest.fn().mockImplementation(({ where: { id } }: any) =>
          Promise.resolve({
            ...subjectMetaById[id],
            name: subjectMetaById[id].slug,
          }),
        ),
      },
      question: {
        findMany: mockQuestionFindManyForIntegrity(generatedSections, 'exam-ent'),
      },
      testSession: {
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({
            id: 'session-creative',
            score: null,
            ...data,
          }),
        ),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue(generatedSections),
    } as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await service.startTest('user-1', 'tpl-ent', 'ru', undefined, 'creative');

    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      undefined,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'creative' },
    );
    const createData = prismaMock.testSession.create.mock.calls[0][0].data;
    expect(createData.totalQuestions).toBe(ENT_CONFIG.creativeTotalQuestions);
    expect(createData.timeRemaining).toBe(ENT_CONFIG.creativeDurationMins * 60);
    expect(createData.metadata.entScope).toBe('creative');
    expect(createData.metadata.entSessionDurationMins).toBe(ENT_CONFIG.creativeDurationMins);
    expect(createData.metadata.sections.map((section: any) => section.subjectSlug)).toEqual([
      'history_kz',
      'reading_literacy',
    ]);
  });

  it('rejects too many selected answers in ENT profile multi-answer slots', async () => {
    const built = buildEntFullSessionForScoring();
    const profile1Ids = built.questionIdsBySubject.get('profile-1')!;
    const tier2AId = profile1Ids[30];
    const prismaMock = {
      testSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'session-1',
          userId: 'user-1',
          status: 'in_progress',
          startedAt: new Date(),
          templateId: null,
          metadata: built.session.metadata,
        }),
      },
      question: {
        findUnique: jest.fn().mockResolvedValue({
          answerOptions: Array.from({ length: ENT_CONFIG.profileTier2AOptionCount }, (_, i) => ({
            isCorrect: i < ENT_CONFIG.profileTier2ACorrectCount,
          })),
        }),
      },
      testAnswer: {
        findFirst: jest.fn(),
      },
    } as any;
    const service = new TestSessionService(
      prismaMock,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.submitAnswer('session-1', 'user-1', tier2AId, ['a', 'b', 'c', 'd']),
    ).rejects.toThrow('MAX_SELECTIONS_EXCEEDED:3');
    expect(prismaMock.testAnswer.findFirst).not.toHaveBeenCalled();
  });

  it('pads ENT full profile subject when tier-2 pools are empty', async () => {
    const tier1Only = Array.from({ length: 50 }, (_, i) => ({
      id: `p1-r${i + 1}`,
      answerOptions: makeAnswerOptions(4, 1),
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue(tier1Only),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      ['profile-1'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    expect(result[0].questionIds).toHaveLength(ENT_CONFIG.profileQuestionsPerSubject);
    expect(new Set(result[0].questionIds).size).toBe(ENT_CONFIG.profileQuestionsPerSubject);
  });

  it('pads Kazakhstan history ENT full when strict pools yield fewer than 20', async () => {
    const noText = Array.from({ length: 15 }, (_, i) => ({
      id: `history-no-text-${i + 1}`,
      content: { text: `${i + 1}) Қарапайым сұрақ` },
    }));
    const withText = Array.from({ length: 5 }, (_, i) => ({
      id: `history-text-${i + 1}`,
      content: { passage: { ru: `Контекст ${i + 11}` }, text: `${i + 11}) Вопрос` },
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              profileHeavyFrom: null,
              subject: { slug: 'history_kz', isMandatory: true },
            },
          ],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...noText, ...withText]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      undefined,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    expect(result[0].questionIds).toHaveLength(20);
    expect(new Set(result[0].questionIds).size).toBe(20);
  });

  it('caps max points when profile question 31 is tier-1 shaped (padded bank)', async () => {
    const prismaMock = {
      testSession: {
        findUnique: jest.fn(),
      },
      testAnswer: {
        update: jest.fn().mockResolvedValue(undefined),
      },
    } as any;
    const scorer = new TestScorerService(prismaMock);

    const built = buildEntFullSessionForScoring({ allCorrect: true });
    const profile1Ids = built.questionIdsBySubject.get('profile-1')!;
    const slot31Id = profile1Ids[30];
    const ans = built.session.answers.find((a: any) => a.questionId === slot31Id)!;
    ans.question.answerOptions = [
      { id: `opt-${slot31Id}`, isCorrect: true },
      ...Array.from({ length: ENT_CONFIG.profileTier1OptionCount - 1 }, (_, i) => ({
        id: `w-${slot31Id}-${i}`,
        isCorrect: false,
      })),
    ];
    ans.selectedIds = [`opt-${slot31Id}`];
    prismaMock.testSession.findUnique.mockResolvedValue(built.session);

    const result = await scorer.calculateScore('ent-full-session');

    expect(result.maxScore).toBe(ENT_CONFIG.maxTotalPoints - 1);
    expect(result.rawScore).toBe(ENT_CONFIG.maxTotalPoints - 1);
  });

  it('rejects unsupported ENT profile subject pairs before consuming an attempt', async () => {
    const subjectMetaById: Record<string, { id: string; slug: string; isMandatory: boolean }> = {
      history: { id: 'history', slug: 'history_kz', isMandatory: true },
      reading: { id: 'reading', slug: 'reading_literacy', isMandatory: true },
      'math-lit': { id: 'math-lit', slug: 'math_literacy', isMandatory: true },
      'profile-1': { id: 'profile-1', slug: 'math', isMandatory: false },
      'profile-2': { id: 'profile-2', slug: 'biology', isMandatory: false },
    };
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              subject: subjectMetaById.history,
            },
            {
              subjectId: 'reading',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 2,
              subject: subjectMetaById.reading,
            },
            {
              subjectId: 'math-lit',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 3,
              subject: subjectMetaById['math-lit'],
            },
          ],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'profile-1', slug: 'math' },
          { id: 'profile-2', slug: 'biology' },
        ]),
      },
      testSession: {
        create: jest.fn(),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn(),
    } as any;
    const accessMock = {
      assertAndConsumeAttempt: jest.fn(),
    } as any;
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'ru', ['profile-1', 'profile-2'], 'full'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(accessMock.assertAndConsumeAttempt).not.toHaveBeenCalled();
    expect(generatorMock.generateFromTemplate).not.toHaveBeenCalled();
    expect(prismaMock.testSession.create).not.toHaveBeenCalled();
  });

  it('allows Biology + Geography ENT profile pair for Russian and reaches generation', async () => {
    const biologyIds = makeQuestionIds('biology', ENT_CONFIG.profileQuestionsPerSubject);
    const geographyIds = makeQuestionIds('geography', ENT_CONFIG.profileQuestionsPerSubject);
    const rows = [...biologyIds, ...geographyIds].map((id) => {
      const subjectId = id.startsWith('biology') ? 'biology' : 'geography';
      return {
        id,
        subjectId,
        examTypeId: 'exam-ent',
        topic: { subjectId },
      };
    });
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'biology', slug: 'biology' },
          { id: 'geography', slug: 'geography' },
        ]),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve({
            id: where.id,
            slug: where.id,
            name: { ru: where.id, kk: where.id, en: where.id },
            isMandatory: false,
          }),
        ),
      },
      question: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      testSession: {
        create: jest.fn().mockResolvedValue({ id: 'session-ru', score: null }),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue([
        {
          subjectId: 'biology',
          questionIds: biologyIds,
          sortOrder: 1,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
        {
          subjectId: 'geography',
          questionIds: geographyIds,
          sortOrder: 2,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
      ]),
    } as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'ru', ['biology', 'geography'], 'profile'),
    ).resolves.toMatchObject({ id: 'session-ru' });
    expect(accessMock.assertAndConsumeAttempt).toHaveBeenCalledWith('user-1', 'exam-ent');
    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      ['biology', 'geography'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'profile' },
    );
    expect(prismaMock.testSession.create).toHaveBeenCalled();
  });

  it('allows Biology + Geography ENT profile pair for Kazakh and reaches generation', async () => {
    const biologyIds = makeQuestionIds('biology', ENT_CONFIG.profileQuestionsPerSubject);
    const geographyIds = makeQuestionIds('geography', ENT_CONFIG.profileQuestionsPerSubject);
    const rows = [...biologyIds, ...geographyIds].map((id) => {
      const subjectId = id.startsWith('biology') ? 'biology' : 'geography';
      return {
        id,
        subjectId,
        examTypeId: 'exam-ent',
        topic: { subjectId },
      };
    });
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'biology', slug: 'biology' },
          { id: 'geography', slug: 'geography' },
        ]),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve({
            id: where.id,
            slug: where.id,
            name: { ru: where.id, kk: where.id, en: where.id },
            isMandatory: false,
          }),
        ),
      },
      question: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      testSession: {
        create: jest.fn().mockResolvedValue({ id: 'session-1', score: null }),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue([
        {
          subjectId: 'biology',
          questionIds: biologyIds,
          sortOrder: 1,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
        {
          subjectId: 'geography',
          questionIds: geographyIds,
          sortOrder: 2,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
      ]),
    } as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'kk', ['biology', 'geography'], 'profile'),
    ).resolves.toMatchObject({ id: 'session-1' });
    expect(accessMock.assertAndConsumeAttempt).toHaveBeenCalledWith('user-1', 'exam-ent');
    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      ['biology', 'geography'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'kk',
      { entScope: 'profile' },
    );
    expect(prismaMock.testSession.create).toHaveBeenCalled();
  });

  it.each([
    ['Biology + Chemistry', ['biology', 'chemistry']],
    ['Chemistry + Physics', ['chemistry', 'physics']],
  ])('allows %s ENT profile pair for Kazakh and reaches generation', async (_label, subjectIds) => {
    const firstIds = makeQuestionIds(subjectIds[0], ENT_CONFIG.profileQuestionsPerSubject);
    const secondIds = makeQuestionIds(subjectIds[1], ENT_CONFIG.profileQuestionsPerSubject);
    const rows = [...firstIds, ...secondIds].map((id) => {
      const subjectId = id.startsWith(subjectIds[0]) ? subjectIds[0] : subjectIds[1];
      return {
        id,
        subjectId,
        examTypeId: 'exam-ent',
        topic: { subjectId },
      };
    });
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue(
          subjectIds.map((subjectId) => ({ id: subjectId, slug: subjectId })),
        ),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve({
            id: where.id,
            slug: where.id,
            name: { ru: where.id, kk: where.id, en: where.id },
            isMandatory: false,
          }),
        ),
      },
      question: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      testSession: {
        create: jest.fn().mockResolvedValue({ id: 'session-chemistry', score: null }),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue([
        {
          subjectId: subjectIds[0],
          questionIds: firstIds,
          sortOrder: 1,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
        {
          subjectId: subjectIds[1],
          questionIds: secondIds,
          sortOrder: 2,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
      ]),
    } as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'kk', subjectIds, 'profile'),
    ).resolves.toMatchObject({ id: 'session-chemistry' });
    expect(accessMock.assertAndConsumeAttempt).toHaveBeenCalledWith('user-1', 'exam-ent');
    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      subjectIds,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'kk',
      { entScope: 'profile' },
    );
    expect(prismaMock.testSession.create).toHaveBeenCalled();
  });

  it.each([
    ['Biology + Chemistry', ['biology', 'chemistry']],
    ['Chemistry + Physics', ['chemistry', 'physics']],
  ])('allows %s ENT profile pair for Russian and reaches generation', async (_label, subjectIds) => {
    const firstIds = makeQuestionIds(subjectIds[0], ENT_CONFIG.profileQuestionsPerSubject);
    const secondIds = makeQuestionIds(subjectIds[1], ENT_CONFIG.profileQuestionsPerSubject);
    const rows = [...firstIds, ...secondIds].map((id) => {
      const subjectId = id.startsWith(subjectIds[0]) ? subjectIds[0] : subjectIds[1];
      return {
        id,
        subjectId,
        examTypeId: 'exam-ent',
        topic: { subjectId },
      };
    });
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue(
          subjectIds.map((subjectId) => ({ id: subjectId, slug: subjectId })),
        ),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve({
            id: where.id,
            slug: where.id,
            name: { ru: where.id, kk: where.id, en: where.id },
            isMandatory: false,
          }),
        ),
      },
      question: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      testSession: {
        create: jest.fn().mockResolvedValue({ id: 'session-ru-chemistry', score: null }),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue([
        {
          subjectId: subjectIds[0],
          questionIds: firstIds,
          sortOrder: 1,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
        {
          subjectId: subjectIds[1],
          questionIds: secondIds,
          sortOrder: 2,
          profileHeavyFrom: ENT_CONFIG.profileTier1Count + 1,
        },
      ]),
    } as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'ru', subjectIds, 'profile'),
    ).resolves.toMatchObject({ id: 'session-ru-chemistry' });
    expect(accessMock.assertAndConsumeAttempt).toHaveBeenCalledWith('user-1', 'exam-ent');
    expect(generatorMock.generateFromTemplate).toHaveBeenCalledWith(
      'tpl-ent',
      subjectIds,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'profile' },
    );
    expect(prismaMock.testSession.create).toHaveBeenCalled();
  });

  it('starts remediation practice without consuming an attempt', async () => {
    const prismaMock = {
      question: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'q-1',
            subjectId: 'math',
            subject: {
              id: 'math',
              slug: 'math',
              name: { ru: 'Математика', kk: 'Математика', en: 'Math' },
              isMandatory: false,
            },
          },
        ]),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      testSession: {
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({
            id: 'remediation-session',
            score: null,
            ...data,
          }),
        ),
      },
    } as any;
    const mistakesMock = {
      getLatestOutcomes: jest.fn().mockResolvedValue([
        {
          questionId: 'q-1',
          examTypeId: 'exam-ent',
          subjectId: 'math',
          isCorrect: false,
        },
      ]),
      getOpenMistakeQuestionIds: jest.fn().mockReturnValue(['q-1']),
    } as any;
    const accessMock = {
      assertAndConsumeAttempt: jest.fn(),
    } as any;
    const service = new TestSessionService(
      prismaMock,
      {} as any,
      {} as any,
      mistakesMock,
      accessMock,
    );

    await expect(
      service.startRemediationSession('user-1', 'kk', { examTypeId: 'exam-ent' }),
    ).resolves.toMatchObject({ id: 'remediation-session' });
    expect(accessMock.assertAndConsumeAttempt).not.toHaveBeenCalled();
    expect(prismaMock.testSession.create).toHaveBeenCalled();
  });

  it('starts an ENT retake from a finished session with the same question order and consumes an attempt', async () => {
    const prismaMock = {
      testSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'source-session',
          userId: 'user-1',
          templateId: 'tpl-ent',
          examTypeId: 'exam-ent',
          examType: { slug: 'ent' },
          status: 'completed',
          language: 'kk',
          timeRemaining: 0,
          metadata: {
            entScope: 'profile',
            entSessionDurationMins: 80,
            questionOrder: ['q-2', 'q-1'],
            sections: [],
            profileSubjectIds: ['biology', 'geography'],
          },
          answers: [
            { questionId: 'q-1' },
            { questionId: 'q-2' },
          ],
        }),
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({
            id: 'retake-session',
            score: null,
            ...data,
          }),
        ),
      },
      visitEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as any;
    const accessMock = {
      assertAndConsumeAttempt: jest.fn(),
    } as any;
    const service = new TestSessionService(
      prismaMock,
      {} as any,
      {} as any,
      {} as any,
      accessMock,
    );

    await expect(
      service.startEntRetakeSession('user-1', 'source-session'),
    ).resolves.toMatchObject({ id: 'retake-session' });
    expect(accessMock.assertAndConsumeAttempt).toHaveBeenCalledWith('user-1', 'exam-ent');

    const createData = prismaMock.testSession.create.mock.calls[0][0].data;
    expect(createData.timeRemaining).toBe(80 * 60);
    expect(createData.metadata).toMatchObject({
      entScope: 'profile',
      retakeOfSessionId: 'source-session',
      questionOrder: ['q-2', 'q-1'],
    });
    expect(createData.answers.create.map((answer: any) => answer.questionId)).toEqual([
      'q-2',
      'q-1',
    ]);
  });

  it('excludes non-120/140 ENT sessions from profile analytics stats', async () => {
    const entValidFinished = {
      examTypeId: 'exam-ent',
      examType: { id: 'exam-ent', slug: 'ent', name: 'ENT' },
      status: 'completed',
      score: 78.5,
      rawScore: 110,
      maxScore: 140,
      totalQuestions: 120,
      correctCount: 95,
      durationSecs: 6000,
      finishedAt: new Date('2026-04-01T10:00:00.000Z'),
    };
    const entInvalidFinished = {
      examTypeId: 'exam-ent',
      examType: { id: 'exam-ent', slug: 'ent', name: 'ENT' },
      status: 'completed',
      score: 90,
      rawScore: 18,
      maxScore: 20,
      totalQuestions: 20,
      correctCount: 18,
      durationSecs: 900,
      finishedAt: new Date('2026-04-02T10:00:00.000Z'),
    };
    const nuetFinished = {
      examTypeId: 'exam-nuet',
      examType: { id: 'exam-nuet', slug: 'nuet', name: 'NUET' },
      status: 'completed',
      score: 65,
      rawScore: 20,
      maxScore: 30,
      totalQuestions: 30,
      correctCount: 20,
      durationSecs: 2400,
      finishedAt: new Date('2026-04-03T10:00:00.000Z'),
    };
    const entInvalidInProgress = {
      examTypeId: 'exam-ent',
      examType: { id: 'exam-ent', slug: 'ent', name: 'ENT' },
      status: 'in_progress',
      score: null,
      rawScore: null,
      maxScore: null,
      totalQuestions: 20,
      correctCount: null,
      durationSecs: null,
      finishedAt: null,
    };
    const entValidInProgress = {
      examTypeId: 'exam-ent',
      examType: { id: 'exam-ent', slug: 'ent', name: 'ENT' },
      status: 'in_progress',
      score: null,
      rawScore: null,
      maxScore: null,
      totalQuestions: 120,
      correctCount: null,
      durationSecs: null,
      finishedAt: null,
    };

    const prismaMock = {
      testSession: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([entValidFinished, entInvalidFinished, nuetFinished])
          .mockResolvedValueOnce([entInvalidInProgress, entValidInProgress]),
      },
    } as any;
    const accessMock = {
      getUserAccessByExam: jest.fn().mockResolvedValue([
        {
          examTypeId: 'exam-ent',
          examSlug: 'ent',
          hasAccess: true,
          reasonCode: null,
          nextAllowedAt: null,
          hasPaidTier: false,
          total: { used: 1, limit: 2, remaining: 1, isUnlimited: false },
          daily: { used: 0, limit: null, remaining: null, isUnlimited: true, nextResetAt: null },
        },
      ]),
    } as any;
    const users = new UsersService(prismaMock, {} as any, accessMock, staticMonetization());

    const stats = await users.getStats('user-1');

    expect(stats.totalTests).toBe(2);
    expect(stats.inProgressSessionsCount).toBe(1);
    const entStats = stats.byExamType.find((r) => r.examSlug === 'ent');
    expect(entStats?.testsCount).toBe(1);
    expect(entStats?.bestMaxScore).toBe(140);
    expect(entStats?.inProgressCount).toBe(1);
  });

  it('returns combined trial status when free attempts and purchased trial both exist', async () => {
    const now = new Date();
    const trialSubStartsAt = new Date(now.getTime() - 60 * 60 * 1000);
    const trialSubExpiresAt = new Date(now.getTime() + 60 * 60 * 1000);
    const prismaMock = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          telegramId: BigInt(1001),
          telegramUsername: 'u1',
          phone: '+77001112233',
          firstName: 'User',
          lastName: 'One',
          preferredLanguage: 'ru',
          isAdmin: false,
          isChannelMember: true,
          channelCheckedAt: now,
          entTrialUsed: 1,
        }),
      },
      subscription: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sub-trial' }),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sub-trial',
            userId: 'user-1',
            isActive: true,
            planType: 'trial',
            startsAt: trialSubStartsAt,
            expiresAt: trialSubExpiresAt,
          },
        ]),
      },
      testSession: {
        count: jest.fn().mockResolvedValue(0),
      },
      userExamEntitlement: {
        findFirst: jest.fn().mockResolvedValue({
          totalAttemptsLimit: 2,
          usedAttemptsTotal: 1,
        }),
        aggregate: jest.fn().mockResolvedValue({
          _sum: { usedAttemptsTotal: 0 },
        }),
      },
    } as any;
    const accessMock = {
      ensureFreeEntitlementsForUser: jest.fn().mockResolvedValue(undefined),
      getUserAccessByExam: jest.fn().mockResolvedValue([
        {
          examTypeId: 'exam-ent',
          examSlug: 'ent',
          hasAccess: true,
          reasonCode: null,
          nextAllowedAt: null,
          hasPaidTier: false,
          // total — только платные/выданные попытки; бесплатная квота дня — в `free`.
          total: { used: 1, limit: 2, remaining: 1, isUnlimited: false },
          daily: { used: 0, limit: null, remaining: null, isUnlimited: true, nextResetAt: null },
          free: { dailyLimit: 1, usedToday: 0, remainingToday: 1, nextResetAt: '2030-01-01T19:00:00.000Z' },
        },
      ]),
    } as any;
    const users = new UsersService(prismaMock, {} as any, accessMock, staticMonetization());

    const profile = await users.getProfile('user-1');
    const ent = profile?.trialStatus?.ent;

    expect(profile?.hasActiveSubscription).toBe(true);
    expect(ent?.freeRemaining).toBe(1);
    expect(ent?.freeDailyLimit).toBe(1);
    expect(ent?.nextFreeAt).toBe('2030-01-01T19:00:00.000Z');
    expect(ent?.paidTrialRemaining).toBe(1);
    expect(ent?.totalRemaining).toBe(2);
    expect(ent?.exhausted).toBe(false);
  });

  it('rejects ENT full start when generated composition is not exactly 120', async () => {
    const generatedSections = buildGeneratedSections(39);
    const subjectMetaById: Record<string, { id: string; slug: string; isMandatory: boolean }> = {
      history: { id: 'history', slug: 'history_kz', isMandatory: true },
      reading: { id: 'reading', slug: 'reading_literacy', isMandatory: true },
      'math-lit': { id: 'math-lit', slug: 'math_literacy', isMandatory: true },
      'profile-1': { id: 'profile-1', slug: 'math', isMandatory: false },
      'profile-2': { id: 'profile-2', slug: 'physics', isMandatory: false },
    };
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examTypeId: 'exam-ent',
          durationMins: 240,
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              subject: subjectMetaById.history,
            },
            {
              subjectId: 'reading',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 2,
              subject: subjectMetaById.reading,
            },
            {
              subjectId: 'math-lit',
              questionCount: 10,
              selectionMode: 'random',
              sortOrder: 3,
              subject: subjectMetaById['math-lit'],
            },
          ],
        }),
      },
      subscription: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          {
            isActive: true,
            planType: 'premium',
            startsAt: new Date(Date.now() - 1000),
            expiresAt: new Date(Date.now() + 1000 * 60),
          },
        ]),
      },
      user: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      subject: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'profile-1', slug: 'math' },
            { id: 'profile-2', slug: 'physics' },
          ]),
        findUnique: jest.fn().mockImplementation(({ where: { id } }: any) =>
          Promise.resolve({
            ...subjectMetaById[id],
            name: subjectMetaById[id].slug,
          }),
        ),
      },
      question: {
        findMany: mockQuestionFindManyForIntegrity(generatedSections, 'exam-ent'),
      },
      testSession: {
        create: jest.fn(),
      },
    } as any;
    const generatorMock = {
      generateFromTemplate: jest.fn().mockResolvedValue(generatedSections),
    } as any;
    const scorerMock = {} as any;
    const mistakesMock = {} as any;
    const accessMock = mockAccessService();
    const service = new TestSessionService(
      prismaMock,
      generatorMock,
      scorerMock,
      mistakesMock,
      accessMock,
    );

    await expect(
      service.startTest('user-1', 'tpl-ent', 'ru', ['profile-1', 'profile-2'], 'full'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.testSession.create).not.toHaveBeenCalled();
  });

  it('keeps ENT profile 31-35 as 8-option and 36-40 as 6-option blocks', async () => {
    const regular = Array.from({ length: ENT_CONFIG.profileTier1Count }, (_, i) => ({
      id: `p1-r${i + 1}`,
      answerOptions: makeAnswerOptions(4, 1),
    }));
    const tier2A = Array.from({ length: ENT_CONFIG.profileTier2ACount }, (_, i) => ({
      id: `p1-a${i + 1}`,
      answerOptions: makeAnswerOptions(8, i === 0 ? 1 : 2),
    }));
    const tier2B = Array.from({ length: ENT_CONFIG.profileTier2BCount }, (_, i) => ({
      id: `p1-b${i + 1}`,
      answerOptions: makeAnswerOptions(6, i === 0 ? 1 : 3),
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...regular, ...tier2A, ...tier2B]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      ['profile-1'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    expect(result).toHaveLength(1);
    const ids = result[0].questionIds;
    expect(ids).toHaveLength(ENT_CONFIG.profileQuestionsPerSubject);
    expect(prismaMock.question.findMany.mock.calls[0][0].where.AND).toEqual(
      expect.arrayContaining([{ topic: { is: { subjectId: 'profile-1' } } }]),
    );
    expect(ids.slice(0, ENT_CONFIG.profileTier1Count).every((id) => id.startsWith('p1-r'))).toBe(
      true,
    );
    expect(ids.slice(30, 35).every((id) => id.startsWith('p1-a'))).toBe(
      true,
    );
    expect(ids.slice(35, 40).every((id) => id.startsWith('p1-b'))).toBe(
      true,
    );
  });

  it('places one shared text block into ENT profile questions 26-30 for non-informatics subjects', async () => {
    const regular = Array.from({ length: 25 }, (_, i) => ({
      id: `p1-r${i + 1}`,
      content: { ru: { text: `Regular question ${i + 1}` } },
      answerOptions: makeAnswerOptions(4, 1),
      subject: { slug: 'math' },
    }));
    const textBlock = Array.from({ length: ENT_CONFIG.profileTextBlockQuestionCount }, (_, i) => ({
      id: `p1-text-a${i + 1}`,
      content: {
        ru: {
          passage: 'Один общий текст для пяти профильных вопросов.',
          text: `Text question ${i + 1}`,
        },
      },
      answerOptions: makeAnswerOptions(4, 1),
      subject: { slug: 'math' },
    }));
    const tier2A = Array.from({ length: ENT_CONFIG.profileTier2ACount }, (_, i) => ({
      id: `p1-a${i + 1}`,
      answerOptions: makeAnswerOptions(8, 2),
      subject: { slug: 'math' },
    }));
    const tier2B = Array.from({ length: ENT_CONFIG.profileTier2BCount }, (_, i) => ({
      id: `p1-b${i + 1}`,
      answerOptions: makeAnswerOptions(6, 3),
      subject: { slug: 'math' },
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...regular, ...textBlock, ...tier2A, ...tier2B]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      ['profile-1'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    const ids = result[0].questionIds;
    expect(ids).toHaveLength(ENT_CONFIG.profileQuestionsPerSubject);
    expect(ids.slice(0, 25).every((id) => id.startsWith('p1-r'))).toBe(true);
    expect(ids.slice(25, 30).every((id) => id.startsWith('p1-text-a'))).toBe(true);
    expect(ids.slice(30, 35).every((id) => id.startsWith('p1-a'))).toBe(true);
    expect(ids.slice(35, 40).every((id) => id.startsWith('p1-b'))).toBe(true);
  });

  it('does not force the 26-30 shared text block for Informatics profile subjects', async () => {
    const regular = Array.from({ length: ENT_CONFIG.profileTier1Count }, (_, i) => ({
      id: `info-r${i + 1}`,
      content:
        i >= 25
          ? {
              ru: {
                passage: 'Информатика не должна получать обязательный текстовый блок.',
                text: `Info text question ${i + 1}`,
              },
            }
          : { ru: { text: `Info regular ${i + 1}` } },
      answerOptions: makeAnswerOptions(4, 1),
      subject: { slug: 'informatics' },
    }));
    const tier2A = Array.from({ length: ENT_CONFIG.profileTier2ACount }, (_, i) => ({
      id: `info-a${i + 1}`,
      answerOptions: makeAnswerOptions(8, 2),
      subject: { slug: 'informatics' },
    }));
    const tier2B = Array.from({ length: ENT_CONFIG.profileTier2BCount }, (_, i) => ({
      id: `info-b${i + 1}`,
      answerOptions: makeAnswerOptions(6, 3),
      subject: { slug: 'informatics' },
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...regular, ...tier2A, ...tier2B]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      ['profile-1'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    const ids = result[0].questionIds;
    expect(ids.slice(0, 30).every((id) => id.startsWith('info-r'))).toBe(true);
    expect(ids.slice(30, 35).every((id) => id.startsWith('info-a'))).toBe(true);
    expect(ids.slice(35, 40).every((id) => id.startsWith('info-b'))).toBe(true);
  });

  it('keeps Kazakhstan history 1-10 without text and 11-20 with text in ENT full', async () => {
    const noText = Array.from({ length: 10 }, (_, i) => ({
      id: `history-no-text-${i + 1}`,
      content: { text: `${i + 1}) Қарапайым сұрақ` },
    }));
    const withText = Array.from({ length: 10 }, (_, i) => ({
      id: `history-text-${i + 1}`,
      content:
        i === 0
          ? { passage: { ru: 'Отдельный текст' }, text: 'Вопрос по тексту' }
          : { passage: { ru: `Контекст ${i + 11}` }, text: `${i + 11}) Вопрос по контексту` },
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              profileHeavyFrom: null,
              subject: { slug: 'history_kz', isMandatory: true },
            },
          ],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...noText, ...withText]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      undefined,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'ru',
      { entScope: 'full' },
    );

    expect(result[0].questionIds).toHaveLength(20);
    expect(result[0].questionIds.slice(0, 10).every((id) => id.startsWith('history-no-text'))).toBe(
      true,
    );
    expect(result[0].questionIds.slice(10).every((id) => id.startsWith('history-text'))).toBe(
      true,
    );
  });

  it('keeps Kazakhstan history 1-10 without text and 11-20 with text when passage is inside locale key', async () => {
    const noText = Array.from({ length: 10 }, (_, i) => ({
      id: `history-no-text-${i + 1}`,
      content: { kk: { text: `${i + 1}) Қарапайым сұрақ` } },
    }));
    const withText = Array.from({ length: 10 }, (_, i) => ({
      id: `history-text-${i + 1}`,
      content: {
        kk: { passage: 'Тарихи мәтін', text: `${i + 11}) Вопрос по контексту` },
        ru: { passage: 'Исторический текст', text: `${i + 11}) Контекстный вопрос` },
      },
    }));
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [
            {
              subjectId: 'history',
              questionCount: 20,
              selectionMode: 'random',
              sortOrder: 1,
              profileHeavyFrom: null,
              subject: { slug: 'history_kz', isMandatory: true },
            },
          ],
        }),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([...noText, ...withText]),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      undefined,
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'kk',
      { entScope: 'full' },
    );

    expect(result[0].questionIds).toHaveLength(20);
    expect(result[0].questionIds.slice(0, 10).every((id) => id.startsWith('history-no-text'))).toBe(
      true,
    );
    expect(result[0].questionIds.slice(10).every((id) => id.startsWith('history-text'))).toBe(
      true,
    );
  });

  it('tops up from active profile questions when locale-tagged ENT full pool is too small', async () => {
    const localeTagged = Array.from({ length: 12 }, (_, i) => ({
      id: `p1-locale-${i + 1}`,
      answerOptions: makeAnswerOptions(4, 1),
    }));
    const allActive = Array.from(
      { length: ENT_CONFIG.profileQuestionsPerSubject },
      (_, i) => ({
        id:
          i < 30
            ? `p1-any-r${i + 1}`
            : i < 35
              ? `p1-any-a${i - 29}`
              : `p1-any-b${i - 34}`,
        answerOptions:
          i < 30
            ? makeAnswerOptions(4, 1)
            : i < 35
              ? makeAnswerOptions(8, 2)
              : makeAnswerOptions(6, 3),
      }),
    );
    const prismaMock = {
      testTemplate: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tpl-ent',
          examType: { slug: 'ent' },
          sections: [],
        }),
      },
      question: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce(localeTagged)
          .mockResolvedValueOnce(allActive),
      },
      testAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const generator = new TestGeneratorService(prismaMock);

    const result = await generator.generateFromTemplate(
      'tpl-ent',
      ['profile-1'],
      ENT_CONFIG.profileQuestionsPerSubject,
      'user-1',
      'kk',
      { entScope: 'full' },
    );

    expect(result[0].questionIds).toHaveLength(ENT_CONFIG.profileQuestionsPerSubject);
    // Все 12 вопросов на языке теста остаются, из других языков — только недостающие.
    expect(result[0].questionIds.filter((id) => id.startsWith('p1-locale-'))).toHaveLength(12);
  });

  it('merges per-question review scoring into the review response contract', async () => {
    const prismaMock = {
      testSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'session-review',
          userId: 'user-1',
          status: 'completed',
          score: 50,
          examType: { slug: 'ent' },
          answers: [
            {
              id: 'ans-1',
              questionId: 'q-1',
              selectedIds: ['opt-a'],
              isCorrect: false,
              question: {
                id: 'q-1',
                subjectId: 'profile-1',
                content: { ru: { text: 'Question 1' } },
                answerOptions: [
                  { id: 'opt-a', isCorrect: true, sortOrder: 1, content: { ru: 'A' } },
                  { id: 'opt-b', isCorrect: true, sortOrder: 2, content: { ru: 'B' } },
                  { id: 'opt-c', isCorrect: false, sortOrder: 3, content: { ru: 'C' } },
                ],
                subject: { id: 'profile-1', name: { ru: 'Math' }, slug: 'math' },
              },
            },
          ],
        }),
      },
      questionAppeal: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as any;
    const scorerMock = {
      calculateScore: jest.fn().mockResolvedValue({
        correctCount: 0,
        rawScore: 1,
        maxScore: 2,
        score: 50,
        sections: [],
        answerScores: [
          {
            answerId: 'ans-1',
            questionId: 'q-1',
            earnedPoints: 1,
            maxPoints: 2,
            errorCount: 1,
            reviewStatus: 'partial',
          },
        ],
      }),
    } as any;
    const service = new TestSessionService(
      prismaMock,
      {} as any,
      scorerMock,
      {} as any,
      {} as any,
    );

    const result = await service.getReview('session-review', 'user-1');

    expect(result.answers?.[0]).toMatchObject({
      id: 'ans-1',
      questionId: 'q-1',
      isCorrect: false,
      earnedPoints: 1,
      maxPoints: 2,
      errorCount: 1,
      reviewStatus: 'partial',
    });
    expect(result.correctCount).toBe(0);
    expect(result.rawScore).toBe(1);
    expect(result.maxScore).toBe(2);
    expect(result.score).toBe(50);
    expect(result.sectionScores).toEqual([]);
    expect(result.appeals).toEqual([]);
  });
});
