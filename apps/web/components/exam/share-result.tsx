"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Image as ImageIcon, MessageCircle, Share2, Send, Users } from "lucide-react";
import useSWR from "swr";
import { ENT_TOTAL_MAX } from "@bilimland/shared";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import type { AdmissionGoalResponse } from "@/lib/api/types";
import { useUiI18n } from "@/lib/i18n/ui";
import { renderResultImage, type ResultImage } from "@/lib/share/result-image";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://my-test.kz";
const INVITE_URL = `${SITE}/probnyy-ent?utm_source=share&utm_medium=result&utm_campaign=friend`;

/**
 * «Поделиться результатом»: пост в сообществе (наполняет ленту живыми результатами,
 * на которые отвечают) и картинка или ссылка другу — так приходят новые люди.
 */
export function ShareResult({
  score,
  maxScore,
  subjectLines,
  picture,
}: {
  score: number;
  maxScore: number;
  /** «Математика 30/50» — по предмету. */
  subjectLines: string[];
  /** Что рисуем на картинке; у экспресса это оценка ЕНТ. */
  picture: Omit<ResultImage, "lang" | "goal">;
}) {
  const { locale } = useUiI18n();
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [postId, setPostId] = useState<string | null>(null);
  const [text, setText] = useState("");

  const defaultText = t(
    `Мой пробный ЕНТ: ${score}/${maxScore} 🎯\n${subjectLines.join(" · ")}\nКто сколько набирает? Какие темы даются тяжелее всего?`,
    `Менің ҰБТ сынағым: ${score}/${maxScore} 🎯\n${subjectLines.join(" · ")}\nКім қанша жинап жүр? Қай тақырыптар қиын?`,
  );
  const friendText = t(
    `Сдал пробный ЕНТ на my-test.kz — ${score}/${maxScore}. Попробуй тоже, это бесплатно:`,
    `my-test.kz-те ҰБТ сынағын тапсырдым — ${score}/${maxScore}. Сен де байқап көр, тегін:`,
  );

  // Тот же ключ, что у шапки результата: запрос не повторяется.
  const { data: goalData } = useSWR<AdmissionGoalResponse>(
    picture.maxScore === ENT_TOTAL_MAX ? "/admission/goal" : null,
  );
  const goal = goalData?.goal;
  // Строка, а не объект: картинка перерисовывается только когда меняется то, что на ней.
  const imageKey = JSON.stringify({
    ...picture,
    lang: locale === "kk" ? "kk" : "ru",
    goal:
      goal?.requiredScore != null
        ? { score: goal.requiredScore, label: goal.universityShortName }
        : null,
  } satisfies ResultImage);
  // Картинка готовится заранее: navigator.share работает только сразу после нажатия.
  const [image, setImage] = useState<{ file: File; url: string } | "failed" | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    let url: string | null = null;
    setImage(null);
    renderResultImage(JSON.parse(imageKey) as ResultImage).then(
      (file) => {
        if (stale) return;
        url = URL.createObjectURL(file);
        setImage({ file, url });
      },
      (e: unknown) => {
        if (stale) return;
        console.error(e);
        setImage("failed");
        toast.error(locale === "kk" ? "Суретті жасау мүмкін болмады" : "Не удалось сделать картинку");
      },
    );
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, imageKey, locale]);

  const openDialog = () => {
    setText(defaultText);
    setPostId(null);
    setOpen(true);
  };

  const publish = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const post = await api<{ id: string }>("/social/posts", { method: "POST", body: { body: text.trim() } });
      setPostId(post.id);
      toast.success(t("Опубликовано в сообществе", "Қауымдастықта жарияланды"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Не удалось опубликовать", "Жариялау мүмкін болмады"));
    } finally {
      setBusy(false);
    }
  };

  const shareImage = async () => {
    if (!image || image === "failed") return;
    const data = { files: [image.file], text: `${friendText} ${INVITE_URL}` };
    if (navigator.canShare?.({ files: data.files })) {
      try {
        await navigator.share(data);
      } catch (e) {
        // AbortError — человек сам закрыл системное меню.
        if (e instanceof DOMException && e.name === "AbortError") return;
        console.error(e);
        toast.error(t("Не удалось отправить картинку", "Суретті жіберу мүмкін болмады"));
      }
      return;
    }
    const link = document.createElement("a");
    link.href = image.url;
    link.download = image.file.name;
    link.click();
    toast.success(t("Картинка скачана — отправь её другу", "Сурет жүктелді — досыңа жібер"));
  };

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={openDialog} data-no-translate>
        <Share2 className="size-4" aria-hidden="true" />
        {t("Поделиться", "Бөлісу")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" data-no-translate>
          <DialogHeader>
            <DialogTitle>{t("Поделиться результатом", "Нәтижемен бөлісу")}</DialogTitle>
            <DialogDescription>
              {t(
                "Опубликуй в сообществе — сравнишь результат с другими и получишь советы. Или отправь другу картинку.",
                "Қауымдастықта жарияла — нәтижеңді басқалармен салыстырып, кеңес аласың. Немесе досыңа сурет жібер.",
              )}
            </DialogDescription>
          </DialogHeader>
          {postId ? (
            <div className="space-y-3">
              <p className="text-sm">{t("Готово! Пост уже в ленте.", "Дайын! Жазба лентада.")}</p>
              <Button asChild className="w-full">
                <Link href={`/dashboard/community/post/${postId}`}>
                  <Users className="size-4" aria-hidden="true" />
                  {t("Открыть пост", "Жазбаны ашу")}
                </Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={5} />
              <Button type="button" className="w-full" disabled={busy || !text.trim()} onClick={() => void publish()}>
                <Users className="size-4" aria-hidden="true" />
                {busy ? t("Публикуем…", "Жариялануда…") : t("Опубликовать в сообществе", "Қауымдастықта жариялау")}
              </Button>
            </div>
          )}
          <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2">
            <Button
              type="button"
              variant="outline"
              className="sm:col-span-2"
              disabled={!image || image === "failed"}
              onClick={() => void shareImage()}
            >
              <ImageIcon className="size-4" aria-hidden="true" />
              {image
                ? t("Отправить картинку", "Суретті жіберу")
                : t("Готовим картинку…", "Сурет дайындалуда…")}
            </Button>
            <Button asChild variant="outline">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${friendText} ${INVITE_URL}`)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                WhatsApp
              </a>
            </Button>
            <Button asChild variant="outline">
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(INVITE_URL)}&text=${encodeURIComponent(friendText)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Send className="size-4" aria-hidden="true" />
                Telegram
              </a>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
