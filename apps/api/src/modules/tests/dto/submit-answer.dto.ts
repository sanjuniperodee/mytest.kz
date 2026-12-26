import { IsArray, IsInt, IsOptional, IsUUID, Min } from 'class-validator';

export class SubmitAnswerDto {
  @IsUUID()
  questionId!: string;

  @IsArray()
  @IsUUID('4', { each: true })
  selectedIds!: string[];

  /** Сколько всего секунд вопрос был на экране к моменту ответа. */
  @IsOptional()
  @IsInt()
  @Min(0)
  timeSpentSecs?: number;
}
