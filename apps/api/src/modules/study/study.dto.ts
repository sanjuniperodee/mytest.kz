import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsUUID, Matches, ValidateIf } from 'class-validator';

export class DailyPracticeDto {
  @IsIn(['kk', 'ru'])
  language!: 'kk' | 'ru';

  /** Взять следующую подборку, когда сегодняшняя закончена (подписка). */
  @IsOptional()
  @IsBoolean()
  next?: boolean;
}

export class DailyAnswerDto {
  @IsUUID()
  questionId!: string;

  @IsArray()
  @ArrayMaxSize(12)
  @IsUUID('all', { each: true })
  selectedIds!: string[];
}

export class StudyProfileDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsUUID('all', { each: true })
  profileSubjectIds?: string[];

  /** null — убрать дату. */
  @IsOptional()
  @ValidateIf((dto: StudyProfileDto) => dto.examDate !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  examDate?: string | null;
}
