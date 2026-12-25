import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Button, Form, Image, Input, Space, Tooltip, Typography, Upload, message } from 'antd';
import type { TextAreaProps, TextAreaRef } from 'antd/es/input/TextArea';
import { PictureOutlined } from '@ant-design/icons';
import { api } from '../../api/client';
import { normalizeImageUrls } from '../../lib/questionForm';
import { resolveMediaUrl } from '../../lib/resolveMediaUrl';

const MAX_IMAGES = 8;

function ImageUpload({
  onUploaded,
  disabled,
  children,
}: {
  onUploaded: (url: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Upload
      accept="image/jpeg,image/png,image/gif,image/webp"
      showUploadList={false}
      disabled={disabled}
      customRequest={async ({ file, onError, onSuccess }) => {
        const body = new FormData();
        body.append('file', file);
        try {
          const { data } = await api.post<{ url: string }>('/admin/questions/images', body, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
          onUploaded(data.url);
          message.success('Изображение загружено');
          onSuccess?.(data);
        } catch (e) {
          message.error('Не удалось загрузить изображение');
          onError?.(e as Error);
        }
      }}
    >
      {children}
    </Upload>
  );
}

export function QuestionImageUrlsField({
  value: urls = [],
  onChange,
}: {
  value?: string[];
  onChange?: (urls: string[]) => void;
}) {
  const full = urls.length >= MAX_IMAGES;
  return (
    <div>
      <Space wrap align="start" style={{ marginBottom: 12 }}>
        {urls.map((url, i) => (
          <div key={`${url}-${i}`} className="ops-image-tile">
            <Image src={resolveMediaUrl(url)} alt="" style={{ maxHeight: 160, maxWidth: 280, objectFit: 'contain' }} />
            <Button type="link" size="small" danger onClick={() => onChange?.(urls.filter((_, n) => n !== i))}>
              Удалить
            </Button>
          </div>
        ))}
      </Space>
      <ImageUpload disabled={full} onUploaded={(url) => onChange?.([...urls, url])}>
        <Button icon={<PictureOutlined />} disabled={full}>
          Загрузить изображение (jpeg, png, gif, webp, до 5 МБ)
        </Button>
      </ImageUpload>
    </div>
  );
}

const IMAGE_MARKUP = /!\[[^\]]*\]\(([^)]+)\)|\[![^\]]*\]\(([^)]+)\)|\[\[img:(\d+)\]\]/gi;

type MarkdownTextAreaProps = Omit<TextAreaProps, 'value' | 'onChange'> & {
  value?: string;
  onChange?: (value: string) => void;
  /** Картинки условия лежат в общем списке вопроса; картинки объяснения — только в его тексте. */
  useQuestionImagePool?: boolean;
};

export function MarkdownTextArea({
  value = '',
  onChange,
  useQuestionImagePool = true,
  ...rest
}: MarkdownTextAreaProps) {
  const inputRef = useRef<TextAreaRef>(null);
  /** Куда поставить курсор, когда вставленный текст дойдёт до поля. */
  const caret = useRef<number | null>(null);
  const form = Form.useFormInstance();
  const watched = Form.useWatch('imageUrls', { form, preserve: true });
  const pool = useMemo(
    () => (useQuestionImagePool ? normalizeImageUrls(watched) : []),
    [useQuestionImagePool, watched],
  );
  const images = useMemo(
    () =>
      [...value.matchAll(IMAGE_MARKUP)]
        .map(([, markdown, short, index]) => (index ? pool[Number(index) - 1] : (markdown ?? short).trim()))
        .filter(Boolean),
    [value, pool],
  );

  useLayoutEffect(() => {
    if (caret.current === null) return;
    const textarea = inputRef.current?.resizableTextArea?.textArea;
    textarea?.focus();
    textarea?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  const insert = (snippet: string) => {
    const textarea = inputRef.current?.resizableTextArea?.textArea;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    caret.current = start + snippet.length;
    onChange?.(value.slice(0, start) + snippet + value.slice(end));
  };

  const insertImage = (url: string) => {
    if (!useQuestionImagePool) {
      insert(`\n\n![image](${url})\n\n`);
      return;
    }
    form.setFieldValue('imageUrls', [...pool, url]);
    insert(`\n\n[[img:${pool.length + 1}]]\n\n`);
  };

  return (
    <div className="ops-markdown">
      <Input.TextArea
        ref={inputRef}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        {...rest}
      />
      <span className="ops-markdown__upload">
        <ImageUpload onUploaded={insertImage}>
          <Tooltip
            title={
              useQuestionImagePool
                ? 'Вставить изображение в текст'
                : 'Вставить изображение в объяснение (не попадёт в иллюстрации к условию)'
            }
          >
            <Button icon={<PictureOutlined />} size="small" type="text" aria-label="Вставить изображение" />
          </Tooltip>
        </ImageUpload>
      </span>
      {images.length > 0 ? (
        <div className="ops-markdown__images">
          {images.map((url, i) => (
            <div key={`${url}-${i}`} className="ops-image-tile">
              <Image src={resolveMediaUrl(url)} alt="" style={{ maxHeight: 120, objectFit: 'contain' }} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function FieldNote({ children }: { children: ReactNode }) {
  return (
    <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
      {children}
    </Typography.Paragraph>
  );
}
