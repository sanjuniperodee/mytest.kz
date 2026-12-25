import { useDeferredValue, useState } from 'react';
import { Form, Segmented, type FormInstance } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import type { QuestionFormValues } from '../../lib/questionForm';
import { RichText } from './RichText';

type Lang = 'ru' | 'kk';

/** Как вопрос увидит ученик: обновляется по мере ввода. */
export function QuestionPreview({ form }: { form: FormInstance<QuestionFormValues> }) {
  const live = Form.useWatch((values: QuestionFormValues) => values, { form, preserve: true });
  const values = useDeferredValue(live);
  const [picked, setPicked] = useState<Lang | null>(null);
  if (!values) return null;

  const lang = picked ?? values.contentLocale ?? 'ru';
  const images = values.imageUrls ?? [];
  const passage = values[`passage_${lang}`];
  const topic = values[`topic_${lang}`];
  const stem = values[`stem_${lang}`];
  const explanation = values[`explanation_${lang}`];
  const inText = [passage, topic, stem].join('\n');
  const separate = images.filter((url, i) => !inText.includes(`[[img:${i + 1}]]`) && !inText.includes(url));

  return (
    <section className="ops-preview" aria-label="Предпросмотр">
      <header className="ops-preview__head">
        <strong>Так увидит ученик</strong>
        <Segmented<Lang>
          size="small"
          value={lang}
          onChange={setPicked}
          options={[
            { label: 'RU', value: 'ru' },
            { label: 'KK', value: 'kk' },
          ]}
        />
      </header>
      {passage ? (
        <div className="ops-preview__passage">
          <RichText text={passage} imageUrls={images} />
        </div>
      ) : null}
      {topic ? (
        <div className="ops-preview__topic">
          <RichText text={topic} imageUrls={images} />
        </div>
      ) : null}
      <div className="ops-preview__stem">
        {stem ? <RichText text={stem} imageUrls={images} /> : 'Нет текста вопроса на этом языке'}
      </div>
      {separate.map((url) => (
        <RichText key={url} text={`![иллюстрация](${url})`} />
      ))}
      <ol className="ops-preview__options">
        {(values.answers ?? []).map((answer, i) => (
          <li key={answer?.id ?? i} className={answer?.isCorrect ? 'is-correct' : undefined}>
            <span className="ops-preview__letter">{String.fromCharCode(65 + i)}</span>
            <RichText text={answer?.[lang] ?? ''} imageUrls={images} />
            {answer?.isCorrect ? <CheckOutlined aria-label="верный ответ" /> : null}
          </li>
        ))}
      </ol>
      {explanation ? (
        <div className="ops-preview__explanation">
          <strong>Объяснение</strong>
          <RichText text={explanation} imageUrls={images} />
        </div>
      ) : null}
    </section>
  );
}
