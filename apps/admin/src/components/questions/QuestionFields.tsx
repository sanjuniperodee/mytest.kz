import { Button, Collapse, Divider, Form, Switch } from 'antd';
import type { AnswerFormValue } from '../../lib/questionForm';
import { MarkdownTextArea } from './MediaFields';

type Lang = 'ru' | 'kk' | 'en';

const LANG_COPY: Record<Lang, { title: string; passage: string; topic: string; stem: string; required: string }> = {
  ru: {
    title: 'Русский',
    passage: 'Текст для чтения (RU)',
    topic: 'Подпись блока / раздел (RU), необязательно',
    stem: 'Формулировка вопроса (RU)',
    required: 'Заполните формулировку на русском',
  },
  kk: {
    title: 'Қазақша',
    passage: 'Оқылатын мәтін (KK)',
    topic: 'Бөлім / блок (KK), міндетті емес',
    stem: 'Сұрақ формулировкасы (KK)',
    required: 'Қазақша сұрақ мәтінін толтырыңыз',
  },
  en: {
    title: 'English',
    passage: 'Passage (EN)',
    topic: 'Section label (EN), optional',
    stem: 'Question stem (EN)',
    required: '',
  },
};

function LanguageFields({ lang, main }: { lang: Lang; main: boolean }) {
  const copy = LANG_COPY[lang];
  return (
    <>
      <Form.Item name={`passage_${lang}`} label={copy.passage} tooltip="Читательская грамотность, отрывки по истории.">
        <MarkdownTextArea autoSize={{ minRows: main ? 4 : 3, maxRows: 40 }} />
      </Form.Item>
      <Form.Item name={`topic_${lang}`} label={copy.topic}>
        <MarkdownTextArea autoSize={{ minRows: 1, maxRows: 8 }} />
      </Form.Item>
      <Form.Item
        name={`stem_${lang}`}
        label={copy.stem}
        rules={main ? [{ required: true, whitespace: true, message: copy.required }] : []}
      >
        <MarkdownTextArea placeholder="Формулы: $...$" autoSize={{ minRows: main ? 5 : 3, maxRows: 22 }} />
      </Form.Item>
    </>
  );
}

/** Условие: основной язык вопроса открыт, остальные — под катом. */
export function QuestionTextFields({ locale }: { locale: 'ru' | 'kk' }) {
  const extra: Lang[] = [locale === 'kk' ? 'ru' : 'kk', 'en'];
  return (
    <>
      <Divider orientation="left">{LANG_COPY[locale].title}: условие</Divider>
      <LanguageFields key={locale} lang={locale} main />
      <Collapse
        bordered={false}
        style={{ marginBottom: 8 }}
        items={extra.map((lang) => ({
          key: lang,
          label: `${LANG_COPY[lang].title} (необязательно)`,
          children: <LanguageFields lang={lang} main={false} />,
        }))}
      />
    </>
  );
}

export function AnswerOptionsFields({ locale }: { locale: 'ru' | 'kk' }) {
  const form = Form.useFormInstance();
  const langs = locale === 'kk' ? (['kk', 'ru'] as const) : (['ru', 'kk'] as const);
  return (
    <Form.List
      name="answers"
      rules={[
        {
          validator: async (_, answers?: AnswerFormValue[]) => {
            const correct = answers?.filter((answer) => answer?.isCorrect).length ?? 0;
            if (correct === 0) throw new Error('Отметьте верный ответ');
            if (correct > 1 && form.getFieldValue('type') === 'single_choice') {
              throw new Error('В вопросе с одним ответом верным может быть только один вариант');
            }
          },
        },
      ]}
    >
      {(fields, { add, remove }, { errors }) => (
        <>
          {fields.map((field, index) => (
            <div key={field.key} className="ops-answer">
              <span className="ops-answer__letter">{String.fromCharCode(65 + index)}</span>
              {langs.map((lang) => (
                <Form.Item
                  key={lang}
                  name={[field.name, lang]}
                  className="ops-answer__text"
                  rules={
                    lang === locale
                      ? [{ required: true, whitespace: true, message: `Заполните вариант (${lang.toUpperCase()})` }]
                      : []
                  }
                >
                  <MarkdownTextArea
                    placeholder={`Вариант ${index + 1} (${lang.toUpperCase()})`}
                    autoSize={{ minRows: 1, maxRows: 6 }}
                  />
                </Form.Item>
              ))}
              <Form.Item name={[field.name, 'isCorrect']} valuePropName="checked" style={{ marginBottom: 0 }}>
                <Switch
                  checkedChildren="Верный"
                  unCheckedChildren="Неверный"
                  aria-label={`Вариант ${index + 1} верный`}
                />
              </Form.Item>
              {fields.length > 2 ? (
                <Button
                  type="text"
                  danger
                  aria-label={`Удалить вариант ${index + 1}`}
                  onClick={() => remove(field.name)}
                >
                  ✕
                </Button>
              ) : null}
            </div>
          ))}
          <Form.ErrorList errors={errors} />
          <Button type="dashed" onClick={() => add()} block>
            + Добавить вариант
          </Button>
        </>
      )}
    </Form.List>
  );
}
