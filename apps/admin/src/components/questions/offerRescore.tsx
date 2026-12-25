import { Modal, message } from 'antd';
import { rescoreQuestion } from '../../api/questions';
import { pluralRu } from '../../lib/format';

const tests = (n: number) => `${n} ${pluralRu(n, 'тест', 'теста', 'тестов')}`;
const answers = (n: number) => `${n} ${pluralRu(n, 'ответ', 'ответа', 'ответов')}`;

/** Сначала считает, сколько прошлых тестов изменится, и только после согласия пересчитывает. */
export async function offerRescore(questionId: string, onDone?: () => void): Promise<void> {
  const hide = message.loading('Считаем, сколько прошлых тестов изменится…', 0);
  let preview;
  try {
    preview = await rescoreQuestion(questionId, true);
  } catch {
    message.error('Не удалось проверить прошлые тесты. Повторите из истории вопроса.');
    return;
  } finally {
    hide();
  }

  if (preview.updated === 0 && preview.practiceAnswers === 0) {
    message.info(
      preview.skipped > 0
        ? `Пересчитать нечего. ${tests(preview.skipped)} пропущено: выбранные варианты уже удалены.`
        : 'Прошлые результаты не изменятся.',
    );
    return;
  }

  Modal.confirm({
    title: 'Пересчитать прошлые тесты?',
    content: (
      <>
        <p>
          Баллы изменятся у <b>{preview.updated}</b> из {tests(preview.checked)} с этим вопросом. Ученики увидят новый
          результат в истории и рейтинге.
        </p>
        {preview.practiceAnswers > 0 ? (
          <p>В тренировке дня исправится {answers(preview.practiceAnswers)}.</p>
        ) : null}
        {preview.skipped > 0 ? (
          <p>{tests(preview.skipped)} останется как есть: выбранные варианты уже удалены.</p>
        ) : null}
      </>
    ),
    okText: 'Пересчитать',
    cancelText: 'Не сейчас',
    onOk: async () => {
      try {
        const result = await rescoreQuestion(questionId, false);
        message.success(`Пересчитано: ${tests(result.updated)}`);
        onDone?.();
      } catch {
        message.error('Пересчёт прервался. Запустите его ещё раз — готовые тесты не изменятся повторно.');
      }
    },
  });
}
